import {
  CLOUD_DOCUMENT_NAME_MAX_LENGTH,
  isUnder,
  joinFolderName,
  splitFolderName,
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

/**
 * Folders are the prefixes of document names, so changing one changes the names of the documents
 * under it, all in one transaction. A document is under `path` when the folders its name spells
 * start with it, whole folder names at a time: `Pro` is not `Product`.
 */
export function createDocumentFolders(database: Kysely<CloudDatabase>) {
  return {
    /**
     * Renames the last folder of `path` to `name` in every document of the workspace under it,
     * in Trash too, except those deleted forever or being destroyed. For whoever may create
     * documents in the workspace. Answers how many documents changed name; a rename that would
     * leave a name too long changes none.
     */
    async rename(userId: string, workspaceId: string, input: RenameFolderInput): Promise<number> {
      const role = await workspaceRole(database, userId, workspaceId)
      if (!role) throw new DocumentNotFoundError()
      if (!workspaceRoleCan(role, { document: ['create'] })) throw new DocumentForbiddenError()
      return database.transaction().execute(async (transaction) => {
        const rows = await transaction
          .selectFrom('document')
          .select(['id', 'name'])
          .where('workspaceId', '=', workspaceId)
          .where('purgedAt', 'is', null)
          .where('cleanupClaimId', 'is', null)
          .forUpdate()
          .execute()
        const depth = input.path.length
        const renamed: { id: string; name: string }[] = []
        for (const row of rows) {
          const { path, leaf } = splitFolderName(row.name)
          if (!isUnder(path, input.path)) continue
          const name = joinFolderName(
            path.map((part, index) => (index === depth - 1 ? input.name : part)),
            leaf
          )
          if (name === row.name) continue
          if (name.length > CLOUD_DOCUMENT_NAME_MAX_LENGTH) throw new DocumentNameInvalidError()
          renamed.push({ id: row.id, name })
        }
        for (const { id, name } of renamed) {
          await transaction.updateTable('document').set({ name }).where('id', '=', id).execute()
        }
        return renamed.length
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
