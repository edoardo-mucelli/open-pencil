import { sql, type Kysely } from 'kysely'

import { addIndexes, dropTables, now, required } from './schema'

/**
 * Folders of a workspace's documents, stored as rows: each has a name and a parent folder, none at
 * the workspace's top, and a document names the folder it is in. A folder in Trash keeps its row
 * with `deleted_at`, so a document restored from Trash finds its way back. Two live folders side by
 * side never share a name, whatever its case.
 */
export async function up(database: Kysely<unknown>): Promise<void> {
  await database.schema
    .createTable('document_folder')
    .addColumn('id', 'uuid', (column) => column.primaryKey())
    .addColumn('workspace_id', 'uuid', (column) =>
      column.notNull().references('workspace.id').onDelete('cascade')
    )
    .addColumn('parent_id', 'uuid', (column) =>
      column.references('document_folder.id').onDelete('cascade')
    )
    .addColumn('name', 'text', required)
    // The account that made it; none for a folder made by a conversion or a tool.
    .addColumn('created_by', 'text')
    .addColumn('created_at', 'timestamptz', now)
    .addColumn('updated_at', 'timestamptz', now)
    .addColumn('deleted_at', 'timestamptz')
    .execute()
  // Kysely builds no unique index on expressions, so this one statement is written out: the top
  // level counts as one parent, and names compare without case.
  await sql`create unique index document_folder_workspace_id_parent_id_name_key
    on document_folder (workspace_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
    where deleted_at is null`.execute(database)
  await database.schema
    .alterTable('document')
    .addColumn('folder_id', 'uuid', (column) =>
      column.references('document_folder.id').onDelete('set null')
    )
    .execute()
  await addIndexes(database, [
    ['document_folder', ['parent_id']],
    ['document', ['folder_id']]
  ])
}

export async function down(database: Kysely<unknown>): Promise<void> {
  await database.schema.alterTable('document').dropColumn('folder_id').execute()
  await dropTables(database, ['document_folder'])
}
