import type { CloudAPIClient } from '@open-pencil/cloud/client'
import type { DocumentFolder } from '@open-pencil/cloud/contract'

/** The live folder named `name` inside `parentId`, matched as the server matches names. */
function childFolder(folders: readonly DocumentFolder[], parentId: string | null, name: string) {
  const wanted = name.toLowerCase()
  return folders.find((entry) => entry.parentId === parentId && entry.name.toLowerCase() === wanted)
}

/**
 * The ID of the server's live folder at `path`, folder names from the top down, or null for the
 * workspace's top when `path` is empty; undefined when the server has no folder there. Home still
 * reads folders from document names, and this finds the folder the server stores for one it shows.
 */
export async function folderAtPath(
  client: Pick<CloudAPIClient, 'listFolders'>,
  workspaceId: string,
  path: readonly string[]
): Promise<string | null | undefined> {
  if (path.length === 0) return null
  const folders = await client.listFolders(workspaceId)
  let parentId: string | null = null
  for (const name of path) {
    const folder = childFolder(folders, parentId, name)
    if (!folder) return undefined
    parentId = folder.id
  }
  return parentId
}

/**
 * The ID of the server's folder at `path`, making the folders it lacks there: a folder Home made
 * before it held a document lives in this browser only until something is moved into it.
 */
export async function ensureFolderAtPath(
  client: Pick<CloudAPIClient, 'listFolders' | 'createFolder'>,
  workspaceId: string,
  path: readonly string[]
): Promise<string | null> {
  if (path.length === 0) return null
  const folders = await client.listFolders(workspaceId)
  let parentId: string | null = null
  for (const name of path) {
    const folder: DocumentFolder =
      childFolder(folders, parentId, name) ??
      (await client.createFolder(workspaceId, name, parentId))
    parentId = folder.id
  }
  return parentId
}
