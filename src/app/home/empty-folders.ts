import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import * as v from 'valibot'
import { computed } from 'vue'

import { isUnder, splitFolderName } from '@open-pencil/cloud/contract'

import { folderKey } from './folders'
import { movedFolderPath, renamedFolderPath } from './folders/names'

const emptyFoldersSchema = v.array(v.array(v.string()))

const emptyFoldersKey = (workspaceId: string) => `open-pencil:home-empty-folders:${workspaceId}`

/**
 * `folders` without the ones a document of `names` is in, or under, now: a folder that was empty
 * is a folder of its documents from then on. Order is kept.
 */
export function stillEmptyFolders(
  folders: readonly (readonly string[])[],
  names: readonly string[]
): string[][] {
  const placed = names.map((name) => splitFolderName(name).path)
  return folders
    .filter((folder) => !placed.some((path) => isUnder(path, folder)))
    .map((folder) => [...folder])
}

/** `folders` with `path` added, unless it is there already. */
export function withEmptyFolder(
  folders: readonly (readonly string[])[],
  path: readonly string[]
): string[][] {
  const known = folders.some((folder) => folderKey(folder) === folderKey(path))
  return [...folders, ...(known || path.length === 0 ? [] : [path])].map((folder) => [...folder])
}

/** `folders` once `folder` is renamed to `name`, those under it following; none twice. */
export function withRenamedEmptyFolder(
  folders: readonly (readonly string[])[],
  folder: readonly string[],
  name: string
): string[][] {
  const renamed = folders.map((path) => renamedFolderPath(path, folder, name) ?? [...path])
  return renamed.filter(
    (path, index) => renamed.findIndex((other) => folderKey(other) === folderKey(path)) === index
  )
}

/** `folders` once `folder` is moved into `to`, those under it following; none twice. */
export function withMovedEmptyFolder(
  folders: readonly (readonly string[])[],
  folder: readonly string[],
  to: readonly string[]
): string[][] {
  const moved = folders.map((path) => movedFolderPath(path, folder, to) ?? [...path])
  return moved.filter(
    (path, index) => moved.findIndex((other) => folderKey(other) === folderKey(path)) === index
  )
}

/** `folders` without `folder` and the ones under it. */
export function withoutEmptyFolder(
  folders: readonly (readonly string[])[],
  folder: readonly string[]
): string[][] {
  return folders.filter((path) => !isUnder(path, folder)).map((path) => [...path])
}

/** The folders a stored value holds, none when it is not a list of folders. */
export function parseEmptyFolders(stored: unknown): string[][] {
  const parsed = v.safeParse(emptyFoldersSchema, stored)
  return parsed.success ? parsed.output : []
}

function storedEmptyFolders(workspaceId: () => string, options: { listen: boolean }) {
  return useLocalStorage<unknown>(() => emptyFoldersKey(workspaceId()), null, {
    serializer: StorageSerializers.object,
    writeDefaults: false,
    listenToStorageChanges: options.listen
  })
}

/**
 * The empty folders kept for a workspace on this device, read once and without a reactive link:
 * what the move dialog offers beside the folders documents make. Nothing when the device cannot
 * store or the stored value is not a list of folders.
 */
export function readEmptyFolders(workspaceId: string): string[][] {
  return parseEmptyFolders(storedEmptyFolders(() => workspaceId, { listen: false }).value)
}

/**
 * Folders with no document in them yet, which a workspace's file list shows so a person can make
 * a folder before filling it. They are local to this browser: the server stores no folders, only
 * the folder part of document names, so an empty folder is remembered here, per workspace, and
 * forgotten once a document is in it. A device that cannot store keeps them for the session only.
 */
export function useEmptyFolders(workspaceId: () => string) {
  const stored = storedEmptyFolders(workspaceId, { listen: true })
  const folders = computed(() => parseEmptyFolders(stored.value))

  function add(path: readonly string[]): void {
    stored.value = withEmptyFolder(folders.value, path)
  }

  /** Forgets the folders a document of `names` is in now. */
  function prune(names: readonly string[]): void {
    const kept = stillEmptyFolders(folders.value, names)
    if (kept.length !== folders.value.length) stored.value = kept
  }

  /** Follows a folder that was renamed, whether or not it held documents. */
  function rename(folder: readonly string[], name: string): void {
    const renamed = withRenamedEmptyFolder(folders.value, folder, name)
    if (!isEqual(renamed, folders.value)) stored.value = renamed
  }

  /** Follows a folder that was moved into `to`, whether or not it held documents. */
  function move(folder: readonly string[], to: readonly string[]): void {
    const moved = withMovedEmptyFolder(folders.value, folder, to)
    if (!isEqual(moved, folders.value)) stored.value = moved
  }

  /** Forgets a folder, and the ones under it, that went to Trash. */
  function drop(folder: readonly string[]): void {
    const kept = withoutEmptyFolder(folders.value, folder)
    if (kept.length !== folders.value.length) stored.value = kept
  }

  return { folders, add, prune, rename, move, drop }
}
