import { tryOnScopeDispose } from '@vueuse/core'
import { shallowRef, watch } from 'vue'

import type { CloudAPIClient } from '@open-pencil/cloud/client'

import { folderChain } from '@/app/home/folders'
import {
  sameStorageLocation,
  storageLocationOf,
  type StorageDocumentBinding
} from '@/app/integrations/storage'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { serverClient } from './client'
import { isCloudBinding } from './status'

/**
 * The names of the folders a document is in, from the top down, as the server has them; none for a
 * document at the top of its workspace or one the server does not list.
 */
export async function readFolderTrail(
  client: Pick<CloudAPIClient, 'listDocuments' | 'listFolders'>,
  workspaceId: string,
  documentId: string
): Promise<string[]> {
  const [documents, folders] = await Promise.all([
    client.listDocuments(workspaceId),
    client.listFolders(workspaceId)
  ])
  const folderId = documents.find((document) => document.id === documentId)?.folderId ?? null
  return folderChain(folders, folderId).map((folder) => folder.name)
}

/** The folders `current` is in on its server; none for a document that is not Cloud's. */
async function readServerTrail(current: StorageDocumentBinding): Promise<string[]> {
  if (!isCloudBinding(current) || !current.profileId || !current.containerId) return []
  const client = serverClient(current.profileId)
  return client ? readFolderTrail(client, current.containerId, current.documentId) : []
}

/**
 * The folders the open Cloud document is in, for its title to show above its name. Read when the
 * document or its place changes and when Home moves, renames or trashes things, never as the
 * document is saved or renamed, since a read lists the whole workspace. Empty without a signed-in
 * server. A read that fails leaves the folders last shown when the document is still in the same
 * workspace; after a move to another one it clears them, since those folders are not there. `read`
 * stands in for the server in tests.
 */
export function useCloudFolderTrail(
  binding: () => StorageDocumentBinding | null,
  read: (current: StorageDocumentBinding) => Promise<string[]> = readServerTrail
) {
  const trail = shallowRef<string[]>([])
  let reading = 0

  async function refresh(documentChanged: boolean, moved = false): Promise<void> {
    const current = binding()
    const asked = ++reading
    // The folders shown belong to another document, so they go at once, read or not.
    if ((documentChanged || !current) && trail.value.length > 0) trail.value = []
    if (!current) return
    let names: string[]
    try {
      names = await read(current)
    } catch {
      // Folders of the workspace the document left are not where it is now.
      if (moved && asked === reading) trail.value = []
      return
    }
    if (asked === reading) trail.value = names
  }

  watch(
    () => {
      const current = binding()
      return current
        ? ([
            current.documentId,
            current.providerId,
            current.profileId,
            current.containerId
          ] as const)
        : null
    },
    // The same document in another workspace, as after a move, keeps its folders until it is read.
    (next, previous) =>
      void refresh(next?.[0] !== previous?.[0], next?.[3] !== previous?.[3] && previous != null),
    { immediate: true }
  )
  tryOnScopeDispose(
    onStorageWorkspaceEvent((event) => {
      const current = binding()
      if (!current || event.kind !== 'organized') return
      if (event.documentId !== undefined && event.documentId !== current.documentId) return
      if (sameStorageLocation(event, storageLocationOf(current))) void refresh(false)
    })
  )
  return trail
}
