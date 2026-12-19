import type { DocumentFolder } from '#cloud/contract'
import type { CloudDatabase } from '#cloud/server/db'
import type { Kysely, Transaction } from 'kysely'

import { isRecord } from '@open-pencil/std/records'

type Executor = Kysely<CloudDatabase> | Transaction<CloudDatabase>

/** A folder's row as the tree reads it, one in Trash too. */
export type FolderRow = {
  id: string
  workspaceId: string
  parentId: string | null
  name: string
  createdAt: Date | string
  updatedAt: Date | string
  deletedAt: Date | string | null
}

const FOLDER_COLUMNS = [
  'id',
  'workspaceId',
  'parentId',
  'name',
  'createdAt',
  'updatedAt',
  'deletedAt'
] as const

function toISOString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value
}

/** A folder as the API answers it. */
export function folderOutput(row: FolderRow): DocumentFolder {
  return {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    createdAt: toISOString(row.createdAt),
    updatedAt: toISOString(row.updatedAt)
  }
}

/**
 * Every folder of the workspace, those in Trash too. In a transaction their rows hold until it
 * ends, so changes to one workspace's folders take turns and see each other's.
 */
export async function workspaceFolders(
  executor: Executor,
  workspaceId: string
): Promise<FolderRow[]> {
  const query = executor
    .selectFrom('documentFolder')
    .select(FOLDER_COLUMNS)
    .where('workspaceId', '=', workspaceId)
    .orderBy('id')
  return executor.isTransaction ? query.forUpdate().execute() : query.execute()
}

/** One folder, in Trash too. */
export async function findFolder(
  executor: Executor,
  folderId: string
): Promise<FolderRow | undefined> {
  return executor
    .selectFrom('documentFolder')
    .select(FOLDER_COLUMNS)
    .where('id', '=', folderId)
    .executeTakeFirst()
}

/** The folder and every folder below it, those in Trash too, the folder first. */
export function subtree(folders: readonly FolderRow[], rootId: string): FolderRow[] {
  const root = folders.find((folder) => folder.id === rootId)
  if (!root) return []
  const found = [root]
  const seen = new Set([rootId])
  // `found` grows as it is read, so the folders found below a folder are read in their turn.
  for (const parent of found) {
    for (const folder of folders) {
      if (folder.parentId !== parent.id || seen.has(folder.id)) continue
      seen.add(folder.id)
      found.push(folder)
    }
  }
  return found
}

/** Whether the folder `folderId` is `ancestorId` or lies below it. */
export function isWithin(
  folders: readonly FolderRow[],
  folderId: string,
  ancestorId: string
): boolean {
  const seen = new Set<string>()
  let current: string | null = folderId
  while (current !== null && !seen.has(current)) {
    if (current === ancestorId) return true
    seen.add(current)
    const id: string = current
    current = folders.find((folder) => folder.id === id)?.parentId ?? null
  }
  return false
}

/** Whether a live folder in `parentId`, other than `exceptId`, has `name`, whatever its case. */
export function nameTaken(
  folders: readonly FolderRow[],
  parentId: string | null,
  name: string,
  exceptId?: string
): boolean {
  const wanted = name.toLowerCase()
  return folders.some(
    (folder) =>
      folder.deletedAt === null &&
      folder.parentId === parentId &&
      folder.id !== exceptId &&
      folder.name.toLowerCase() === wanted
  )
}

/** The live folder in `parentId` that has `name`, whatever its case. */
function liveFolderNamed(
  folders: readonly FolderRow[],
  parentId: string | null,
  name: string
): FolderRow | undefined {
  const wanted = name.toLowerCase()
  return folders.find(
    (folder) =>
      folder.deletedAt === null &&
      folder.parentId === parentId &&
      folder.name.toLowerCase() === wanted
  )
}

/** Whether the database refused a row because a unique index already holds its key. */
export function isUniqueViolation(error: unknown): boolean {
  return isRecord(error) && error.code === '23505'
}

/**
 * Brings back the folder a document restored from Trash was in, with the folders above it: each
 * one in Trash comes back where it was, or, when a live folder of the same name sits there now,
 * that one takes its place. Answers the folder the document goes in, none when the folder is not
 * the workspace's any more.
 */
export async function reviveFolder(
  transaction: Transaction<CloudDatabase>,
  workspaceId: string,
  folderId: string,
  now: Date
): Promise<string | null> {
  const folders = await workspaceFolders(transaction, workspaceId)
  const chain: FolderRow[] = []
  const seen = new Set<string>()
  let current = folders.find((folder) => folder.id === folderId)
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    chain.unshift(current)
    const parentId = current.parentId
    current = parentId === null ? undefined : folders.find((folder) => folder.id === parentId)
  }
  if (chain.length === 0) return null
  let parentId: string | null = null
  for (const folder of chain) {
    // A live folder's parents are live, so the chain is live from here down to it.
    if (folder.deletedAt === null) {
      parentId = folder.id
      continue
    }
    const standIn = liveFolderNamed(folders, parentId, folder.name)
    if (standIn) {
      parentId = standIn.id
      continue
    }
    await transaction
      .updateTable('documentFolder')
      .set({ deletedAt: null, parentId, updatedAt: now })
      .where('id', '=', folder.id)
      .execute()
    folder.deletedAt = null
    folder.parentId = parentId
    parentId = folder.id
  }
  return parentId
}
