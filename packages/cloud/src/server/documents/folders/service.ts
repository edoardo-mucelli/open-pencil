import type {
  CreateFolderInput,
  DocumentFolder,
  DocumentSummary,
  MoveFolderInput,
  RenameFolderInput
} from '#cloud/contract'
import { workspaceRoleCan } from '#cloud/server/auth/access-control'
import type { CloudDatabase } from '#cloud/server/db'
import {
  canDeleteDocument,
  canEditDocument,
  resolveDocumentAccess
} from '#cloud/server/documents/access'
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
  FolderMoveInvalidError,
  FolderNameTakenError,
  FolderNotMovableError,
  FolderNotTrashableError
} from '#cloud/server/documents/errors'
import type { DocumentMove } from '#cloud/server/documents/move'
import { workspaceRole, type DocumentDatabase } from '#cloud/server/documents/repository'
import { documentSummary, getDocumentSummaryRow } from '#cloud/server/documents/summary'
import { chunk, uniq } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

import {
  findFolder,
  folderOutput,
  isFolderNameViolation,
  isWithin,
  lockFolders,
  nameTaken,
  subtree,
  workspaceFolders,
  type FolderRow
} from './tree'

/** How many documents or folders one statement names, well under a statement's limit of parameters. */
const UPDATE_BATCH = 500

/** Runs `work`, answering a name a live folder beside it took meanwhile as taken. */
async function naming<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (isFolderNameViolation(error)) throw new FolderNameTakenError(undefined, { cause: error })
    throw error
  }
}

/**
 * The IDs of the documents the folders hold that are not in Trash or gone, sorted: those a
 * folder's move or Trash takes along, and, with `takenDown`, those an administrator took down,
 * which both leave behind. The folders go to the database in batches, however many there are.
 */
async function documentsInFolders(
  executor: DocumentDatabase,
  workspaceId: string,
  folderIds: string[],
  options: { takenDown: boolean }
): Promise<string[]> {
  const ids: string[] = []
  for (const batch of chunk(folderIds, UPDATE_BATCH)) {
    const rows = await executor
      .selectFrom('document')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('folderId', 'in', batch)
      .where('deletedAt', 'is', null)
      .where('purgedAt', 'is', null)
      .where('cleanupClaimId', 'is', null)
      .$if(!options.takenDown, (query) => query.where('disabledAt', 'is', null))
      .execute()
    for (const row of rows) ids.push(row.id)
  }
  return ids.toSorted()
}

/**
 * Holds the rows of sorted documents until the transaction ends, those still where `documentsInFolders`
 * found them, in ID order, as every change that holds many documents does, so none waits on a
 * document another holds while holding one that one needs.
 */
async function holdDocuments(
  transaction: Transaction<CloudDatabase>,
  workspaceId: string,
  documentIds: string[]
): Promise<{ id: string; disabledAt: Date | null }[]> {
  const held: { id: string; disabledAt: Date | null }[] = []
  for (const batch of chunk(documentIds, UPDATE_BATCH)) {
    const rows = await transaction
      .selectFrom('document')
      .select(['id', 'disabledAt'])
      .where('id', 'in', batch)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where('purgedAt', 'is', null)
      .where('cleanupClaimId', 'is', null)
      .orderBy('id')
      .forUpdate()
      .execute()
    for (const row of rows) held.push(row)
  }
  return held
}

/** Whether the person may change the folders of a workspace: whoever may create documents there. */
async function assertFolderManager(
  executor: DocumentDatabase,
  userId: string,
  workspaceId: string
): Promise<void> {
  const role = await workspaceRole(executor, userId, workspaceId)
  if (!role) throw new DocumentNotFoundError()
  if (!workspaceRoleCan(role, { document: ['create'] })) throw new DocumentForbiddenError()
}

/**
 * Folders of a workspace's documents. A folder and its parent are in one workspace, a document is
 * in a folder of its own workspace, a folder is never below itself, and a live document or folder
 * is never in one in Trash. Whoever may create documents in a workspace changes its folders, and
 * puts a folder in Trash with everything live inside it; who may change the documents inside is
 * decided for each document, as it is outside folders. Every change takes the workspace's
 * `lockFolders` before anything else.
 */
export function createDocumentFolders(database: Kysely<CloudDatabase>, mover: DocumentMove) {
  /** The live folder, for someone who may change the folders of its workspace. */
  async function managedFolder(userId: string, folderId: string): Promise<FolderRow> {
    const folder = await findFolder(database, folderId)
    if (folder?.deletedAt !== null) throw new DocumentNotFoundError()
    await assertFolderManager(database, userId, folder.workspaceId)
    return folder
  }

  /** The live folder of a transaction's folders, which another change may have taken meanwhile. */
  function liveIn(folders: readonly FolderRow[], folderId: string): FolderRow {
    const folder = folders.find((entry) => entry.id === folderId && entry.deletedAt === null)
    if (!folder) throw new DocumentNotFoundError()
    return folder
  }

  /** Reparents a folder inside its workspace. */
  async function reparent(folder: FolderRow, parentId: string | null): Promise<DocumentFolder> {
    return naming(() =>
      database.transaction().execute(async (transaction) => {
        await lockFolders(transaction, folder.workspaceId)
        const folders = await workspaceFolders(transaction, folder.workspaceId)
        const current = liveIn(folders, folder.id)
        if (parentId !== null) {
          liveIn(folders, parentId)
          if (isWithin(folders, parentId, current.id)) throw new FolderMoveInvalidError()
        }
        if (current.parentId === parentId) throw new FolderMoveInvalidError()
        if (nameTaken(folders, parentId, current.name, current.id)) throw new FolderNameTakenError()
        const row = await transaction
          .updateTable('documentFolder')
          .set({ parentId, updatedAt: new Date() })
          .where('id', '=', current.id)
          .returningAll()
          .executeTakeFirstOrThrow()
        return folderOutput(row)
      })
    )
  }

  /**
   * Moves a folder to another workspace with the folders below it and every live document in
   * them, through the documents' move, in one transaction. Documents in Trash, and those an
   * administrator took down, stay in the workspace they were in, at its top, which is where they
   * come back to. The move takes both workspaces' `lockFolders` first.
   */
  async function moveAcross(
    userId: string,
    folder: FolderRow,
    input: MoveFolderInput
  ): Promise<DocumentFolder> {
    const sourceWorkspaceId = folder.workspaceId
    const targetWorkspaceId = input.workspaceId
    await assertFolderManager(database, userId, targetWorkspaceId)
    /** Refuses a destination that is gone, or where a live folder has the folder's name. */
    async function assertPlace(executor: DocumentDatabase) {
      const folders = await workspaceFolders(executor, targetWorkspaceId)
      if (input.parentId !== null) liveIn(folders, input.parentId)
      if (nameTaken(folders, input.parentId, folder.name)) throw new FolderNameTakenError()
    }
    // Checked before files are copied, and again in the move's transaction.
    await assertPlace(database)
    let folderIds: string[] = []
    await naming(() =>
      mover.move({
        userId,
        sourceWorkspaceId,
        targetWorkspaceId,
        async documents(executor) {
          const folders = await workspaceFolders(executor, sourceWorkspaceId)
          liveIn(folders, folder.id)
          folderIds = subtree(folders, folder.id).map((entry) => entry.id)
          return documentsInFolders(executor, sourceWorkspaceId, folderIds, { takenDown: false })
        },
        async alongside(transaction) {
          await assertPlace(transaction)
          // The folder takes its workspace and parent in one statement, since the unique index on
          // names checks each row as it changes; the folders below it keep their parents.
          await transaction
            .updateTable('documentFolder')
            .set({
              workspaceId: targetWorkspaceId,
              parentId: input.parentId,
              updatedAt: new Date()
            })
            .where('id', '=', folder.id)
            .execute()
          for (const batch of chunk(folderIds, UPDATE_BATCH)) {
            // What stays behind, in Trash or taken down, comes back to the workspace's top.
            await transaction
              .updateTable('document')
              .set({ folderId: null })
              .where('workspaceId', '=', sourceWorkspaceId)
              .where('folderId', 'in', batch)
              .execute()
            await transaction
              .updateTable('documentFolder')
              .set({ workspaceId: targetWorkspaceId })
              .where('id', 'in', batch)
              .execute()
          }
        },
        refusal: (cause) => new FolderNotMovableError(cause.message, { cause })
      })
    )
    const moved = await findFolder(database, folder.id)
    if (!moved) throw new DocumentNotFoundError()
    return folderOutput(moved)
  }

  return {
    /** The live folders of a workspace, for its members. */
    async list(userId: string, workspaceId: string): Promise<DocumentFolder[]> {
      if (!(await workspaceRole(database, userId, workspaceId))) throw new DocumentNotFoundError()
      const rows = await database
        .selectFrom('documentFolder')
        .selectAll()
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .orderBy('name')
        .orderBy('id')
        .execute()
      return rows.map(folderOutput)
    },

    async create(
      userId: string,
      workspaceId: string,
      input: CreateFolderInput
    ): Promise<DocumentFolder> {
      await assertFolderManager(database, userId, workspaceId)
      return naming(() =>
        database.transaction().execute(async (transaction) => {
          await lockFolders(transaction, workspaceId)
          const folders = await workspaceFolders(transaction, workspaceId)
          if (input.parentId !== null) liveIn(folders, input.parentId)
          if (nameTaken(folders, input.parentId, input.name)) throw new FolderNameTakenError()
          const row = await transaction
            .insertInto('documentFolder')
            .values({
              id: crypto.randomUUID(),
              workspaceId,
              parentId: input.parentId,
              name: input.name,
              createdBy: userId
            })
            .returningAll()
            .executeTakeFirstOrThrow()
          return folderOutput(row)
        })
      )
    },

    async rename(userId: string, folderId: string, input: RenameFolderInput) {
      const folder = await managedFolder(userId, folderId)
      return naming(() =>
        database.transaction().execute(async (transaction) => {
          await lockFolders(transaction, folder.workspaceId)
          const folders = await workspaceFolders(transaction, folder.workspaceId)
          const current = liveIn(folders, folderId)
          if (current.name === input.name) return folderOutput(current)
          if (nameTaken(folders, current.parentId, input.name, current.id)) {
            throw new FolderNameTakenError()
          }
          const row = await transaction
            .updateTable('documentFolder')
            .set({ name: input.name, updatedAt: new Date() })
            .where('id', '=', folderId)
            .returningAll()
            .executeTakeFirstOrThrow()
          return folderOutput(row)
        })
      )
    },

    /**
     * Moves a folder into another folder or to the top of a workspace, its own or another. Inside
     * its workspace it may not go into itself, below itself, or where it is already.
     */
    async move(userId: string, folderId: string, input: MoveFolderInput): Promise<DocumentFolder> {
      const folder = await managedFolder(userId, folderId)
      return input.workspaceId === folder.workspaceId
        ? reparent(folder, input.parentId)
        : moveAcross(userId, folder, input)
    },

    /**
     * Puts the folder in Trash with the folders below it, and every live document in them, as
     * deleting each would. It is folder management, so it takes whoever may change the workspace's
     * folders, whoever's documents are inside; each document must also be one they may edit and
     * delete, and when any is not, nothing goes. Answers how many documents went.
     */
    async trash(userId: string, folderId: string, now = new Date()): Promise<number> {
      const folder = await managedFolder(userId, folderId)
      return database.transaction().execute(async (transaction) => {
        await lockFolders(transaction, folder.workspaceId)
        const folders = await workspaceFolders(transaction, folder.workspaceId)
        liveIn(folders, folderId)
        const inside = subtree(folders, folderId)
        const folderIds = inside.map((entry) => entry.id)
        const rows = await holdDocuments(
          transaction,
          folder.workspaceId,
          await documentsInFolders(transaction, folder.workspaceId, folderIds, { takenDown: true })
        )
        const trashed: string[] = []
        const takenDown: string[] = []
        for (const row of rows) {
          // A document an administrator took down is out of everyone's reach; it goes to the top,
          // where it shows again if it is brought back, since its folder is in Trash.
          if (row.disabledAt !== null) {
            takenDown.push(row.id)
            continue
          }
          const access = await resolveDocumentAccess(transaction, userId, row.id)
          if (
            !access ||
            !canEditDocument(access) ||
            !(await canDeleteDocument(transaction, userId, row.id))
          ) {
            throw new FolderNotTrashableError()
          }
          trashed.push(row.id)
        }
        for (const batch of chunk(trashed, UPDATE_BATCH)) {
          await transaction
            .updateTable('document')
            .set({ deletedAt: now, deletedBy: userId })
            .where('id', 'in', batch)
            .execute()
        }
        for (const batch of chunk(takenDown, UPDATE_BATCH)) {
          await transaction
            .updateTable('document')
            .set({ folderId: null })
            .where('id', 'in', batch)
            .execute()
        }
        const live = inside.filter((entry) => entry.deletedAt === null).map((entry) => entry.id)
        for (const batch of chunk(live, UPDATE_BATCH)) {
          await transaction
            .updateTable('documentFolder')
            .set({ deletedAt: now, updatedAt: now })
            .where('id', 'in', batch)
            .execute()
        }
        return trashed.length
      })
    },

    /**
     * Puts live documents of a workspace in one of its folders, or at its top, all of them or
     * none: whoever may edit a document may, as renaming it. Their contents and last change stay.
     */
    async place(
      userId: string,
      workspaceId: string,
      documentIds: string[],
      folderId: string | null
    ): Promise<DocumentSummary[]> {
      const ids = uniq(documentIds).toSorted()
      return database.transaction().execute(async (transaction) => {
        await lockFolders(transaction, workspaceId)
        const rows = await transaction
          .selectFrom('document')
          .select(['id', 'workspaceId'])
          .where('id', 'in', ids)
          .where('deletedAt', 'is', null)
          .where('disabledAt', 'is', null)
          .orderBy('id')
          .forUpdate()
          .execute()
        for (const documentId of ids) {
          const row = rows.find((entry) => entry.id === documentId)
          if (row?.workspaceId !== workspaceId) throw new DocumentNotFoundError()
          const access = await resolveDocumentAccess(transaction, userId, documentId)
          if (!access) throw new DocumentNotFoundError()
          if (!canEditDocument(access)) throw new DocumentForbiddenError()
        }
        if (folderId !== null) {
          const folder = await transaction
            .selectFrom('documentFolder')
            .select('id')
            .where('id', '=', folderId)
            .where('workspaceId', '=', workspaceId)
            .where('deletedAt', 'is', null)
            .forShare()
            .executeTakeFirst()
          if (!folder) throw new DocumentNotFoundError()
        }
        await transaction.updateTable('document').set({ folderId }).where('id', 'in', ids).execute()
        const summaries: DocumentSummary[] = []
        for (const documentId of ids) {
          const row = await getDocumentSummaryRow(transaction, documentId)
          if (!row) throw new DocumentNotFoundError()
          summaries.push(documentSummary(row))
        }
        return summaries
      })
    }
  }
}

export type DocumentFolders = ReturnType<typeof createDocumentFolders>
