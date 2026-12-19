import { searchFold } from '@open-pencil/std/strings'

import type { FolderEntry, FolderNode, FolderTree } from '.'

/**
 * `tree` as Home's search shows it: every folder stays where it is, and holds only the documents
 * whose name has `query` in it, or all of its documents, its subfolders' included, when its own
 * name has it. A folder's `count` becomes the documents it shows, its subfolders' included.
 * `query` comes folded with `searchFold`; an empty one leaves the tree as it is.
 */
export function searchFolderTree<T>(tree: FolderTree<T>, query: string): FolderTree<T> {
  if (!query) return tree
  const matches = (entry: FolderEntry<T>) => searchFold(entry.label).includes(query)
  const search = (folder: FolderNode<T>, named: boolean): FolderNode<T> => {
    const all = named || searchFold(folder.name).includes(query)
    const folders = folder.folders.map((subfolder) => search(subfolder, all))
    const documents = all ? folder.documents : folder.documents.filter(matches)
    const count = folders.reduce((sum, subfolder) => sum + subfolder.count, documents.length)
    return { ...folder, count, folders, documents }
  }
  return {
    folders: tree.folders.map((folder) => search(folder, false)),
    documents: tree.documents.filter(matches)
  }
}

/** The IDs of the folders a search opens: those it shows a document in, at any depth below. */
export function searchOpenFolderIDs<T>(tree: FolderTree<T>): Set<string> {
  const open = new Set<string>()
  const visit = (folder: FolderNode<T>) => {
    if (folder.count > 0) open.add(folder.id)
    folder.folders.forEach(visit)
  }
  tree.folders.forEach(visit)
  return open
}
