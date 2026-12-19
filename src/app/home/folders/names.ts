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

/** The name a document takes when it moves into the folder `path`, keeping its own label. */
export function movedDocumentName(documentName: string, path: readonly string[]): string {
  return joinFolderName(path, splitFolderName(documentName).leaf || documentName.trim())
}
