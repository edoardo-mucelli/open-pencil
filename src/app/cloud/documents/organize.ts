import { ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'
import type { DocumentFolder } from '@open-pencil/cloud/contract'

import { isBlankName } from '@/app/home/folders'
import { storageLocationOf, type StorageLocation } from '@/app/integrations/storage'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { serverClient } from './client'
import { followNames } from './follow'

/** Why a rename, a new folder, or a folder's move to Trash did not go through, in terms the dialog explains. */
export type OrganizeFailure =
  /** Only a document's owner or a workspace admin may change it. */
  | 'forbidden'
  /** The name is longer than a document or folder name may be. */
  | 'too-long'
  /** The folder holds a document the person may not delete. */
  | 'not-trashable'
  /** A folder beside it has that name already, whatever its case. */
  | 'name-taken'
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
  'name-taken': 'organizeNameTaken',
  unavailable: 'organizeFailed'
} as const satisfies Record<OrganizeFailure, string>

export function organizeFailureOf(error: unknown): OrganizeFailure {
  if (!(error instanceof CloudAPIError)) return 'unavailable'
  if (error.code === 'folder_not_trashable') return 'not-trashable'
  if (error.code === 'folder_name_taken') return 'name-taken'
  if (error.code === 'invalid_request') return 'too-long'
  if (error.status === 403) return 'forbidden'
  return 'unavailable'
}

type Outcome<T = object> = ({ ok: true } & T) | { ok: false; failure: OrganizeFailure }

/** Renames a Cloud document. A name is only its name: it never moves the document to a folder. */
export async function renameCloudDocument(input: {
  client: Pick<CloudAPIClient, 'updateDocument'> | null
  documentId: string
  location: StorageLocation
  name: string
}): Promise<Outcome> {
  const { client, documentId, location, name } = input
  if (!client) return { ok: false, failure: 'unavailable' }
  try {
    await client.updateDocument(documentId, { name })
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
  await followNames(location, (copy) => (copy.id === documentId ? name : null))
  return { ok: true }
}

/** Makes a folder of the workspace `workspaceId`, inside `parentId` or at its top when null. */
export async function createCloudFolder(input: {
  client: Pick<CloudAPIClient, 'createFolder'> | null
  workspaceId: string | undefined
  parentId: string | null
  name: string
}): Promise<Outcome<{ folder: DocumentFolder }>> {
  const { client, workspaceId, parentId, name } = input
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    return { ok: true, folder: await client.createFolder(workspaceId, name, parentId) }
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
}

/**
 * Renames the server's folder `folderId`; what is inside keeps its names and its place. Home and
 * the titles of open documents read the workspace again, since a title shows its folders.
 */
export async function renameCloudFolder(input: {
  client: Pick<CloudAPIClient, 'renameFolder'> | null
  location: StorageLocation
  folderId: string
  name: string
}): Promise<Outcome> {
  const { client, location, folderId, name } = input
  if (!client) return { ok: false, failure: 'unavailable' }
  try {
    await client.renameFolder(folderId, name)
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
  emitStorageWorkspaceEvent({ ...storageLocationOf(location), kind: 'organized' })
  return { ok: true }
}

/** Puts the server's folder `folderId` in Trash with every live document in it, or none. */
export async function trashCloudFolder(input: {
  client: Pick<CloudAPIClient, 'trashFolder'> | null
  location: StorageLocation
  folderId: string
}): Promise<Outcome<{ count: number }>> {
  const { client, location, folderId } = input
  if (!client || !location.containerId) return { ok: false, failure: 'unavailable' }
  try {
    const count = await client.trashFolder(folderId)
    emitStorageWorkspaceEvent({ ...storageLocationOf(location), kind: 'organized' })
    return { ok: true, count }
  } catch (error) {
    return { ok: false, failure: organizeFailureOf(error) }
  }
}

/**
 * What the name dialog is asked for: a document's new name, a folder's new name, or a new folder
 * inside `parent`, the workspace's top level when that is null.
 */
export type NameRequest =
  | { kind: 'document'; id: string; name: string }
  | { kind: 'folder'; id: string; name: string }
  | { kind: 'new-folder'; parent: { id: string; name: string } | null }

/** What a name dialog opens with: the name being changed, nothing for a new folder. */
export function nameRequestValue(request: NameRequest): string {
  return request.kind === 'new-folder' ? '' : request.name
}

/** What the rename, new folder and Trash dialogs ask of a server. */
type OrganizeClient = Pick<
  CloudAPIClient,
  'updateDocument' | 'createFolder' | 'renameFolder' | 'trashFolder'
>

/**
 * Renaming documents and folders of a workspace, making folders, and moving a folder to Trash:
 * what each dialog was asked about and how the work stands. Each is one call to the server.
 * `changed` hears each finished change, to read the workspace again; `trashed` says how many
 * documents went to Trash.
 */
export function useCloudOrganize(options: {
  serverId: () => string
  workspace: () => StorageLocation
  changed: () => void
  trashed: (result: { count: number }) => void
  /** The signed-in client of the server; its own unless a test stands in. */
  client?: (serverId: string) => OrganizeClient | null
}) {
  const clientOf = options.client ?? serverClient
  const nameOpen = ref(false)
  /** What the name dialog asks about, kept while it animates closed. */
  const nameTarget = shallowRef<NameRequest | null>(null)
  const nameState = ref<OrganizeState>({ kind: 'ready' })
  const trashOpen = ref(false)
  /** The folder asked about with the documents in it, kept while the dialog animates closed. */
  const trashTarget = shallowRef<{ id: string; name: string; count: number } | null>(null)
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

  function requestTrash(folder: { id: string; name: string; count: number }) {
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

  async function runName(request: NameRequest, name: string): Promise<Outcome> {
    const client = clientOf(options.serverId())
    const location = options.workspace()
    if (request.kind === 'document') {
      return renameCloudDocument({ client, documentId: request.id, location, name })
    }
    if (request.kind === 'folder') {
      return renameCloudFolder({ client, location, folderId: request.id, name })
    }
    return createCloudFolder({
      client,
      workspaceId: location.containerId,
      parentId: request.parent?.id ?? null,
      name
    })
  }

  async function confirmName(typed: string) {
    const request = nameTarget.value
    const name = typed.trim()
    if (!request || nameState.value.kind === 'working' || isBlankName(name)) return
    if (request.kind !== 'new-folder' && name === request.name) {
      // Nothing to change, so nothing is asked of the server.
      nameOpen.value = false
      return
    }
    nameState.value = { kind: 'working' }
    const result = await runName(request, name)
    if (!result.ok) {
      nameState.value = { kind: 'error', failure: result.failure }
      return
    }
    // The dialog keeps drawing the change as it closes; the next request starts it ready.
    nameOpen.value = false
    options.changed()
  }

  async function confirmTrash() {
    const folder = trashTarget.value
    if (!folder || trashState.value.kind === 'working') return
    trashState.value = { kind: 'working' }
    const result = await trashCloudFolder({
      client: clientOf(options.serverId()),
      location: options.workspace(),
      folderId: folder.id
    })
    if (!result.ok) {
      trashState.value = { kind: 'error', failure: result.failure }
      return
    }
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
