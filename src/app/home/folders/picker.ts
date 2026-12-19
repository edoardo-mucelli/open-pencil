import { searchFold } from '@open-pencil/std/strings'

import { folderChain, folderSubtreeIDs, type FolderRow } from '.'

/** A place in the workspaces of a server: a workspace, or a folder of it; the top without one. */
export interface MoveLocation {
  /** The workspace's destination key. */
  key: string
  /** The folder's ID on the server; null for the workspace's top level. */
  folderId: string | null
}

/** What the server holds of a workspace's folders, as the move dialog reads it. */
export type FolderListing =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; folders: readonly FolderRow[] }

/** A workspace as a root of the picker. */
export interface PickerWorkspace {
  key: string
  label: string
  listing: FolderListing
}

/** One row of the picker's tree. */
export type PickerNode =
  | { kind: 'workspace'; id: string; name: string; location: MoveLocation; children?: PickerNode[] }
  | {
      kind: 'folder'
      id: string
      name: string
      location: MoveLocation
      /** The folder being moved, or one inside it: no place that folder can go. */
      blocked: boolean
      children?: PickerNode[]
    }
  /** The workspace `key` is being read. */
  | { kind: 'loading'; id: string; key: string }
  /** The workspace `key` could not be read. */
  | { kind: 'failed'; id: string; key: string }
  /** Where the name of a new folder is typed, first inside `parent`. */
  | { kind: 'draft'; id: string; parent: MoveLocation }

/** A row that stands for a place a document can go. */
export type PickerPlace = Extract<PickerNode, { kind: 'workspace' | 'folder' }>

export const isPickerPlace = (node: PickerNode): node is PickerPlace =>
  node.kind === 'workspace' || node.kind === 'folder'

/** The ID of the row of a workspace. */
export const workspaceNodeID = (key: string) => `workspace:${key}`

/** The ID of the row of a folder of a workspace; the workspace's own row for its top level. */
export const folderNodeID = (key: string, folderId: string | null) =>
  folderId === null ? workspaceNodeID(key) : `folder:${key}:${folderId}`

/** The ID of the row of a place. */
export const locationNodeID = (location: MoveLocation) =>
  folderNodeID(location.key, location.folderId)

export function sameLocation(a: MoveLocation | null, b: MoveLocation | null): boolean {
  return a !== null && b !== null && a.key === b.key && a.folderId === b.folderId
}

/**
 * Whether `location` is `blocked`, a folder being moved, or a folder inside it: no place the
 * folder can go. `folders` are the ones of `location`'s workspace; another workspace has none.
 */
export function isBlockedLocation(
  location: MoveLocation,
  blocked: MoveLocation | null,
  folders: readonly FolderRow[]
): boolean {
  if (blocked === null || blocked.folderId === null || location.key !== blocked.key) return false
  if (location.folderId === null) return false
  return folderSubtreeIDs(folders, blocked.folderId).has(location.folderId)
}

function folderNodes(
  key: string,
  folders: readonly FolderRow[],
  parentId: string | null,
  blocked: ReadonlySet<string>,
  locale: string
): PickerNode[] {
  const known = new Set(folders.map((folder) => folder.id))
  return folders
    .filter((folder) =>
      // A folder whose parent is not listed sits at the top rather than vanishes.
      parentId === null
        ? folder.parentId === null || !known.has(folder.parentId)
        : folder.parentId === parentId
    )
    .toSorted((a, b) => a.name.localeCompare(b.name, locale))
    .map((folder): PickerNode => {
      const children = folderNodes(key, folders, folder.id, blocked, locale)
      return {
        kind: 'folder',
        id: folderNodeID(key, folder.id),
        name: folder.name,
        location: { key, folderId: folder.id },
        blocked: blocked.has(folder.id),
        children: children.length ? children : undefined
      }
    })
}

/**
 * The picker's tree: a root per workspace and, below it, the server's folders to any depth, sorted
 * by name. A workspace not read yet has a loading row to open, and one that failed a row saying
 * so. `blocked` is the folder being moved: it and the folders inside it are marked.
 */
export function pickerTree(
  workspaces: readonly PickerWorkspace[],
  blocked: MoveLocation | null,
  locale: string
): PickerNode[] {
  return workspaces.map((workspace): PickerNode => {
    const { key, label, listing } = workspace
    const location: MoveLocation = { key, folderId: null }
    const id = workspaceNodeID(key)
    if (listing.state !== 'ready') {
      const status: PickerNode =
        listing.state === 'failed'
          ? { kind: 'failed', id: `failed:${key}`, key }
          : { kind: 'loading', id: `loading:${key}`, key }
      return { kind: 'workspace', id, name: label, location, children: [status] }
    }
    const blockedIDs =
      blocked?.key === key && blocked.folderId !== null
        ? folderSubtreeIDs(listing.folders, blocked.folderId)
        : new Set<string>()
    const children = folderNodes(key, listing.folders, null, blockedIDs, locale)
    return {
      kind: 'workspace',
      id,
      name: label,
      location,
      children: children.length ? children : undefined
    }
  })
}

/** A name or a search folded the same way, so case and accents do not matter. */
function foldedForSearch(text: string): string {
  return searchFold(text.normalize('NFD').replaceAll(/\p{M}/gu, ''))
}

/**
 * The part of `nodes` that matches `query`: the workspaces and folders whose name holds it, with
 * the ancestors that lead to them. Rows saying a workspace is loading or failed stay with it, so a
 * search never reads as empty before every workspace is in. A blank query keeps every row. The
 * place `kept`, the one picked, stays whatever its name, so a folder just made under a search
 * shows where it was made.
 */
export function searchPickerTree(
  nodes: readonly PickerNode[],
  query: string,
  kept: MoveLocation | null = null
): PickerNode[] {
  const needle = foldedForSearch(query.trim())
  if (needle === '') return [...nodes]
  const filter = (node: PickerNode): PickerNode | null => {
    if (!isPickerPlace(node)) return node
    const children = (node.children ?? []).map(filter).filter((child) => child !== null)
    const matches = foldedForSearch(node.name).includes(needle) || sameLocation(node.location, kept)
    if (children.length === 0 && !matches) return null
    return { ...node, children: children.length ? children : undefined }
  }
  return nodes.map(filter).filter((node) => node !== null)
}

/** The IDs of the rows of `nodes`, to any depth, that have rows below them. */
export function expandableIDs(nodes: readonly PickerNode[]): string[] {
  return nodes.flatMap((node) =>
    isPickerPlace(node) && node.children ? [node.id, ...expandableIDs(node.children)] : []
  )
}

/** Every row of `nodes`, to any depth. */
export function pickerPlaces(nodes: readonly PickerNode[]): PickerPlace[] {
  return nodes.flatMap((node) =>
    isPickerPlace(node) ? [node, ...pickerPlaces(node.children ?? [])] : []
  )
}

/**
 * The rows to open so that `location` shows, itself too: its workspace and each folder above it,
 * as far as `folders`, the ones of its workspace, tell.
 */
export function expandedFor(
  location: MoveLocation | null,
  folders: readonly FolderRow[] = []
): string[] {
  if (!location) return []
  return [
    workspaceNodeID(location.key),
    ...folderChain(folders, location.folderId).map((folder) =>
      folderNodeID(location.key, folder.id)
    )
  ]
}

/** The ID of the row where a new folder is named. */
export const DRAFT_NODE_ID = 'draft'

/** `nodes` with the row for naming a new folder first inside `parent`, when `parent` is in them. */
export function withDraftRow(nodes: readonly PickerNode[], parent: MoveLocation): PickerNode[] {
  const target = locationNodeID(parent)
  const draft: PickerNode = { kind: 'draft', id: DRAFT_NODE_ID, parent }
  return nodes.map((node): PickerNode => {
    if (!isPickerPlace(node)) return node
    if (node.id === target) return { ...node, children: [draft, ...(node.children ?? [])] }
    return node.children ? { ...node, children: withDraftRow(node.children, parent) } : node
  })
}
