import { FOLDER_SEPARATOR, splitFolderName } from '@open-pencil/cloud/contract'

/** A document with the part of its name that remains once the folders above it are taken off. */
export interface FolderEntry<T> {
  item: T
  /** What the document is called inside its folder; its whole name when it sits at the top. */
  label: string
}

/** A folder of documents, with the folders below it, to any depth. */
export interface DocumentFolder<T> {
  name: string
  /** Stable across renders and unique in the workspace: `A`, or `A / B` for a subfolder. */
  path: string
  /** The folders from the top down that lead here, this one last. */
  segments: string[]
  /** Every document inside, including those of its subfolders; 0 for a folder with none yet. */
  count: number
  folders: DocumentFolder<T>[]
  documents: FolderEntry<T>[]
}

/** Documents grouped by the folders their names spell out, and the ones that sit in none. */
export interface FolderTree<T> {
  folders: DocumentFolder<T>[]
  documents: FolderEntry<T>[]
}

/** The key of a folder in `DocumentFolder.path`: its segments joined as a document name does. */
export function folderKey(segments: readonly string[]): string {
  return segments.join(FOLDER_SEPARATOR)
}

/** The folder called `name` in `folders`, added when it is not there yet. */
function folderNamed<T>(folders: DocumentFolder<T>[], name: string, segments: string[]) {
  let folder = folders.find((candidate) => candidate.name === name)
  if (!folder) {
    folder = { name, path: folderKey(segments), segments, count: 0, folders: [], documents: [] }
    folders.push(folder)
  }
  return folder
}

/** The folders along `segments`, each added when missing, from the top down. */
function foldersAlong<T>(tree: FolderTree<T>, segments: readonly string[]): DocumentFolder<T>[] {
  const along: DocumentFolder<T>[] = []
  let level = tree.folders
  for (const [index, name] of segments.entries()) {
    const folder = folderNamed(level, name, segments.slice(0, index + 1))
    along.push(folder)
    level = folder.folders
  }
  return along
}

function sortFolders<T>(folders: DocumentFolder<T>[], locale: string): void {
  folders.sort((a, b) => a.name.localeCompare(b.name, locale))
  for (const folder of folders) sortFolders(folder.folders, locale)
}

/**
 * Documents grouped into folders by their names: `Team / Project / File` is File in Project in
 * Team, to any depth. Folders sort by name, documents keep the order given, and a folder lists its
 * subfolders before its documents. A slash without a space on both sides, and empty parts, do not
 * make a folder. `emptyFolders` are folders to show although no document is in them yet; they
 * count no documents and add nothing a document already made.
 */
export function groupDocumentsByFolder<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
  locale: string,
  emptyFolders: readonly (readonly string[])[] = []
): FolderTree<T> {
  const tree: FolderTree<T> = { folders: [], documents: [] }
  for (const item of items) {
    const name = nameOf(item)
    const { path, leaf } = splitFolderName(name)
    if (!leaf) {
      tree.documents.push({ item, label: name })
      continue
    }
    const along = foldersAlong(tree, path)
    for (const folder of along) folder.count += 1
    const entry = { item, label: leaf }
    const inside = along.at(-1)
    if (inside) inside.documents.push(entry)
    else tree.documents.push(entry)
  }
  for (const path of emptyFolders) foldersAlong(tree, path)
  sortFolders(tree.folders, locale)
  return tree
}
