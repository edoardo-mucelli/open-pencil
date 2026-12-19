import { computed, ref, shallowRef } from 'vue'

import { CloudAPIError, type CloudAPIClient } from '@open-pencil/cloud/client'
import { splitFolderName } from '@open-pencil/cloud/contract'

import { readEmptyFolders } from '@/app/home/empty-folders'
import { movedDocumentName } from '@/app/home/folders/names'
import { sameLocation, type FolderListing, type MoveLocation } from '@/app/home/folders/picker'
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
 * Moves a Cloud document into a folder of a workspace of its server, `name` being the name it has
 * there, folders included, and keeping its history and shares. In its own workspace that is a
 * rename; elsewhere the document leaves the workspace it was in.
 */
export async function moveCloudDocument(input: {
  client: Pick<CloudAPIClient, 'moveDocument'> | null
  documentId: string
  from: StorageLocation
  to: SaveDestination
  name: string
}): Promise<{ ok: true } | { ok: false; failure: MoveFailure }> {
  const { client, documentId, from, to, name } = input
  const workspaceId = to.location.containerId
  if (!client || !workspaceId) return { ok: false, failure: 'unavailable' }
  try {
    await client.moveDocument(documentId, workspaceId, { name })
  } catch (error) {
    return { ok: false, failure: moveFailureOf(error) }
  }
  await followMove(documentId, from, to.location, name)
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
 * Moving a document into a folder of one of the server's workspaces, its own included: the
 * document asked about, what each workspace holds, where it may go, and how the move stands.
 * Workspaces are read when the dialog opens them. `moved` hears each finished move, to refresh what
 * is listed and to say where the document went.
 */
export function useCloudDocumentMove(options: {
  serverId: () => string
  workspace: () => StorageLocation
  moved: (result: { name: string; workspace: string; folder: string | null }) => void
}) {
  const open = ref(false)
  /** The document asked about, kept while the dialog animates closed. */
  const target = shallowRef<{ id: string; name: string } | null>(null)
  /** The place picked, none until the person picks one. */
  const selection = ref<MoveLocation | null>(null)
  const state = ref<MoveState>({ kind: 'ready' })
  const listings = ref<Record<string, FolderListing>>({})
  const destinations = computed(() => moveDestinations(cloudServerDestinations(options.serverId())))
  const current = computed<MoveLocation | null>(() => {
    const key = destinations.value.find(
      (entry) => entry.location.containerId === options.workspace().containerId
    )?.key
    return key && target.value ? currentLocation(key, target.value.name) : null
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

  function request(document: { id: string; name: string }) {
    asking += 1
    target.value = document
    selection.value = null
    listings.value = {}
    state.value = { kind: 'ready' }
    open.value = true
    if (current.value) void load(current.value.key)
  }

  /** A move in flight is not left, so its answer has a dialog to land in. */
  function setOpen(value: boolean) {
    if (!value && state.value.kind === 'moving') return
    open.value = value
  }

  async function confirm() {
    const document = target.value
    const place = selection.value
    const chosen = destinations.value.find((entry) => entry.key === place?.key)
    if (!document || !place || !chosen || state.value.kind === 'moving') return
    if (sameLocation(place, current.value)) return
    state.value = { kind: 'moving' }
    const result = await moveCloudDocument({
      client: serverClient(options.serverId()),
      documentId: document.id,
      from: options.workspace(),
      to: chosen,
      name: movedDocumentName(document.name, place.path)
    })
    if (!result.ok) {
      state.value = { kind: 'error', failure: result.failure }
      return
    }
    state.value = { kind: 'ready' }
    open.value = false
    options.moved({
      name: splitFolderName(document.name).leaf || document.name,
      workspace: chosen.label,
      folder: place.path.at(-1) ?? null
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
    state,
    request,
    load,
    confirm
  }
}
