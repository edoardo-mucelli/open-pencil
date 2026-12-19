import type { Kysely } from 'kysely'

import { addIndexes } from './schema'

/**
 * A lookup of a workspace's folders, those in Trash too, which every folder change and every
 * restore from Trash reads whole. The unique index on names starts with the workspace but only
 * holds live folders, so it cannot answer for those in Trash.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await addIndexes(database, [['document_folder', ['workspace_id']]])
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.dropIndex('document_folder_workspace_id_idx').execute()
}
