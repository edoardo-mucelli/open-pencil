import type { CloudDatabase } from '#cloud/server/db'
import { chunk, uniq } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

type Executor = Kysely<CloudDatabase> | Transaction<CloudDatabase>

/** How many checksums one query names, well under a statement's limit of parameters. */
export const CHECKSUM_BATCH = 1000

/** How many documents one statement names, well under a statement's limit of parameters. */
export const DOCUMENT_BATCH = 500

/** How many rows one insert carries, well under a statement's limit of parameters. */
export const INSERT_BATCH = 500

/** The revisions of a batch of documents, which a statement names no more than `DOCUMENT_BATCH` of. */
export function revisionsOf(transaction: Transaction<CloudDatabase>, documentIds: string[]) {
  return transaction
    .selectFrom('documentRevision')
    .select('documentRevision.id')
    .where('documentRevision.documentId', 'in', documentIds)
}

/**
 * Moves images only the moving documents use to the target workspace, rows and files as they are:
 * a revision's row names its workspace's image, which cannot be in two workspaces at once, so the
 * revisions' rows leave while the image does and come back under the target.
 */
export async function rehomeImages(
  transaction: Transaction<CloudDatabase>,
  input: {
    sourceWorkspaceId: string
    targetWorkspaceId: string
    documentIds: string[]
    rehomed: { checksum: string; storageObjectId: string }[]
  }
): Promise<void> {
  const { sourceWorkspaceId, targetWorkspaceId, rehomed } = input
  if (rehomed.length === 0) return
  const documentBatches = chunk(input.documentIds, DOCUMENT_BATCH)
  const checksums = rehomed.map((image) => image.checksum)
  const names = []
  for (const documents of documentBatches) {
    const read = await readByChecksum(checksums, (batch) =>
      transaction
        .selectFrom('revisionImage')
        .select(['revisionId', 'name', 'checksum'])
        .where('revisionId', 'in', revisionsOf(transaction, documents))
        .where('workspaceId', '=', sourceWorkspaceId)
        .where('checksum', 'in', batch)
        .execute()
    )
    for (const row of read) names.push(row)
  }
  for (const batch of chunk(checksums, CHECKSUM_BATCH)) {
    for (const documents of documentBatches) {
      await transaction
        .deleteFrom('revisionImage')
        .where('revisionId', 'in', revisionsOf(transaction, documents))
        .where('workspaceId', '=', sourceWorkspaceId)
        .where('checksum', 'in', batch)
        .execute()
    }
    await transaction
      .deleteFrom('workspaceImage')
      .where('workspaceId', '=', sourceWorkspaceId)
      .where('checksum', 'in', batch)
      .execute()
  }
  for (const batch of chunk(rehomed, INSERT_BATCH)) {
    await transaction
      .insertInto('workspaceImage')
      .values(batch.map((image) => ({ ...image, workspaceId: targetWorkspaceId })))
      .execute()
  }
  for (const batch of chunk(names, INSERT_BATCH)) {
    await transaction
      .insertInto('revisionImage')
      .values(batch.map((row) => ({ ...row, workspaceId: targetWorkspaceId })))
      .execute()
  }
}

/** Runs `read` over `checksums` in batches and gathers what it answers. */
export async function readByChecksum<T>(
  checksums: string[],
  read: (batch: string[]) => Promise<T[]>
): Promise<T[]> {
  const rows: T[] = []
  for (const batch of chunk(checksums, CHECKSUM_BATCH)) {
    for (const row of await read(batch)) rows.push(row)
  }
  return rows
}

/** The checksums of every image the documents' revisions use, and of their covers. */
export async function documentImageChecksums(
  executor: Executor,
  documentIds: string[]
): Promise<string[]> {
  const checksums: string[] = []
  for (const batch of chunk(documentIds, DOCUMENT_BATCH)) {
    const images = await executor
      .selectFrom('revisionImage')
      .innerJoin('documentRevision', 'documentRevision.id', 'revisionImage.revisionId')
      .select('revisionImage.checksum')
      .distinct()
      .where('documentRevision.documentId', 'in', batch)
      .execute()
    const covers = await executor
      .selectFrom('documentRevision')
      .select('coverChecksum')
      .distinct()
      .where('documentId', 'in', batch)
      .where('coverChecksum', 'is not', null)
      .execute()
    for (const row of images) checksums.push(row.checksum)
    for (const row of covers) if (row.coverChecksum !== null) checksums.push(row.coverChecksum)
  }
  return uniq(checksums)
}

/**
 * Which of `checksums` a document of the workspace other than the moving ones uses, as an image or
 * as a cover. Only documents that use images reach it, so `documentIds` is never empty here. The
 * moving documents are one list of parameters here, since an exclusion cannot be split into
 * batches, so a move of more than PostgreSQL's 65,535 parameters in a statement fails.
 */
export async function checksumsUsedElsewhere(
  executor: Executor,
  input: { workspaceId: string; documentIds: string[]; checksums: string[] }
): Promise<Set<string>> {
  const used = new Set<string>()
  const images = await readByChecksum(input.checksums, (batch) =>
    executor
      .selectFrom('revisionImage')
      .innerJoin('documentRevision', 'documentRevision.id', 'revisionImage.revisionId')
      .select('revisionImage.checksum')
      .distinct()
      .where('revisionImage.workspaceId', '=', input.workspaceId)
      .where('revisionImage.checksum', 'in', batch)
      .where('documentRevision.documentId', 'not in', input.documentIds)
      .execute()
  )
  for (const row of images) used.add(row.checksum)
  const covers = await readByChecksum(input.checksums, (batch) =>
    executor
      .selectFrom('documentRevision')
      .innerJoin('document', 'document.id', 'documentRevision.documentId')
      .select('documentRevision.coverChecksum')
      .distinct()
      .where('document.workspaceId', '=', input.workspaceId)
      .where('document.id', 'not in', input.documentIds)
      .where('documentRevision.coverChecksum', 'in', batch)
      .execute()
  )
  for (const row of covers) if (row.coverChecksum !== null) used.add(row.coverChecksum)
  return used
}
