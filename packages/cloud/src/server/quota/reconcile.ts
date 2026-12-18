import type { CloudDatabase } from '#cloud/server/db'
import { sumBy } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

export type StorageReconciliation = {
  workspaceId: string
  recordedBytes: number
  calculatedBytes: number
  corrected: boolean
}

/**
 * The bytes the files a workspace holds add up to, each file once: its documents' revisions and
 * published libraries, except those of documents deleted forever, and its images. A file two
 * documents of the workspace share counts once there, and in each workspace a duplicate in
 * another one shares it with. This is what the workspace's recorded usage should equal.
 */
export async function workspaceStoredBytes(
  executor: Kysely<CloudDatabase> | Transaction<CloudDatabase>,
  workspaceId: string
): Promise<number> {
  const objects = await executor
    .selectFrom('storageObject')
    .innerJoin('documentRevision', 'documentRevision.storageObjectId', 'storageObject.id')
    .innerJoin('document', 'document.id', 'documentRevision.documentId')
    .select(['storageObject.id', 'storageObject.byteSize'])
    .distinct()
    .where('document.workspaceId', '=', workspaceId)
    // A document deleted forever came off the usage then, though its files wait out a grace.
    .where('document.purgedAt', 'is', null)
    .union((union) =>
      union
        .selectFrom('storageObject')
        .innerJoin('documentVersion', 'documentVersion.libraryObjectId', 'storageObject.id')
        .innerJoin('document', 'document.id', 'documentVersion.documentId')
        .select(['storageObject.id', 'storageObject.byteSize'])
        .where('document.workspaceId', '=', workspaceId)
        .where('document.purgedAt', 'is', null)
    )
    // Images are the workspace's once, whichever revisions use them.
    .union((union) =>
      union
        .selectFrom('storageObject')
        .innerJoin('workspaceImage', 'workspaceImage.storageObjectId', 'storageObject.id')
        .select(['storageObject.id', 'storageObject.byteSize'])
        .where('workspaceImage.workspaceId', '=', workspaceId)
    )
    .execute()
  return sumBy(objects, (object) => Number(object.byteSize))
}

export function createStorageReconciliationService(database: Kysely<CloudDatabase>) {
  return {
    async reconcile(options: { dryRun: boolean }): Promise<StorageReconciliation[]> {
      const workspaces = await database.selectFrom('workspace').select('id').execute()
      const results: StorageReconciliation[] = []
      for (const workspace of workspaces) {
        const [recorded, calculatedBytes] = await Promise.all([
          database
            .selectFrom('workspaceStorageUsage')
            .select('committedBytes')
            .where('workspaceId', '=', workspace.id)
            .executeTakeFirst(),
          workspaceStoredBytes(database, workspace.id)
        ])
        const recordedBytes = Number(recorded?.committedBytes ?? 0)
        const corrected = recordedBytes !== calculatedBytes
        if (corrected && !options.dryRun) {
          await database
            .insertInto('workspaceStorageUsage')
            .values({ workspaceId: workspace.id, committedBytes: calculatedBytes })
            .onConflict((conflict) =>
              conflict.column('workspaceId').doUpdateSet({
                committedBytes: calculatedBytes,
                updatedAt: new Date()
              })
            )
            .execute()
        }
        results.push({ workspaceId: workspace.id, recordedBytes, calculatedBytes, corrected })
      }
      return results
    }
  }
}
