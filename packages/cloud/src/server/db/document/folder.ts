import type { TimestampColumn } from '../tables'

/**
 * A folder of a workspace's documents, inside its parent or at the top; see migration 026. One in
 * Trash keeps its row with `deletedAt`, so a document restored from Trash finds its way back.
 */
export interface DocumentFolderTable {
  id: string
  workspaceId: string
  parentId: string | null
  name: string
  createdBy: string | null
  createdAt: TimestampColumn
  updatedAt: TimestampColumn
  deletedAt: TimestampColumn | null
}
