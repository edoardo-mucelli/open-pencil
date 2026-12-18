import { computed, ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'

import {
  sameStorageLocation,
  storageLocationOf,
  type StorageLocation
} from '@/app/integrations/storage'
import { forgetRecentStorageDocument } from '@/app/recent-files'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { canSaveTo, type SaveDestination } from '@/app/storage/save-to/model'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { findCloudServer } from '../servers/store'
import { cloudAPIClient, cloudConnection } from '../sessions/connection'
import { cloudServerDestinations } from './save'

/** Why a move did not go through, in terms the dialog explains. */
export type MoveFailure =
  /** Published as a library, in the middle of an upload, or in the community gallery. */
  | 'not-movable'
  /** Only the document's owner or a workspace admin may move it. */
  | 'forbidden'
  /** The target workspace's owner has no storage left. */
  | 'quota'
  | 'unavailable'

export type MoveState =
  | { kind: 'ready' }
  | { kind: 'moving' }
  | { kind: 'error'; failure: MoveFailure }

/** The message that says each failure, by its key in the Cloud editor's messages. */
export const MOVE_FAILURE_MESSAGES = {
  'not-movable': 'moveNotMovable',
  forbidden: 'moveForbidden',
  quota: 'moveQuota',
  unavailable: 'moveFailed'
} as const satisfies Record<MoveFailure, string>

export function moveFailureOf(error: unknown): MoveFailure {
  if (!(error instanceof CloudAPIError)) return 'unavailable'
  if (error.code === 'document_not_movable') return 'not-movable'
  if (error.code === 'storage_quota_exceeded') return 'quota'
  if (error.status === 403) return 'forbidden'
  return 'unavailable'
}

/**
 * The workspaces a document of `sourceWorkspaceId` may move to: the other ones where the person
 * creates documents. The server's community gallery is left out, since a move there would publish
 * the document.
 */
export function moveDestinations(
  destinations: SaveDestination[],
  sourceWorkspaceId: string
): SaveDestination[] {
  return destinations.filter(
    (destination) =>
      destination.kind === 'workspace' &&
      canSaveTo(destination) &&
      !destination.public &&
      destination.location.containerId !== sourceWorkspaceId
  )
}

/**
 * Points this device's copy of a moved document at its new workspace, so syncing finds it there,
 * and tells Home both workspaces changed. A copy that cannot be updated is left as it was: the
 * move itself is done.
 */
async function followMove(
  documentId: string,
  from: StorageLocation,
  to: StorageLocation
): Promise<void> {
  try {
    const store = getLocalCanvasStore()
    const copy = await store.getMeta(documentId)
    if (copy && sameStorageLocation(storageLocationOf(copy), from)) {
      await store.updateMeta(documentId, { containerId: to.containerId })
    }
  } catch (error) {
    console.error('[Storage] Pointing a moved document’s copy at its workspace failed:', error)
  }
  forgetRecentStorageDocument({ ...storageLocationOf(from), documentId })
  emitStorageWorkspaceEvent({ ...storageLocationOf(from), documentId, kind: 'changed' })
  emitStorageWorkspaceEvent({ ...storageLocationOf(to), documentId, kind: 'changed' })
}

/** Moves a Cloud document to another workspace of its server, keeping its history and shares. */
export async function moveCloudDocument(input: {
  client: Pick<CloudAPIClient, 'moveDocument'> | null
  documentId: string
  from: StorageLocation
  to: SaveDestination
}): Promise<{ ok: true } | { ok: false; failure: MoveFailure }> {
  const { client, documentId, from, to } = input
  const workspaceId = to.location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    await client.moveDocument(documentId, workspaceId)
  } catch (error) {
    return { ok: false, failure: moveFailureOf(error) }
  }
  await followMove(documentId, from, to.location)
  return { ok: true }
}

/** The signed-in client of a server, or null while the app cannot reach it as someone. */
function serverClient(serverId: string): CloudAPIClient | null {
  const server = findCloudServer(serverId)
  const discovery = server ? cloudConnection(serverId).discovery : null
  return server && discovery ? cloudAPIClient(server, discovery) : null
}

/**
 * Moving one workspace's documents to another of the same server: the document asked about, where
 * it may go, and how the move stands. `moved` hears each finished move, to refresh what is listed
 * and to say where the document went.
 */
export function useCloudDocumentMove(options: {
  serverId: () => string
  workspace: () => StorageLocation
  moved: (result: { name: string; workspace: string }) => void
}) {
  const open = ref(false)
  /** The document asked about, kept while the dialog animates closed. */
  const target = shallowRef<{ id: string; name: string } | null>(null)
  const destination = ref('')
  const state = ref<MoveState>({ kind: 'ready' })
  const destinations = computed(() =>
    moveDestinations(
      cloudServerDestinations(options.serverId()),
      options.workspace().containerId ?? ''
    )
  )

  function request(document: { id: string; name: string }) {
    target.value = document
    destination.value = destinations.value[0]?.key ?? ''
    state.value = { kind: 'ready' }
    open.value = true
  }

  /** A move in flight is not left, so its answer has a dialog to land in. */
  function setOpen(value: boolean) {
    if (!value && state.value.kind === 'moving') return
    open.value = value
  }

  async function confirm() {
    const document = target.value
    const chosen = destinations.value.find((entry) => entry.key === destination.value)
    if (!document || !chosen || state.value.kind === 'moving') return
    state.value = { kind: 'moving' }
    const result = await moveCloudDocument({
      client: serverClient(options.serverId()),
      documentId: document.id,
      from: options.workspace(),
      to: chosen
    })
    if (!result.ok) {
      state.value = { kind: 'error', failure: result.failure }
      return
    }
    state.value = { kind: 'ready' }
    open.value = false
    options.moved({ name: document.name, workspace: chosen.label })
  }

  return { open, setOpen, target, destination, destinations, state, request, confirm }
}
