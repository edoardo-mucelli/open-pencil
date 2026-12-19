import { ref, shallowRef, watch } from 'vue'

import type { CloudAPIClient } from '@open-pencil/cloud/client'

import type { FolderRow } from '@/app/home/folders'
import type { FolderListing } from '@/app/home/folders/picker'

import { serverClient } from './client'

/** The server's live folders of a workspace, for the move dialog to draw; failed when it cannot list. */
export async function readWorkspaceFolders(
  client: Pick<CloudAPIClient, 'listFolders'> | null,
  workspaceId: string
): Promise<FolderListing> {
  if (!client) return { state: 'failed' }
  try {
    const folders = await client.listFolders(workspaceId)
    return {
      state: 'ready',
      folders: folders.map(({ id, parentId, name }) => ({ id, parentId, name }))
    }
  } catch {
    return { state: 'failed' }
  }
}

/**
 * The server's folders of a workspace, which Home draws its file list from beside the documents.
 * Read when the workspace changes and again on `refresh`, which a later read wins over an earlier
 * one. A read that fails keeps what was shown; `ready` says the first read of the workspace
 * finished, whatever it found, so the list never draws documents flat while it waits.
 */
export function useCloudFolders(options: { serverId: () => string; workspaceId: () => string }) {
  const folders = shallowRef<readonly FolderRow[]>([])
  const ready = ref(false)
  let reading = 0

  async function refresh(): Promise<void> {
    const own = ++reading
    const listing = await readWorkspaceFolders(
      serverClient(options.serverId()),
      options.workspaceId()
    )
    if (own !== reading) return
    if (listing.state === 'ready') folders.value = listing.folders
    ready.value = true
  }

  watch(
    () => [options.serverId(), options.workspaceId()],
    () => {
      folders.value = []
      ready.value = false
      void refresh()
    },
    { immediate: true }
  )

  return { folders, ready, refresh }
}
