import { computed, ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'
import { splitFolderName } from '@open-pencil/cloud/contract'

import { readEmptyFolders, type useEmptyFolders } from '@/app/home/empty-folders'
import { movedFolderName } from '@/app/home/folders/names'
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

import { findCloudServer } from '../servers/store'
import { cloudAPIClient, cloudConnection } from '../sessions/connection'
import {
  documentLabel,
  planDocumentMoves,
  planFolderMoves,
  runBatch,
  type BatchFailed,
  type BatchProgress,
  type BatchSubject
} from './batch'
import { ensureFolderAtPath, folderAtPath } from './folder-path'
import { followNames } from './follow'
import { cloudServerDestinations } from './save'

/** Why a move did not go through, in terms the dialog explains. */
export type MoveFailure =
  /** Published as a library, in the middle of an upload, or in the community gallery. */
  | 'not-movable'
  /** Only the document's owner or a workspace admin may move it. */
  | 'forbidden'
  /** The target workspace's owner has no storage left. */
  | 'quota'
  /** A name would be longer than a document name may be once the folders above it are counted. */
  | 'too-long'
  | 'unavailable'

export type MoveState =
  | { kind: 'ready' }
  /** `progress` says which of many documents the dialog is on. */
  | { kind: 'moving'; progress?: BatchProgress }
  | { kind: 'error'; failure: MoveFailure }
  /** Some of many documents did not move, which the dialog lists; the rest are where they were sent. */
  | { kind: 'partial'; failed: BatchFailed<MoveFailure>[] }

/** The message that says each failure, by its key in the Cloud editor's messages. */
export const MOVE_FAILURE_MESSAGES = {
  'not-movable': 'moveNotMovable',
  forbidden: 'moveForbidden',
  quota: 'moveQuota',
  'too-long': 'organizeTooLong',
  unavailable: 'moveFailed'
} as const satisfies Record<MoveFailure, string>

export function moveFailureOf(error: unknown): MoveFailure {
  if (!(error instanceof CloudAPIError)) return 'unavailable'
  if (error.code === 'document_not_movable') return 'not-movable'
  if (error.code === 'storage_quota_exceeded') return 'quota'
  if (error.code === 'invalid_request') return 'too-long'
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
 * Points this device's copy of a moved document at its new workspace and name, so syncing finds
 * it there and does not send the old name back, and tells Home the workspaces changed. A copy that
 * cannot be updated is left as it was: the move itself is done.
 */
async function followMove(
  documentId: string,
  from: StorageLocation,
  to: StorageLocation,
  name: string
): Promise<void> {
  const sameWorkspace = sameStorageLocation(from, to)
  try {
    const store = getLocalCanvasStore()
    const copy = await store.getMeta(documentId)
    if (copy && sameStorageLocation(storageLocationOf(copy), from)) {
      await store.updateMeta(documentId, {
        name,
        ...(sameWorkspace ? {} : { containerId: to.containerId })
      })
    }
  } catch (error) {
    console.error('[Storage] Pointing a moved document’s copy at its workspace failed:', error)
  }
  if (!sameWorkspace) forgetRecentStorageDocument({ ...storageLocationOf(from), documentId })
  emitStorageWorkspaceEvent({ ...storageLocationOf(from), documentId, kind: 'changed' })
  if (!sameWorkspace) {
    emitStorageWorkspaceEvent({ ...storageLocationOf(to), documentId, kind: 'changed' })
  }
}

/**
 * Moves a Cloud document into the server's folder of a workspace that `name` spells, folders
 * first, keeping its history and shares; elsewhere the document leaves the workspace it was in.
 * Folders the server lacks there are made first. The server keeps the document's own name, the
 * last part of `name`.
 */
export async function moveCloudDocument(input: {
  client: Pick<CloudAPIClient, 'listFolders' | 'createFolder' | 'moveDocument'> | null
  documentId: string
  from: StorageLocation
  to: SaveDestination
  name: string
}): Promise<{ ok: true } | { ok: false; failure: MoveFailure }> {
  const { client, documentId, from, to, name } = input
  const workspaceId = to.location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  const { path, leaf } = splitFolderName(name)
  try {
    const folderId = await ensureFolderAtPath(client, workspaceId, path)
    await client.moveDocument(documentId, workspaceId, folderId)
  } catch (error) {
    return { ok: false, failure: moveFailureOf(error) }
  }
  await followMove(documentId, from, to.location, leaf || name)
  return { ok: true }
}

/**
 * Moves the server's folder at `path` of a workspace into its folder at `to`, the top when empty
 * and made first when the server lacks it, in one call, and this device's copies follow.
 */
export async function moveCloudFolder(input: {
  client: Pick<CloudAPIClient, 'listFolders' | 'createFolder' | 'moveFolder'> | null
  location: StorageLocation
  path: string[]
  to: string[]
}): Promise<{ ok: true } | { ok: false; failure: MoveFailure }> {
  const { client, location, path, to } = input
  const workspaceId = location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    const folderId = await folderAtPath(client, workspaceId, path)
    if (!folderId) return { ok: false, failure: 'unavailable' }
    const parentId = await ensureFolderAtPath(client, workspaceId, to)
    await client.moveFolder(folderId, workspaceId, parentId)
  } catch (error) {
    return { ok: false, failure: moveFailureOf(error) }
  }
  await followNames(location, (copy) => movedFolderName(copy.name, path, to))
  return { ok: true }
}

/** The signed-in client of a server, or null while the app cannot reach it as someone. */
export function serverClient(serverId: string): CloudAPIClient | null {
  const server = findCloudServer(serverId)
  const discovery = server ? cloudConnection(serverId).discovery : null
  return server && discovery ? cloudAPIClient(server, discovery) : null
}

/**
 * What a workspace's documents say about its folders, for the move dialog to draw: their names,
 * and the empty folders this browser remembers for it; failed when the server could not list them.
 */
export async function readWorkspaceFolders(
  client: Pick<CloudAPIClient, 'listDocuments'> | null,
  workspaceId: string
): Promise<FolderListing> {
  if (!client) return { state: 'failed' }
  try {
    const documents = await client.listDocuments(workspaceId)
    return {
      state: 'ready',
      names: documents.map((document) => document.name),
      empty: readEmptyFolders(workspaceId)
    }
  } catch {
    return { state: 'failed' }
  }
}

/** Where the document with `name` is now, in the workspace of `key`. */
export function currentLocation(key: string, name: string): MoveLocation {
  return { key, path: splitFolderName(name).path }
}

/**
 * Where documents are now when they are all in one place, which marks that place in the dialog;
 * none when they are in several.
 */
export function sharedLocation(
  key: string,
  documents: readonly BatchSubject[]
): MoveLocation | null {
  const [first, ...others] = documents.map((document) => currentLocation(key, document.name))
  if (!first) return null
  return others.every((place) => sameLocation(place, first)) ? first : null
}

/** What is asked to move: documents of the workspace, or a folder with the live documents in it. */
export type MoveRequest =
  | { kind: 'documents'; documents: readonly BatchSubject[] }
  | { kind: 'folder'; path: string[]; documents: readonly BatchSubject[] }

/** What a finished move tells its caller, to refresh the list and say where things went. */
export interface MoveResult {
  /** The documents that went one by one; none when a folder moved within its workspace. */
  ids: string[]
  subject: { kind: 'documents'; count: number; label: string } | { kind: 'folder'; name: string }
  /** The workspace they went to, by its name. */
  workspace: string
  /** The folder they went into, none at the workspace's top. */
  folder: string | null
}

/** Where a move goes: the place picked, its workspace, and whether that is the one it starts in. */
interface Destination {
  place: MoveLocation
  chosen: SaveDestination
  sameWorkspace: boolean
}

/**
 * Moving into a folder of one of the server's workspaces, its own included: one document, several
 * of them, or a whole folder. What is asked about, what each workspace holds, where it may go, and
 * how the move stands. Workspaces are read when the dialog opens them. Many documents move one
 * after another, so the dialog shows where it is, and the ones that fail stay listed in it.
 * `moved` hears each finished move, to refresh what is listed and to say where things went, and
 * `empty` follows the folders this browser keeps for the workspace.
 */
export function useCloudDocumentMove(options: {
  serverId: () => string
  workspace: () => StorageLocation
  empty: Pick<ReturnType<typeof useEmptyFolders>, 'move' | 'drop'>
  moved: (result: MoveResult) => void
}) {
  const open = ref(false)
  /** What is asked about, kept while the dialog animates closed. */
  const target = shallowRef<MoveRequest | null>(null)
  /** The place picked, none until the person picks one. */
  const selection = ref<MoveLocation | null>(null)
  const state = ref<MoveState>({ kind: 'ready' })
  const listings = ref<Record<string, FolderListing>>({})
  const destinations = computed(() => moveDestinations(cloudServerDestinations(options.serverId())))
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
      ? { key, path: request.path.slice(0, -1) }
      : sharedLocation(key, request.documents)
  })
  /** The folder being moved, which it and what is inside it cannot be moved into. */
  const blocked = computed<MoveLocation | null>(() => {
    const request = target.value
    return request?.kind === 'folder' && ownKey.value
      ? { key: ownKey.value, path: request.path }
      : null
  })
  // Answers of an earlier asking never fill a later one.
  let asking = 0

  /** Reads the workspace of `key`, once, when the dialog first needs it. */
  async function load(key: string) {
    const workspaceId = destinations.value.find((entry) => entry.key === key)?.location.containerId
    if (!workspaceId || (key in listings.value && listings.value[key]?.state !== 'failed')) return
    const own = asking
    listings.value = { ...listings.value, [key]: { state: 'loading' } }
    const listing = await readWorkspaceFolders(serverClient(options.serverId()), workspaceId)
    if (own === asking) listings.value = { ...listings.value, [key]: listing }
  }

  function ask(request: MoveRequest) {
    asking += 1
    target.value = request
    selection.value = null
    listings.value = {}
    state.value = { kind: 'ready' }
    open.value = true
    const key = current.value?.key ?? ownKey.value
    if (key) void load(key)
  }

  /** Asks to move documents of the workspace, one or many. */
  function requestDocuments(documents: readonly BatchSubject[]) {
    ask({ kind: 'documents', documents })
  }

  /** Asks to move the folder at `path`, with the live documents under it. */
  function requestFolder(path: string[], documents: readonly BatchSubject[]) {
    ask({ kind: 'folder', path, documents })
  }

  /** A move in flight is not left, so its answer has a dialog to land in. */
  function setOpen(value: boolean) {
    if (!value && state.value.kind === 'moving') return
    open.value = value
  }

  /** Closes the dialog and tells the caller what moved where. */
  function finish(result: MoveResult) {
    state.value = { kind: 'ready' }
    open.value = false
    options.moved(result)
  }

  /** Moves the folder to a folder of its own workspace, in one call. */
  async function moveFolderHere(
    request: Extract<MoveRequest, { kind: 'folder' }>,
    { place, chosen }: Destination
  ) {
    const result = await moveCloudFolder({
      client: serverClient(options.serverId()),
      location: options.workspace(),
      path: request.path,
      to: place.path
    })
    if (!result.ok) {
      state.value = { kind: 'error', failure: result.failure }
      return
    }
    options.empty.move(request.path, place.path)
    finish({
      ids: [],
      subject: { kind: 'folder', name: request.path.at(-1) ?? '' },
      workspace: chosen.label,
      folder: place.path.at(-1) ?? null
    })
  }

  /**
   * Moves the documents of the request one after another, a folder's to another workspace with the
   * names that keep its structure. The ones that fail stay in the request, so a new try is about
   * them, and the dialog lists them.
   */
  async function moveDocumentsOneByOne(request: MoveRequest, destination: Destination) {
    const { place, chosen, sameWorkspace } = destination
    const moves =
      request.kind === 'folder'
        ? planFolderMoves(request.documents, request.path, place.path)
        : planDocumentMoves(request.documents, place.path, sameWorkspace).moves
    const names = new Map(moves.map((move) => [move.id, move.to]))
    const outcome = await runBatch<MoveFailure>(
      moves,
      async (subject) => {
        const result = await moveCloudDocument({
          client: serverClient(options.serverId()),
          documentId: subject.id,
          from: options.workspace(),
          to: chosen,
          name: names.get(subject.id) ?? subject.name
        })
        return result.ok ? null : result.failure
      },
      {
        unexpected: 'unavailable',
        progress: (progress) => {
          if (progress.total > 1) state.value = { kind: 'moving', progress }
        }
      }
    )
    const allMoved = outcome.failed.length === 0
    const wholeFolder = request.kind === 'folder' && allMoved
    if (outcome.done.length > 0 || wholeFolder) {
      const [first] = outcome.done
      const result: MoveResult = {
        ids: outcome.done.map((subject) => subject.id),
        // A folder that left some documents behind went in part only, which is told as documents.
        subject:
          request.kind === 'folder' && wholeFolder
            ? { kind: 'folder', name: request.path.at(-1) ?? '' }
            : {
                kind: 'documents',
                count: outcome.done.length,
                label: documentLabel(first?.name ?? '')
              },
        workspace: chosen.label,
        folder: place.path.at(-1) ?? null
      }
      options.moved(result)
    }
    if (request.kind === 'folder' && allMoved) options.empty.drop(request.path)
    const [lone] = outcome.failed
    if (!lone) {
      state.value = { kind: 'ready' }
      open.value = false
      return
    }
    // What failed is what a new try is about; the rest is where it was sent.
    const failedIds = new Set(outcome.failed.map((failed) => failed.id))
    target.value = {
      ...request,
      documents: request.documents.filter((document) => failedIds.has(document.id))
    }
    state.value =
      moves.length === 1
        ? { kind: 'error', failure: lone.failure }
        : { kind: 'partial', failed: outcome.failed }
  }

  async function confirm() {
    const request = target.value
    const place = selection.value
    const chosen = destinations.value.find((entry) => entry.key === place?.key)
    if (!request || !place || !chosen || state.value.kind === 'moving') return
    if (sameLocation(place, current.value) || isBlockedLocation(place, blocked.value)) return
    const destination: Destination = {
      place,
      chosen,
      sameWorkspace: chosen.location.containerId === options.workspace().containerId
    }
    state.value = { kind: 'moving' }
    if (request.kind === 'folder' && destination.sameWorkspace) {
      await moveFolderHere(request, destination)
    } else {
      await moveDocumentsOneByOne(request, destination)
    }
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
    request: (document: BatchSubject) => requestDocuments([document]),
    requestDocuments,
    requestFolder,
    load,
    confirm
  }
}
