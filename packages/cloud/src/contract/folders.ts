/**
 * Folders are not stored: a document's folder is the prefix of its name, split on the separator.
 * `Product / Archive / Summary` is the document Summary in the folder Archive of the folder Product.
 * The server and the app read names through these helpers, so both agree on where a folder ends.
 */

/** What separates a folder from the rest of a document name: a slash with a space on each side. */
export const FOLDER_SEPARATOR = ' / '

/** A document name read as the folders above it and its own label. */
export type FolderName = {
  /** The folders from the top down; empty for a document that sits at the top. */
  path: string[]
  /** What the document is called inside its folder. */
  leaf: string
}

/** A name split on the separator, parts trimmed and empty ones dropped. */
export function nameParts(name: string): string[] {
  return name
    .split(FOLDER_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part !== '')
}

/** The folders and the label a document name spells. */
export function splitFolderName(name: string): FolderName {
  const parts = nameParts(name)
  const leaf = parts.pop() ?? ''
  return { path: parts, leaf }
}

/** The document name for a label inside `path`, which is the label itself at the top. */
export function joinFolderName(path: readonly string[], leaf: string): string {
  return [...path, leaf].join(FOLDER_SEPARATOR)
}

/** Whether `path` is `folder` or lies inside it, comparing whole folder names. */
export function isUnder(path: readonly string[], folder: readonly string[]): boolean {
  return folder.length <= path.length && folder.every((part, index) => part === path[index])
}

/** Whether a folder or document name has a part that would read as a separator. */
export function containsFolderSeparator(name: string): boolean {
  return name.includes(FOLDER_SEPARATOR)
}
