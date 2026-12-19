import { ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'
import { splitFolderName } from '@open-pencil/cloud/contract'

import type { useEmptyFolders } from '@/app/home/empty-folders'
import { nameProblem, nameWithLeaf, renamedFolderName } from '@/app/home/folders/names'
import { storageLocationOf, type StorageLocation } from '@/app/integrations/storage'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { folderAtPath } from './folder-path'
import { followNames } from './follow'
import { serverClient } from './move'

/** Why a rename or a folder's move to Trash did not go through, in terms the dialog explains. */
export type OrganizeFailure =
  /** Only a document's owner or a workspace admin may change it. */
  | 'forbidden'
  /** The name, with the folders above it, is longer than a document name may be. */
  | 'too-long'
  /** The folder holds a document the person may not delete. */
  | 'not-trashable'
  | 'unavailable'

export type OrganizeState =
  | { kind: 'ready' }
  | { kind: 'working' }
  | { kind: 'error'; failure: OrganizeFailure }

/** The message that says each failure, by its key in the Cloud editor's messages. */
export const ORGANIZE_FAILURE_MESSAGES = {
  forbidden: 'organizeForbidden',
  'too-long': 'organizeTooLong',
  'not-trashable': 'organizeNotTrashable',
  unavailable: 'organizeFailed'
} as const satisfies Record<OrganizeFailure, string>

export function organizeFailureOf(error: unknown): OrganizeFailure {
  if (!(error instanceof CloudAPIError)) return 'unavailable'
  if (error.code === 'folder_not_trashable') return 'not-trashable'
  if (error.code === 'invalid_request') return 'too-long'
  if (error.status === 403) return 'forbidden'
  return 'unavailable'
}

type Outcome<T = object> = ({ ok: true } & T) | { ok: false; failure: OrganizeFailure }

/** Renames a Cloud document, which may move it to another folder: its name starts with them. */
export async function renameCloudDocument(input: {
  client: Pick<CloudAPIClient, 'renameDocument'> | null
  documentId: string
  location: StorageLocation
  name: string
}): Promise<Outcome> {
  const { client, documentId, location, name } = input
  if (!client) return { ok: false, failure: 'unavailable' }
  try {
    await client.renameDocument(documentId, name)
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
  await followNames(location, (copy) => (copy.id === documentId ? name : null))
  return { ok: true }
}

/** Renames the server's folder at `path`. */
export async function renameCloudFolder(input: {
  client: Pick<CloudAPIClient, 'listFolders' | 'renameFolder'> | null
  location: StorageLocation
  path: string[]
  name: string
}): Promise<Outcome> {
  const { client, location, path, name } = input
  const workspaceId = location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    const folderId = await folderAtPath(client, workspaceId, path)
    if (!folderId) return { ok: false, failure: 'unavailable' }
    await client.renameFolder(folderId, name)
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
  await followNames(location, (copy) => renamedFolderName(copy.name, path, name))
  return { ok: true }
}

/** Puts the server's folder at `path` in Trash with every live document in it, or none. */
export async function trashCloudFolder(input: {
  client: Pick<CloudAPIClient, 'listFolders' | 'trashFolder'> | null
  location: StorageLocation
  path: string[]
}): Promise<Outcome<{ count: number }>> {
  const { client, location, path } = input
  const workspaceId = location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    const folderId = await folderAtPath(client, workspaceId, path)
    if (!folderId) return { ok: false, failure: 'unavailable' }
    const count = await client.trashFolder(folderId)
    emitStorageWorkspaceEvent({ ...storageLocationOf(location), kind: 'changed' })
    return { ok: true, count }
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
}

/** What the name dialog is asked for: a document's new label, a folder's new name, or a new folder. */
export type NameRequest =
  | { kind: 'document'; id: string; name: string }
  | { kind: 'folder'; path: string[] }
  | { kind: 'new-folder'; parent: string[] }

/** What a name dialog opens with: the label or folder name being changed, nothing for a new folder. */
export function nameRequestValue(request: NameRequest): string {
  if (request.kind === 'document') return splitFolderName(request.name).leaf || request.name
  if (request.kind === 'folder') return request.path.at(-1) ?? ''
  return ''
}

/**
 * Renaming documents and folders of a workspace, making folders, and moving a folder to Trash:
 * what each dialog was asked about and how the work stands. `changed` hears each finished change,
 * to list the workspace again; `trashed` says how many documents went to Trash. Folders with no
 * document are kept in `empty`, which follows renames and Trash too.
 */
export function useCloudOrganize(options: {
  serverId: () => string
  workspace: () => StorageLocation
  empty: Pick<ReturnType<typeof useEmptyFolders>, 'add' | 'rename' | 'drop'>
  changed: () => void
  trashed: (result: { count: number }) => void
}) {
  const nameOpen = ref(false)
  /** What the name dialog asks about, kept while it animates closed. */
  const nameTarget = shallowRef<NameRequest | null>(null)
  const nameState = ref<OrganizeState>({ kind: 'ready' })
  const trashOpen = ref(false)
  /** The folder asked about with the documents in it, kept while the dialog animates closed. */
  const trashTarget = shallowRef<{ path: string[]; count: number } | null>(null)
  const trashState = ref<OrganizeState>({ kind: 'ready' })
  /** What the name dialog shows in its field, and whether it explains a blank name yet. */
  const nameInput = ref('')
  const nameAttempted = ref(false)

  function requestName(request: NameRequest) {
    nameTarget.value = request
    nameInput.value = nameRequestValue(request)
    nameAttempted.value = false
    nameState.value = { kind: 'ready' }
    nameOpen.value = true
  }

  function requestTrash(folder: { path: string[]; count: number }) {
    trashTarget.value = folder
    trashState.value = { kind: 'ready' }
    trashOpen.value = true
  }

  /** A change in flight is not left, so its answer has a dialog to land in. */
  function setNameOpen(value: boolean) {
    if (!value && nameState.value.kind === 'working') return
    nameOpen.value = value
  }
  function setTrashOpen(value: boolean) {
    if (!value && trashState.value.kind === 'working') return
    trashOpen.value = value
  }

  async function confirmName(typed: string) {
    const request = nameTarget.value
    const name = typed.trim()
    if (!request || nameState.value.kind === 'working' || nameProblem(name)) return
    if (name === nameRequestValue(request)) {
      // Nothing to change, so nothing is asked of the server.
      nameOpen.value = false
      return
    }
    if (request.kind === 'new-folder') {
      // Home lists folders from document names still: a new one is remembered here, and a move
      // into it makes it on the server.
      options.empty.add([...request.parent, name])
      nameOpen.value = false
      options.changed()
      return
    }
    nameState.value = { kind: 'working' }
    const client = serverClient(options.serverId())
    const result =
      request.kind === 'document'
        ? await renameCloudDocument({
            client,
            documentId: request.id,
            location: options.workspace(),
            name: nameWithLeaf(request.name, name)
          })
        : await renameCloudFolder({
            client,
            location: options.workspace(),
            path: request.path,
            name
          })
    if (!result.ok) {
      nameState.value = { kind: 'error', failure: result.failure }
      return
    }
    if (request.kind === 'folder') options.empty.rename(request.path, name)
    nameState.value = { kind: 'ready' }
    nameOpen.value = false
    options.changed()
  }

  async function confirmTrash() {
    const folder = trashTarget.value
    if (!folder || trashState.value.kind === 'working') return
    trashState.value = { kind: 'working' }
    const result = await trashCloudFolder({
      client: serverClient(options.serverId()),
      location: options.workspace(),
      path: folder.path
    })
    if (!result.ok) {
      trashState.value = { kind: 'error', failure: result.failure }
      return
    }
    options.empty.drop(folder.path)
    trashState.value = { kind: 'ready' }
    trashOpen.value = false
    options.changed()
    options.trashed({ count: result.count })
  }

  return {
    nameOpen,
    nameTarget,
    nameInput,
    nameAttempted,
    nameState,
    trashOpen,
    trashTarget,
    trashState,
    requestName,
    requestTrash,
    setNameOpen,
    setTrashOpen,
    confirmName,
    confirmTrash
  }
}
