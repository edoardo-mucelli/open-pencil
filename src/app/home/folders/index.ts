import type { DocumentFolder as ServerFolder } from '@open-pencil/cloud/contract'

/** A folder as Home reads it from the server: where it sits and what it is called. */
export type FolderRow = Pick<ServerFolder, 'id' | 'parentId' | 'name'>

/** A document with the label its card shows: its name, as the server has it. */
export interface FolderEntry<T> {
  item: T
  label: string
}

/** A folder of documents, with the folders below it, to any depth. */
export interface FolderNode<T> {
  /** The folder's ID on the server, which keeps it apart from a sibling that is renamed. */
  id: string
  name: string
  /** Every document inside, including those of its subfolders; 0 for a folder with none yet. */
  count: number
  folders: FolderNode<T>[]
  documents: FolderEntry<T>[]
}

/** Documents grouped by the folders the server keeps them in, and the ones that sit in none. */
export interface FolderTree<T> {
  folders: FolderNode<T>[]
  documents: FolderEntry<T>[]
}

/** Whether a name typed for a folder or a document is blank, which the server would refuse. */
export function isBlankName(name: string): boolean {
  return name.trim() === ''
}

function sortFolders<T>(folders: FolderNode<T>[], locale: string): void {
  folders.sort((a, b) => a.name.localeCompare(b.name, locale))
  for (const folder of folders) sortFolders(folder.folders, locale)
}

/**
 * Documents grouped into the folders the server holds, by `parentId` and each document's folder.
 * Folders sort by name, documents keep the order given, and a folder lists its subfolders before
 * its documents. A folder whose parent is not in `folders`, and a document whose folder is not,
 * sit at the top rather than vanish: the lists were read at different moments.
 */
export function buildFolderTree<T>(
  items: readonly T[],
  folders: readonly FolderRow[],
  options: {
    nameOf: (item: T) => string
    folderOf: (item: T) => string | null | undefined
    locale: string
  }
): FolderTree<T> {
  const nodes = new Map<string, FolderNode<T>>(
    folders.map((folder) => [
      folder.id,
      { id: folder.id, name: folder.name, count: 0, folders: [], documents: [] }
    ])
  )
  const tree: FolderTree<T> = { folders: [], documents: [] }
  for (const folder of folders) {
    const node = nodes.get(folder.id)
    if (!node) continue
    const parent = folder.parentId === null ? undefined : nodes.get(folder.parentId)
    // A folder never lists itself, whatever the data says.
    if (parent && parent !== node) parent.folders.push(node)
    else tree.folders.push(node)
  }
  const parents = new Map(folders.map((folder) => [folder.id, folder.parentId]))
  for (const item of items) {
    const entry = { item, label: options.nameOf(item) }
    const folderId = options.folderOf(item)
    const inside = folderId ? nodes.get(folderId) : undefined
    if (!inside) {
      tree.documents.push(entry)
      continue
    }
    inside.documents.push(entry)
    // Every folder from the document's up counts it; a loop in the data stops at the first repeat.
    const seen = new Set<string>()
    for (let id: string | null | undefined = folderId; id && !seen.has(id); id = parents.get(id)) {
      seen.add(id)
      const node = nodes.get(id)
      if (node) node.count += 1
    }
  }
  sortFolders(tree.folders, options.locale)
  return tree
}

/** The IDs of the folder `id` and of every folder below it. */
export function folderSubtreeIDs(folders: readonly FolderRow[], id: string): Set<string> {
  const found = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const folder of folders) {
      if (folder.parentId !== null && found.has(folder.parentId) && !found.has(folder.id)) {
        found.add(folder.id)
        grew = true
      }
    }
  }
  return found
}

/** The folders from the top down that lead to the folder `id`, itself last; none for the top. */
export function folderChain(folders: readonly FolderRow[], id: string | null): FolderRow[] {
  const byID = new Map(folders.map((folder) => [folder.id, folder]))
  const chain: FolderRow[] = []
  for (let next = id === null ? undefined : byID.get(id); next;) {
    // A loop in the data ends the walk at the first repeat.
    if (chain.some((folder) => folder.id === next?.id)) break
    chain.unshift(next)
    next = next.parentId === null ? undefined : byID.get(next.parentId)
  }
  return chain
}
