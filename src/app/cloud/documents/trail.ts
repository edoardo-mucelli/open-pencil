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

/**
 * The folders the open Cloud document is in, for its title to show above its name. Read when the
 * document or its place changes and when Home moves things around, not as it is renamed or edited;
 * empty without a signed-in server or when it cannot be read.
 */
export function useCloudFolderTrail(binding: () => StorageDocumentBinding | null) {
  const trail = shallowRef<string[]>([])
  let reading = 0

  async function refresh(): Promise<void> {
    const current = binding()
    const read = ++reading
    let names: string[] = []
    if (current && isCloudBinding(current) && current.profileId && current.containerId) {
      const client = serverClient(current.profileId)
      if (client) {
        names = await readFolderTrail(client, current.containerId, current.documentId).catch(
          () => []
        )
      }
    }
    if (read === reading) trail.value = names
  }

  watch(
    () => {
      const current = binding()
      return current
        ? [current.providerId, current.profileId, current.containerId, current.documentId]
        : null
    },
    () => void refresh(),
    { immediate: true }
  )
  tryOnScopeDispose(
    onStorageWorkspaceEvent((event) => {
      const current = binding()
      if (!current || event.kind !== 'changed') return
      if (event.documentId !== undefined && event.documentId !== current.documentId) return
      if (sameStorageLocation(event, storageLocationOf(current))) void refresh()
    })
  )
  return trail
}
