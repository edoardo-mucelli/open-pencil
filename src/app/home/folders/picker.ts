import { isUnder } from '@open-pencil/cloud/contract'
import { searchFold } from '@open-pencil/std/strings'

import { folderKey, groupDocumentsByFolder, type DocumentFolder } from '.'

/** A place in the workspaces of a server: a workspace, or a folder of it; the top without one. */
export interface MoveLocation {
  /** The workspace's destination key. */
  key: string
  /** The folders from the top down; empty for the workspace's top level. */
  path: string[]
}

/** What a workspace's documents say about its folders, as the move dialog reads it. */
export type FolderListing =
  | { state: 'loading' }
  | { state: 'failed' }
  | {
      state: 'ready'
      /** The names of the workspace's documents, whose folders the workspace has. */
      names: readonly string[]
      /** Folders with no document yet that this browser remembers for the workspace. */
      empty: readonly (readonly string[])[]
    }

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
      /** No document is in it yet: made in the dialog or remembered by this browser. */
      empty: boolean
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

/** The ID of the row of a folder of a workspace. */
export const folderNodeID = (key: string, path: readonly string[]) =>
  path.length === 0 ? workspaceNodeID(key) : `folder:${key}:${folderKey(path)}`

/** The ID of the row of a place. */
export const locationNodeID = (location: MoveLocation) => folderNodeID(location.key, location.path)

export function sameLocation(a: MoveLocation | null, b: MoveLocation | null): boolean {
  return a !== null && b !== null && a.key === b.key && folderKey(a.path) === folderKey(b.path)
}

/**
 * Whether `location` is `blocked`, a folder being moved, or a folder inside it: no place the folder
 * can go. Another workspace has none, whatever its folders are called.
 */
export function isBlockedLocation(location: MoveLocation, blocked: MoveLocation | null): boolean {
  return blocked !== null && location.key === blocked.key && isUnder(location.path, blocked.path)
}

function folderNode(key: string, folder: DocumentFolder<string>): PickerNode {
  const children = folder.folders.map((child) => folderNode(key, child))
  return {
    kind: 'folder',
    id: folderNodeID(key, folder.segments),
    name: folder.name,
    location: { key, path: folder.segments },
    empty: folder.count === 0,
    children: children.length ? children : undefined
  }
}

/**
 * The picker's tree: a root per workspace and, below it, the folders its documents' names spell
 * to any depth, with the folders in `made` (by workspace key) and those this browser remembers
 * for it. A workspace not read yet has a loading row to open, and one that failed a row saying so.
 */
export function pickerTree(
  workspaces: readonly PickerWorkspace[],
  made: Readonly<Record<string, readonly (readonly string[])[]>>,
  locale: string
): PickerNode[] {
  return workspaces.map((workspace): PickerNode => {
    const { key, label, listing } = workspace
    const location: MoveLocation = { key, path: [] }
    const id = workspaceNodeID(key)
    if (listing.state !== 'ready') {
      const status: PickerNode =
        listing.state === 'failed'
          ? { kind: 'failed', id: `failed:${key}`, key }
          : { kind: 'loading', id: `loading:${key}`, key }
      return { kind: 'workspace', id, name: label, location, children: [status] }
    }
    const tree = groupDocumentsByFolder(listing.names, (name) => name, locale, [
      ...listing.empty,
      ...(made[key] ?? [])
    ])
    const children = tree.folders.map((folder) => folderNode(key, folder))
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

/** The rows to open so that `location` shows, itself too: its workspace and each folder above it. */
export function expandedFor(location: MoveLocation | null): string[] {
  if (!location) return []
  return [
    workspaceNodeID(location.key),
    ...location.path.map((_, index) =>
      folderNodeID(location.key, location.path.slice(0, index + 1))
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

/** Whether a folder named `name` is below `parent` in the tree already, to select instead of make. */
export function folderExists(
  tree: readonly PickerNode[],
  parent: MoveLocation,
  name: string
): boolean {
  const wanted = folderKey([...parent.path, name])
  return pickerPlaces(tree).some(
    (place) =>
      place.kind === 'folder' &&
      place.location.key === parent.key &&
      folderKey(place.location.path) === wanted
  )
}

/** The folders `made` holds for a workspace with `path` added, once. */
export function withMadeFolder(
  made: Readonly<Record<string, readonly (readonly string[])[]>>,
  location: MoveLocation
): Record<string, readonly (readonly string[])[]> {
  const current = made[location.key] ?? []
  const known = current.some((path) => folderKey(path) === folderKey(location.path))
  return {
    ...made,
    [location.key]: known || location.path.length === 0 ? [...current] : [...current, location.path]
  }
}
