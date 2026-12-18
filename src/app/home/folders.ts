/** What separates a folder from the rest of a document name: a slash with a space on each side. */
const FOLDER_SEPARATOR = ' / '

/** A document with the part of its name that remains once the folders above it are taken off. */
export interface FolderEntry<T> {
  item: T
  /** What the document is called inside its folder; its whole name when it sits at the top. */
  label: string
}

/** A folder of documents, with the subfolder level a name can have below it. */
export interface DocumentFolder<T> {
  name: string
  /** Stable across renders and unique in the workspace: `A`, or `A / B` for a subfolder. */
  path: string
  /** Every document inside, including those of its subfolders. */
  count: number
  folders: DocumentFolder<T>[]
  documents: FolderEntry<T>[]
}

/** Documents grouped by the folders their names spell out, and the ones that sit in none. */
export interface FolderTree<T> {
  folders: DocumentFolder<T>[]
  documents: FolderEntry<T>[]
}

/** The name split into the folders and label it spells, without empty parts. */
function nameParts(name: string): string[] {
  return name
    .split(FOLDER_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part !== '')
}

/** The folder called `name` in `folders`, added when it is not there yet. */
function folderNamed<T>(folders: DocumentFolder<T>[], name: string, path: string) {
  let folder = folders.find((candidate) => candidate.name === name)
  if (!folder) {
    folder = { name, path, count: 0, folders: [], documents: [] }
    folders.push(folder)
  }
  return folder
}

function sortFolders<T>(folders: DocumentFolder<T>[], locale: string): void {
  folders.sort((a, b) => a.name.localeCompare(b.name, locale))
  for (const folder of folders) sortFolders(folder.folders, locale)
}

/**
 * Documents grouped into folders by their names: `Team / Project / File` is File in Project in
 * Team, and a name deeper than that keeps the rest in its label. Folders sort by name, documents
 * keep the order given, and a folder lists its subfolders before its documents. A slash without
 * a space on both sides, and empty parts, do not make a folder.
 */
export function groupDocumentsByFolder<T>(
  items: readonly T[],
  nameOf: (item: T) => string,
  locale: string
): FolderTree<T> {
  const tree: FolderTree<T> = { folders: [], documents: [] }
  for (const item of items) {
    const name = nameOf(item)
    const [first, second, ...rest] = nameParts(name)
    if (!first) {
      tree.documents.push({ item, label: name })
    } else if (!second) {
      tree.documents.push({ item, label: first })
    } else {
      const folder = folderNamed(tree.folders, first, first)
      folder.count += 1
      if (rest.length === 0) {
        folder.documents.push({ item, label: second })
      } else {
        const subfolder = folderNamed(
          folder.folders,
          second,
          `${first}${FOLDER_SEPARATOR}${second}`
        )
        subfolder.count += 1
        subfolder.documents.push({ item, label: rest.join(FOLDER_SEPARATOR) })
      }
    }
  }
  sortFolders(tree.folders, locale)
  return tree
}
