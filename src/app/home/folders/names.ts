import {
  containsFolderSeparator,
  isUnder,
  joinFolderName,
  splitFolderName
} from '@open-pencil/cloud/contract'

/** Why a name typed for a folder or a document is not one it may have. */
export type NameProblem = 'empty' | 'separator'

/**
 * What is wrong with a name a person typed for one folder or one document, before the server is
 * asked: it is blank, or it holds the separator, which would make it several folders.
 */
export function nameProblem(name: string): NameProblem | null {
  if (name.trim() === '') return 'empty'
  return containsFolderSeparator(name) ? 'separator' : null
}

/** The document's name with `leaf` in place of its own label, in the folders it is in. */
export function nameWithLeaf(documentName: string, leaf: string): string {
  return joinFolderName(splitFolderName(documentName).path, leaf.trim())
}

/** The folder path `path` becomes when the last folder of `folder` is renamed to `name`, or null if it is not inside. */
export function renamedFolderPath(
  path: readonly string[],
  folder: readonly string[],
  name: string
): string[] | null {
  if (folder.length === 0 || !isUnder(path, folder)) return null
  return path.map((part, index) => (index === folder.length - 1 ? name : part))
}

/** The name of a document once `folder` is renamed to `name`, or null when it is not under it. */
export function renamedFolderName(
  documentName: string,
  folder: readonly string[],
  name: string
): string | null {
  const { path, leaf } = splitFolderName(documentName)
  const renamed = renamedFolderPath(path, folder, name)
  return renamed ? joinFolderName(renamed, leaf) : null
}

/**
 * Why a folder cannot be moved into `to`: that is the folder itself or a folder inside it, or the
 * folder it is in already, where moving it changes nothing. `to` is empty for a workspace's top.
 */
export type FolderMoveProblem = 'inside' | 'parent'

export function folderMoveProblem(
  folder: readonly string[],
  to: readonly string[]
): FolderMoveProblem | null {
  if (isUnder(to, folder)) return 'inside'
  const parent = folder.slice(0, -1)
  return to.length === parent.length && isUnder(to, parent) ? 'parent' : null
}

/**
 * The folder path `path` becomes when `folder` is moved into `to`: the part of it that leads to
 * `folder` is swapped for `to` and the folder's own name, or null when `path` is not inside it.
 */
export function movedFolderPath(
  path: readonly string[],
  folder: readonly string[],
  to: readonly string[]
): string[] | null {
  const own = folder.at(-1)
  if (own === undefined || !isUnder(path, folder)) return null
  return [...to, own, ...path.slice(folder.length)]
}

/**
 * The name of a document once `folder` is moved into `to`, in the same workspace or another one,
 * or null when it is not under it. The folders below `folder` and the document's label are kept.
 */
export function movedFolderName(
  documentName: string,
  folder: readonly string[],
  to: readonly string[]
): string | null {
  const { path, leaf } = splitFolderName(documentName)
  const moved = movedFolderPath(path, folder, to)
  return moved ? joinFolderName(moved, leaf) : null
}

/** The name a document takes when it moves into the folder `path`, keeping its own label. */
export function movedDocumentName(documentName: string, path: readonly string[]): string {
  return joinFolderName(path, splitFolderName(documentName).leaf || documentName.trim())
}
