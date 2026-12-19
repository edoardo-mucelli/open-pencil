import { ref, shallowRef } from 'vue'

import type { StorageDocument, StorageLocation } from '@/app/integrations/storage'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'

import { runBatch, type BatchFailed, type BatchProgress, type BatchSubject } from './batch'

/** Why a document did not go to Trash; the device could not record it. */
export type TrashManyFailure = 'failed'

export type TrashManyState =
  | { kind: 'ready' }
  /** `progress` says which of the documents the dialog is on. */
  | { kind: 'working'; progress?: BatchProgress }
  /** Some did not go, which the dialog lists; the rest are in Trash. */
  | { kind: 'partial'; failed: BatchFailed<TrashManyFailure>[] }

/**
 * Moving several documents of a workspace to Trash after the person confirms: each goes as deleting
 * it from its card would, one after another, so the dialog shows where it is. The ones that fail
 * stay listed in it, and a new try is about those alone. `trashed` hears each finished run, to
 * drop the documents from the selection and say how many went.
 */
export function useCloudTrashMany(options: {
  location: () => StorageLocation
  find: (id: string) => StorageDocument | undefined
  trashed: (result: { ids: string[] }) => void
}) {
  const open = ref(false)
  /** The documents asked about, kept while the dialog animates closed. */
  const target = shallowRef<readonly BatchSubject[]>([])
  const state = ref<TrashManyState>({ kind: 'ready' })

  function request(documents: readonly BatchSubject[]) {
    target.value = documents
    state.value = { kind: 'ready' }
    open.value = true
  }

  /** A run in flight is not left, so its answer has a dialog to land in. */
  function setOpen(value: boolean) {
    if (!value && state.value.kind === 'working') return
    open.value = value
  }

  async function confirm() {
    if (state.value.kind === 'working' || target.value.length === 0) return
    state.value = { kind: 'working' }
    const outcome = await runBatch<TrashManyFailure>(
      target.value,
      async (subject) => {
        const document = options.find(subject.id)
        if (!document) return 'failed'
        try {
          await deleteStoredDocument(document, options.location())
        } catch (error) {
          console.error('[Storage] Deleting a document failed:', error)
          return 'failed'
        }
        return null
      },
      {
        unexpected: 'failed',
        progress: (progress) => {
          if (progress.total > 1) state.value = { kind: 'working', progress }
        }
      }
    )
    if (outcome.done.length > 0) options.trashed({ ids: outcome.done.map((subject) => subject.id) })
    if (outcome.failed.length === 0) {
      // The dialog keeps drawing the run as it closes; the next request starts it ready.
      open.value = false
      return
    }
    target.value = outcome.failed.map(({ id, name }) => ({ id, name }))
    state.value = { kind: 'partial', failed: outcome.failed }
  }

  return { open, setOpen, target, state, request, confirm }
}
