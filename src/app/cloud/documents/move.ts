import { computed, ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'

import type { FolderRow } from '@/app/home/folders'
import {
  isBlockedLocation,
  sameLocation,
  type FolderListing,
  type MoveLocation
} from '@/app/home/folders/picker'
import {
  sameStorageLocation,
  storageLocationOf,
  type StorageLocation
} from '@/app/integrations/storage'
import { forgetRecentStorageDocument } from '@/app/recent-files'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { canSaveTo, type SaveDestination } from '@/app/storage/save-to/model'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'
import { getTabsSnapshot } from '@/app/tabs'

import type { BatchSubject } from './batch'
import { serverClient } from './client'
import { readWorkspaceFolders } from './folders'
import { createCloudFolder, type OrganizeFailure } from './organize'
import { cloudServerDestinations } from './save'

/** Why a move did not go through, in terms the dialog explains. */
export type MoveFailure =
  /** Published as a library, in the middle of an upload, or in the community gallery. */
  | 'not-movable'
  /** A document inside the folder is one of those, or one the person may not move. */
  | 'folder-not-movable'
  /** Only the document's owner or a workspace admin may move it. */
  | 'forbidden'
  /** The target workspace's owner has no storage left. */
  | 'quota'
  /** A folder of the same name is in the place the folder goes to. */
  | 'name-taken'
  /** The folder would go into itself or a folder inside it, or where it already is. */
  | 'invalid-move'
  | 'unavailable'

export type MoveState =
  | { kind: 'ready' }
  | { kind: 'moving' }
  | { kind: 'error'; failure: MoveFailure }

/** The message that says each failure, by its key in the Cloud editor's messages. */
export const MOVE_FAILURE_MESSAGES = {
  'not-movable': 'moveNotMovable',
  'folder-not-movable': 'moveFolderNotMovable',
  forbidden: 'moveForbidden',
  quota: 'moveQuota',
  'name-taken': 'moveNameTaken',
  'invalid-move': 'moveInvalid',
  unavailable: 'moveFailed'
} as const satisfies Record<MoveFailure, string>

export function moveFailureOf(error: unknown): MoveFailure {
  if (!(error instanceof CloudAPIError)) return 'unavailable'
  if (error.code === 'document_not_movable') return 'not-movable'
  if (error.code === 'folder_not_movable') return 'folder-not-movable'
  if (error.code === 'folder_name_taken') return 'name-taken'
  if (error.code === 'folder_move_invalid') return 'invalid-move'
  if (error.code === 'storage_quota_exceeded') return 'quota'
  if (error.status === 403) return 'forbidden'
  return 'unavailable'
}

/**
 * The workspaces a document may be moved into: the ones where the person creates documents, the
 * one it is in too, since it may move to another of its folders. The server's community gallery is
 * left out, since a move there would publish the document.
 */
export function moveDestinations(destinations: SaveDestination[]): SaveDestination[] {
  return destinations.filter(
    (destination) =>
      destination.kind === 'workspace' && canSaveTo(destination) && !destination.public
  )
}

/**
 * Points this device's copies of moved documents at their new workspace, so syncing finds them
 * there, and tells Home the workspaces changed. A copy that cannot be updated is left as it was:
 * the move itself is done. One document says which, so an open tab reads its title again.
 */
async function followMoved(
  documentIds: readonly string[],
  from: StorageLocation,
  to: StorageLocation
): Promise<void> {
  const sameWorkspace = sameStorageLocation(from, to)
  if (!sameWorkspace) {
    try {
      const store = getLocalCanvasStore()
      for (const documentId of documentIds) {
        const copy = await store.getMeta(documentId)
        if (copy && sameStorageLocation(storageLocationOf(copy), from)) {
          await store.updateMeta(documentId, { containerId: to.containerId })
        }
      }
    } catch (error) {
      console.error('[Storage] Pointing a moved document’s copy at its workspace failed:', error)
    }
    // A tab open on a moved document saves to its new workspace, not back to the one it left.
    for (const tab of getTabsSnapshot()) {
      const binding = tab.store.getStorageBinding()
      if (
        binding &&
        documentIds.includes(binding.documentId) &&
        sameStorageLocation(storageLocationOf(binding), from)
      ) {
        tab.store.followStorageMove(binding.documentId, to)
      }
    }
    for (const documentId of documentIds) {
      forgetRecentStorageDocument({ ...storageLocationOf(from), documentId })
    }
  }
  const [only] = documentIds
  const documentId = documentIds.length === 1 ? only : undefined
  emitStorageWorkspaceEvent({ ...storageLocationOf(from), documentId, kind: 'organized' })
  if (!sameWorkspace) {
    emitStorageWorkspaceEvent({ ...storageLocationOf(to), documentId, kind: 'organized' })
  }
}

type Outcome = { ok: true } | { ok: false; failure: MoveFailure }

/**
 * Moves documents of the workspace `from` into a folder of the workspace `to`, or its top level,
 * in one call: all of them move or none, in the same workspace or another, keeping their history
 * and shares. This device's copies follow.
 */
export async function moveCloudDocuments(input: {
  client: Pick<CloudAPIClient, 'moveDocument' | 'moveDocuments'> | null
  documentIds: readonly string[]
  from: StorageLocation
  to: SaveDestination
  folderId: string | null
}): Promise<Outcome> {
  const { client, documentIds, from, to, folderId } = input
  const workspaceId = to.location.containerId
  const only = documentIds.at(0)
  if (!client || !workspaceId || !from.containerId || only === undefined) {
    return { ok: false, failure: 'unavailable' }
  }
  try {
    if (documentIds.length === 1) await client.moveDocument(only, workspaceId, folderId)
    else {
      await client.moveDocuments({
        from: from.containerId,
        documentIds: [...documentIds],
        to: workspaceId,
        folderId
      })
    }
  } catch (error) {
    return { ok: false, failure: moveFailureOf(error) }
  }
  await followMoved(documentIds, from, to.location)
  return { ok: true }
}

/**
 * Moves the server's folder `folderId` into a folder of the workspace `to`, or its top level, in
 * one call, with the folders and live documents inside it. `documentIds` are those documents,
 * whose copies on this device follow when the workspace is another one.
 */
export async function moveCloudFolder(input: {
  client: Pick<CloudAPIClient, 'moveFolder'> | null
  folderId: string
  documentIds: readonly string[]
  from: StorageLocation
  to: SaveDestination
  parentId: string | null
}): Promise<Outcome> {
  const { client, folderId, documentIds, from, to, parentId } = input
  const workspaceId = to.location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    await client.moveFolder(folderId, workspaceId, parentId)
  } catch (error) {
    return { ok: false, failure: moveFailureOf(error) }
  }
  await followMoved(documentIds, from, to.location)
  return { ok: true }
}

/** A document that may be moved, with the folder it is in now. */
export interface MoveSubject extends BatchSubject {
  /** The folder of its workspace it is in; null at the top. */
  folderId: string | null
}

/**
 * Where documents are now when they are all in one place, which marks that place in the dialog;
 * none when they are in several.
 */
export function sharedLocation(
  key: string,
  documents: readonly Pick<MoveSubject, 'folderId'>[]
): MoveLocation | null {
  const places = documents.map((document) => ({ key, folderId: document.folderId }))
  const first = places.at(0)
  if (!first) return null
  return places.every((place) => sameLocation(place, first)) ? first : null
}

/** What is asked to move: documents of the workspace, or a folder with what is inside it. */
export type MoveRequest =
  | { kind: 'documents'; documents: readonly MoveSubject[] }
  | {
      kind: 'folder'
      id: string
      name: string
      /** The folder it is in now; null when it is at the top. */
      parentId: string | null
      /** The live documents inside it and its subfolders. */
      documentIds: readonly string[]
    }

/** What a finished move tells its caller, to refresh the list and say where things went. */
export interface MoveResult {
  /** The documents that moved, which leave the selection; a folder's are the ones inside it. */
  ids: string[]
  subject: { kind: 'documents'; count: number; label: string } | { kind: 'folder'; name: string }
  /** The workspace they went to, by its name. */
  workspace: string
  /** The folder they went into, none at the workspace's top. */
  folder: string | null
}

/** What the move dialog asks of a server. */
type MoveClient = Pick<
  CloudAPIClient,
  'moveDocument' | 'moveDocuments' | 'moveFolder' | 'createFolder' | 'listFolders'
>

/** What making a folder in the move dialog came to: the place it is, or why it was refused. */
export type CreateFolderOutcome =
  | { ok: true; place: MoveLocation }
  | { ok: false; failure: OrganizeFailure }

/**
 * Moving into a folder of one of the server's workspaces, its own included: one document, several
 * of them, or a whole folder, each in one call that moves everything or nothing. What is asked
 * about, what each workspace holds, where it may go, and how the move stands. Workspaces are read
 * when the dialog opens them. `moved` hears each finished move, to refresh what is listed and to
 * say where things went, and `created` a folder made in the dialog.
 */
export function useCloudDocumentMove(options: {
  serverId: () => string
  workspace: () => StorageLocation
  moved: (result: MoveResult) => void
  created: () => void
  /** The signed-in client of the server; its own unless a test stands in. */
  client?: (serverId: string) => MoveClient | null
  /** The workspaces of the server, as places; its own unless a test stands in. */
  places?: (serverId: string) => SaveDestination[]
}) {
  const clientOf = options.client ?? serverClient
  const placesOf = options.places ?? cloudServerDestinations
  const open = ref(false)
  /** What is asked about, kept while the dialog animates closed. */
  const target = shallowRef<MoveRequest | null>(null)
  /** The place picked, none until the person picks one. */
  const selection = ref<MoveLocation | null>(null)
  const state = ref<MoveState>({ kind: 'ready' })
  const listings = ref<Record<string, FolderListing>>({})
  const destinations = computed(() => moveDestinations(placesOf(options.serverId())))
  /** The key of the workspace the request comes from, among the destinations. */
  const ownKey = computed(
    () =>
      destinations.value.find(
        (entry) => entry.location.containerId === options.workspace().containerId
      )?.key ?? null
  )
  const current = computed<MoveLocation | null>(() => {
    const request = target.value
    const key = ownKey.value
    if (!request || !key) return null
    return request.kind === 'folder'
      ? { key, folderId: request.parentId }
      : sharedLocation(key, request.documents)
  })
  /** The folder being moved, which it and what is inside it cannot be moved into. */
  const blocked = computed<MoveLocation | null>(() => {
    const request = target.value
    return request?.kind === 'folder' && ownKey.value
      ? { key: ownKey.value, folderId: request.id }
      : null
  })
  // Answers of an earlier asking never fill a later one.
  let asking = 0
  /**
   * The folders made in the dialog before their workspace's listing was read, by workspace key: a
   * read that started earlier may not have them, so they are put into it when it arrives.
   */
  let madeEarly = new Map<string, FolderRow[]>()

  const foldersOf = (key: string) => {
    const listing = listings.value[key] as FolderListing | undefined
    return listing?.state === 'ready' ? listing.folders : []
  }

  /** The listing read for `key`, with the folders made in the dialog meanwhile. */
  function withMadeEarly(key: string, listing: FolderListing): FolderListing {
    const made = madeEarly.get(key)
    if (listing.state !== 'ready' || !made) return listing
    const read = new Set(listing.folders.map((folder) => folder.id))
    return { state: 'ready', folders: [...listing.folders, ...made.filter((f) => !read.has(f.id))] }
  }

  /** Reads the workspace of `key`, once, when the dialog first needs it. */
  async function load(key: string) {
    const workspaceId = destinations.value.find((entry) => entry.key === key)?.location.containerId
    if (!workspaceId || (key in listings.value && listings.value[key]?.state !== 'failed')) return
    const own = asking
    listings.value = { ...listings.value, [key]: { state: 'loading' } }
    const listing = await readWorkspaceFolders(clientOf(options.serverId()), workspaceId)
    if (own === asking) listings.value = { ...listings.value, [key]: withMadeEarly(key, listing) }
  }

  function ask(request: MoveRequest) {
    asking += 1
    madeEarly = new Map()
    target.value = request
    selection.value = null
    listings.value = {}
    state.value = { kind: 'ready' }
    open.value = true
    const key = current.value?.key ?? ownKey.value
    if (key) void load(key)
  }

  /** Asks to move documents of the workspace, one or many. */
  function requestDocuments(documents: readonly MoveSubject[]) {
    ask({ kind: 'documents', documents })
  }

  /** Asks to move a folder of the workspace, with the live documents inside it. */
  function requestFolder(folder: {
    id: string
    name: string
    parentId: string | null
    documentIds: readonly string[]
  }) {
    ask({ kind: 'folder', ...folder })
  }

  /** A move in flight is not left, so its answer has a dialog to land in. */
  function setOpen(value: boolean) {
    if (!value && state.value.kind === 'moving') return
    open.value = value
  }

  /**
   * Makes a folder inside `parent`, a place of the dialog's tree, on the server at once, and adds
   * it to what the dialog shows. The person picks it afterwards, as in a file browser.
   */
  async function createFolder(parent: MoveLocation, name: string): Promise<CreateFolderOutcome> {
    const workspaceId = destinations.value.find((entry) => entry.key === parent.key)?.location
      .containerId
    const own = asking
    const result = await createCloudFolder({
      client: clientOf(options.serverId()),
      workspaceId,
      parentId: parent.folderId,
      name
    })
    if (!result.ok) return result
    const { id, parentId } = result.folder
    const made = { id, parentId, name: result.folder.name }
    options.created()
    const place = { key: parent.key, folderId: id }
    // A dialog asked again meanwhile is another asking, which the folder is not part of.
    if (own !== asking) return { ok: true, place }
    if (listings.value[parent.key]?.state === 'ready') {
      listings.value = {
        ...listings.value,
        [parent.key]: { state: 'ready', folders: [...foldersOf(parent.key), made] }
      }
    } else {
      // Still being read, or not read: the listing that arrives takes it in.
      madeEarly.set(parent.key, [...(madeEarly.get(parent.key) ?? []), made])
    }
    return { ok: true, place }
  }

  async function confirm() {
    const request = target.value
    const place = selection.value
    const chosen = destinations.value.find((entry) => entry.key === place?.key)
    if (!request || !place || !chosen || state.value.kind === 'moving') return
    if (sameLocation(place, current.value)) return
    if (isBlockedLocation(place, blocked.value, foldersOf(place.key))) return
    state.value = { kind: 'moving' }
    const from = options.workspace()
    const client = clientOf(options.serverId())
    const result =
      request.kind === 'folder'
        ? await moveCloudFolder({
            client,
            folderId: request.id,
            documentIds: request.documentIds,
            from,
            to: chosen,
            parentId: place.folderId
          })
        : await moveCloudDocuments({
            client,
            documentIds: request.documents.map((document) => document.id),
            from,
            to: chosen,
            folderId: place.folderId
          })
    if (!result.ok) {
      state.value = { kind: 'error', failure: result.failure }
      return
    }
    // The dialog keeps drawing the move as it closes; the next asking starts it ready.
    open.value = false
    options.moved({
      ids:
        request.kind === 'folder' ? [...request.documentIds] : request.documents.map((d) => d.id),
      subject:
        request.kind === 'folder'
          ? { kind: 'folder', name: request.name }
          : {
              kind: 'documents',
              count: request.documents.length,
              label: request.documents.at(0)?.name ?? ''
            },
      workspace: chosen.label,
      folder: foldersOf(place.key).find((folder) => folder.id === place.folderId)?.name ?? null
    })
  }

  return {
    open,
    setOpen,
    target,
    selection,
    destinations,
    listings,
    current,
    blocked,
    state,
    request: (document: MoveSubject) => requestDocuments([document]),
    requestDocuments,
    requestFolder,
    createFolder,
    load,
    confirm
  }
}
