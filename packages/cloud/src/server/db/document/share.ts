import type { DocumentPermission } from '#cloud/contract'
import type { Generated } from 'kysely'

import type { TimestampColumn } from '../tables'

/** A link that gives whoever holds its secret a permission on a document. */
export interface DocumentShareTable {
  id: string
  documentId: string
  permission: DocumentPermission
  secretHash: string
  roomEpoch: Generated<number>
  createdBy: string
  createdAt: TimestampColumn
  updatedAt: TimestampColumn
  expiresAt: TimestampColumn | null
  revokedAt: TimestampColumn | null
  lastUsedAt: TimestampColumn | null
}
