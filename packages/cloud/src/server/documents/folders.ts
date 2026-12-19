import {
  CLOUD_DOCUMENT_NAME_MAX_LENGTH,
  isUnder,
  joinFolderName,
  splitFolderName,
  type MoveFolderInput,
  type RenameFolderInput,
  type TrashFolderInput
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
  DocumentNameInvalidError,
  DocumentNotFoundError,
  FolderNotTrashableError
} from '#cloud/server/documents/errors'
import { workspaceRole } from '#cloud/server/documents/repository'
import { chunk } from 'es-toolkit'
import type { Kysely } from 'kysely'

/** How many documents one statement changes, well under a statement's limit of parameters. */
const UPDATE_BATCH = 500

/** Whether two folder paths name the same folder. */
function sameFolder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && isUnder(a, b)
}

/**
 * Folders are the prefixes of document names, so changing one changes the names of the documents
 * under it, all in one transaction. A document is under `path` when the folders its name spells
 * start with it, whole folder names at a time: `Pro` is not `Product`.
 */
export function createDocumentFolders(database: Kysely<CloudDatabase>) {
  /**
   * Gives every document of the workspace whose folders `rewrite` answers for the name it spells,
   * in Trash too, except those deleted forever or being destroyed, all in one transaction. For
   * whoever may create documents in the workspace. Answers how many documents changed name; a
   * change that would leave a name too long changes none. `plan` runs once the person is known to
   * be allowed, and answers the rewrite or refuses the change.
   */
  async function rewriteNames(
    userId: string,
    workspaceId: string,
    plan: () => (path: string[]) => string[] | null
  ): Promise<number> {
    const role = await workspaceRole(database, userId, workspaceId)
    if (!role) throw new DocumentNotFoundError()
    if (!workspaceRoleCan(role, { document: ['create'] })) throw new DocumentForbiddenError()
    const rewrite = plan()
    return database.transaction().execute(async (transaction) => {
      const rows = await transaction
        .selectFrom('document')
        .select(['id', 'name'])
        .where('workspaceId', '=', workspaceId)
        .where('purgedAt', 'is', null)
        .where('cleanupClaimId', 'is', null)
        .forUpdate()
        .execute()
      const renamed: { id: string; name: string }[] = []
      for (const row of rows) {
        const { path, leaf } = splitFolderName(row.name)
        const rewritten = rewrite(path)
        if (!rewritten) continue
        const name = joinFolderName(rewritten, leaf)
        if (name === row.name) continue
        if (name.length > CLOUD_DOCUMENT_NAME_MAX_LENGTH) throw new DocumentNameInvalidError()
        renamed.push({ id: row.id, name })
      }
      for (const { id, name } of renamed) {
        await transaction.updateTable('document').set({ name }).where('id', '=', id).execute()
      }
      return renamed.length
    })
  }

  return {
    /**
     * Renames the last folder of `path` to `name` in every document of the workspace under it,
     * through `rewriteNames`.
     */
    async rename(userId: string, workspaceId: string, input: RenameFolderInput): Promise<number> {
      const depth = input.path.length
      return rewriteNames(
        userId,
        workspaceId,
        () => (path) =>
          isUnder(path, input.path)
            ? path.map((part, index) => (index === depth - 1 ? input.name : part))
            : null
      )
    },

    /**
     * Moves the folder at `path` into the folder `to`, through `rewriteNames`: the folders of each
     * document under it swap the prefix `path` for `to` and the folder's own name. A folder can't
     * go into itself or its descendants, and moving it to the parent it has is refused as no move.
     */
    async move(userId: string, workspaceId: string, input: MoveFolderInput): Promise<number> {
      return rewriteNames(userId, workspaceId, () => {
        if (isUnder(input.to, input.path) || sameFolder(input.to, input.path.slice(0, -1))) {
          throw new DocumentNameInvalidError()
        }
        const target = [...input.to, input.path.at(-1) ?? '']
        return (path) =>
          isUnder(path, input.path) ? [...target, ...path.slice(input.path.length)] : null
      })
    },

    /**
     * Puts every live document of the workspace under `path` in Trash, as deleting each would:
     * the person must be able to edit and delete it. When any document is not theirs to delete,
     * none goes. Answers how many documents went.
     */
    async trash(
      userId: string,
      workspaceId: string,
      input: TrashFolderInput,
      now = new Date()
    ): Promise<number> {
      if (!(await workspaceRole(database, userId, workspaceId))) throw new DocumentNotFoundError()
      return database.transaction().execute(async (transaction) => {
        const rows = await transaction
          .selectFrom('document')
          .select(['id', 'name'])
          .where('workspaceId', '=', workspaceId)
          .where('deletedAt', 'is', null)
          .where('disabledAt', 'is', null)
          .where('purgedAt', 'is', null)
          .where('cleanupClaimId', 'is', null)
          .forUpdate()
          .execute()
        const ids: string[] = []
        for (const row of rows) {
          if (!isUnder(splitFolderName(row.name).path, input.path)) continue
          const access = await resolveDocumentAccess(transaction, userId, row.id)
          if (
            !access ||
            !canEditDocument(access) ||
            !(await canDeleteDocument(transaction, userId, row.id))
          ) {
            throw new FolderNotTrashableError()
          }
          ids.push(row.id)
        }
        for (const batch of chunk(ids, UPDATE_BATCH)) {
          await transaction
            .updateTable('document')
            .set({ deletedAt: now, deletedBy: userId })
            .where('id', 'in', batch)
            .execute()
        }
        return ids.length
      })
    }
  }
}

export type DocumentFolders = ReturnType<typeof createDocumentFolders>
