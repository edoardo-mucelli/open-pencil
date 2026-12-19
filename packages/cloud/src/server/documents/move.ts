import type { DocumentSummary } from '#cloud/contract'
import { workspaceRoleCan } from '#cloud/server/auth/access-control'
import type { CloudDatabase } from '#cloud/server/db'
import {
  canEditDocument,
  canMoveDocument,
  resolveDocumentAccess,
  type AccessDatabase
} from '#cloud/server/documents/access'
import {
  DocumentForbiddenError,
  DocumentNotFoundError,
  DocumentNotMovableError
} from '#cloud/server/documents/errors'
import { IMAGE_CONTENT_TYPE } from '#cloud/server/documents/images'
import { workspaceRole } from '#cloud/server/documents/repository'
import { documentSummary, getDocumentSummaryRow } from '#cloud/server/documents/summary'
import type { ObjectStore } from '#cloud/server/objects'
import type { CloudPolicy } from '#cloud/server/policy/policy'
import { storageLimitReached, storageMaximumBytes } from '#cloud/server/policy/storage'
import {
  StorageQuotaExceededError,
  workspaceStoredBytes,
  type StorageQuotaService
} from '#cloud/server/quota'
import { chunk, uniq } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

type Executor = Kysely<CloudDatabase> | Transaction<CloudDatabase>

/** How many rows one insert carries, well under a statement's limit of parameters. */
const INSERT_BATCH = 500

/** How many times a move starts over when the document's images change under its plan. */
const MOVE_ATTEMPTS = 3

/** How many checksums one query names, well under a statement's limit of parameters. */
const CHECKSUM_BATCH = 1000

/** What happens to an image the document uses when it moves, found before the move starts. */
type ImagePlan =
  /** The target workspace holds this image already. */
  | { kind: 'reuse' }
  /** Only this document uses it in the source workspace, so its row and file move as they are. */
  | { kind: 'rehome' }
  /** Others use it there, so the target got its own file, which `storageObjectId` names. */
  | { kind: 'copy'; storageObjectId: string }

type MovePlan = {
  sourceWorkspaceId: string
  /** The most the target workspace's owner may hold, or null for no limit. */
  maximumBytes: number | null
  images: Map<string, ImagePlan>
}

/** The plan no longer fits the document, which a save or a release changed meanwhile. */
class StalePlanError extends Error {
  override readonly name = 'StalePlanError'
}

/** Runs `read` over `checksums` in batches and gathers what it answers. */
async function readByChecksum<T>(
  checksums: string[],
  read: (batch: string[]) => Promise<T[]>
): Promise<T[]> {
  const rows: T[] = []
  for (const batch of chunk(checksums, CHECKSUM_BATCH)) {
    for (const row of await read(batch)) rows.push(row)
  }
  return rows
}

/** The checksums of every image the document's revisions use, and of their covers. */
async function documentImageChecksums(executor: Executor, documentId: string): Promise<string[]> {
  const images = await executor
    .selectFrom('revisionImage')
    .innerJoin('documentRevision', 'documentRevision.id', 'revisionImage.revisionId')
    .select('revisionImage.checksum')
    .distinct()
    .where('documentRevision.documentId', '=', documentId)
    .execute()
  const covers = await executor
    .selectFrom('documentRevision')
    .select('coverChecksum')
    .distinct()
    .where('documentId', '=', documentId)
    .where('coverChecksum', 'is not', null)
    .execute()
  return uniq([
    ...images.map((row) => row.checksum),
    ...covers.flatMap((row) => (row.coverChecksum === null ? [] : [row.coverChecksum]))
  ])
}

/** Which of `checksums` another document of the workspace uses, as an image or as a cover. */
async function checksumsUsedElsewhere(
  executor: Executor,
  input: { workspaceId: string; documentId: string; checksums: string[] }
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
      .where('documentRevision.documentId', '!=', input.documentId)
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
      .where('document.id', '!=', input.documentId)
      .where('documentRevision.coverChecksum', 'in', batch)
      .execute()
  )
  for (const row of covers) if (row.coverChecksum !== null) used.add(row.coverChecksum)
  return used
}

/**
 * Moving a document to another workspace: it keeps its ID, revisions, versions, comments, grants,
 * and share links, and the images of its revisions follow it, since a workspace holds each image
 * once and a revision names the image of its document's workspace.
 */
export function createDocumentMove(
  database: Kysely<CloudDatabase>,
  objects: ObjectStore,
  quota: StorageQuotaService,
  options: {
    policy?: CloudPolicy
    /** The workspace the community gallery lists, whose documents may not leave it. */
    communityWorkspaceId?: string | null
  }
) {
  /**
   * Refuses a document that cannot leave its workspace now: one the community gallery lists,
   * one published as a library, which the workspace's libraries name by document, and one with
   * an upload on its way, which reserved storage in the workspace and lands in its document.
   */
  async function assertMovable(
    executor: Executor,
    documentId: string,
    workspaceId: string
  ): Promise<void> {
    if (options.communityWorkspaceId && options.communityWorkspaceId === workspaceId) {
      throw new DocumentNotMovableError('The community gallery lists this document')
    }
    const library = await executor
      .selectFrom('documentVersion')
      .select('documentVersion.id')
      .where('documentVersion.documentId', '=', documentId)
      .where('documentVersion.libraryObjectId', 'is not', null)
      .limit(1)
      .executeTakeFirst()
    if (library) throw new DocumentNotMovableError('The document is published as a library')
    const upload = await executor
      .selectFrom('upload')
      .select('upload.id')
      .where('upload.documentId', '=', documentId)
      .where('upload.status', 'not in', ['committed', 'abandoned'])
      .limit(1)
      .executeTakeFirst()
    if (upload) throw new DocumentNotMovableError('An upload of the document is not finished')
  }

  /** What the person may do: take the document out of its workspace, create in the target, and rename. */
  async function assertAllowed(
    executor: AccessDatabase,
    userId: string,
    documentId: string,
    targetWorkspaceId: string,
    renames: boolean
  ): Promise<void> {
    const access = await resolveDocumentAccess(executor, userId, documentId)
    if (!access) throw new DocumentNotFoundError()
    if (!(await canMoveDocument(executor, userId, documentId))) throw new DocumentForbiddenError()
    // Taking a new name is a rename, which whoever may edit the document may do.
    if (renames && !canEditDocument(access)) throw new DocumentForbiddenError()
    const role = await workspaceRole(executor, userId, targetWorkspaceId)
    if (!role) throw new DocumentNotFoundError()
    if (!workspaceRoleCan(role, { document: ['create'] })) throw new DocumentForbiddenError()
  }

  /**
   * Checks the move and decides what becomes of each image, copying the files the target needs
   * of its own. A copy's row is written at once, so a move that fails leaves a file nothing
   * refers to, which the object sweep deletes (`unreferencedObject`).
   */
  async function plan(
    userId: string,
    documentId: string,
    targetWorkspaceId: string,
    renames: boolean
  ): Promise<MovePlan> {
    await assertAllowed(database, userId, documentId, targetWorkspaceId, renames)
    const document = await database
      .selectFrom('document')
      .select('workspaceId')
      .where('id', '=', documentId)
      .where('deletedAt', 'is', null)
      .where('disabledAt', 'is', null)
      .where('purgedAt', 'is', null)
      .where('cleanupClaimId', 'is', null)
      .executeTakeFirst()
    if (!document) throw new DocumentNotFoundError()
    const sourceWorkspaceId = document.workspaceId
    if (sourceWorkspaceId === targetWorkspaceId) {
      throw new DocumentNotMovableError('The document is in that workspace already')
    }
    await assertMovable(database, documentId, sourceWorkspaceId)

    const owners = await database
      .selectFrom('workspace')
      .select(['id', 'ownerId'])
      .where('id', 'in', [sourceWorkspaceId, targetWorkspaceId])
      .execute()
    const ownerOf = (workspaceId: string) => owners.find((row) => row.id === workspaceId)?.ownerId
    // Another owner's allowance grows by the move, so one holding all of theirs takes none.
    if (
      ownerOf(sourceWorkspaceId) !== ownerOf(targetWorkspaceId) &&
      (await storageLimitReached(database, options.policy, { workspaceId: targetWorkspaceId }))
    ) {
      throw new StorageQuotaExceededError('The owner holds their whole storage allowance')
    }

    const checksums = await documentImageChecksums(database, documentId)
    const held = new Set(
      (
        await readByChecksum(checksums, (batch) =>
          database
            .selectFrom('workspaceImage')
            .select('checksum')
            .where('workspaceId', '=', targetWorkspaceId)
            .where('checksum', 'in', batch)
            .execute()
        )
      ).map((row) => row.checksum)
    )
    const missing = checksums.filter((checksum) => !held.has(checksum))
    const shared = await checksumsUsedElsewhere(database, {
      workspaceId: sourceWorkspaceId,
      documentId,
      checksums: missing
    })
    const sources = await readByChecksum(missing, (batch) =>
      database
        .selectFrom('workspaceImage')
        .innerJoin('storageObject', 'storageObject.id', 'workspaceImage.storageObjectId')
        .select(['workspaceImage.checksum', 'storageObject.objectKey', 'storageObject.byteSize'])
        .where('workspaceImage.workspaceId', '=', sourceWorkspaceId)
        .where('workspaceImage.checksum', 'in', batch)
        .execute()
    )
    const images = new Map<string, ImagePlan>(
      [...held].map((checksum) => [checksum, { kind: 'reuse' }])
    )
    for (const source of sources) {
      if (!shared.has(source.checksum)) {
        images.set(source.checksum, { kind: 'rehome' })
        continue
      }
      const bytes = await objects.read(source.objectKey)
      if (!bytes) throw new Error(`The file of image ${source.checksum} is missing from the store`)
      const storageObjectId = crypto.randomUUID()
      const objectKey = `documents/${targetWorkspaceId}/images/${crypto.randomUUID()}`
      await objects.write({
        key: objectKey,
        bytes,
        contentType: IMAGE_CONTENT_TYPE,
        checksum: source.checksum
      })
      await database
        .insertInto('storageObject')
        .values({
          id: storageObjectId,
          objectKey,
          checksum: source.checksum,
          byteSize: Number(source.byteSize),
          contentType: IMAGE_CONTENT_TYPE
        })
        .execute()
      images.set(source.checksum, { kind: 'copy', storageObjectId })
    }
    return {
      sourceWorkspaceId,
      maximumBytes: await storageMaximumBytes(database, options.policy, targetWorkspaceId),
      images
    }
  }

  /**
   * Moves the images of the document's revisions to the target workspace's rows, as the plan
   * says; the document is locked, and the plan starts over when it no longer fits.
   */
  async function moveImages(
    transaction: Transaction<CloudDatabase>,
    input: {
      documentId: string
      sourceWorkspaceId: string
      targetWorkspaceId: string
      plan: MovePlan
    }
  ): Promise<void> {
    const { documentId, sourceWorkspaceId, targetWorkspaceId } = input
    const checksums = await documentImageChecksums(transaction, documentId)
    // Lock both workspaces' rows, so a save, a release, or another move waits for this one.
    const sourceRows = await readByChecksum(checksums, (batch) =>
      transaction
        .selectFrom('workspaceImage')
        .select(['checksum', 'storageObjectId'])
        .where('workspaceId', '=', sourceWorkspaceId)
        .where('checksum', 'in', batch)
        .forUpdate()
        .execute()
    )
    const held = new Set(
      (
        await readByChecksum(checksums, (batch) =>
          transaction
            .selectFrom('workspaceImage')
            .select('checksum')
            .where('workspaceId', '=', targetWorkspaceId)
            .where('checksum', 'in', batch)
            .forShare()
            .execute()
        )
      ).map((row) => row.checksum)
    )
    const sourceRowOf = new Map(sourceRows.map((row) => [row.checksum, row.storageObjectId]))
    const shared = await checksumsUsedElsewhere(transaction, {
      workspaceId: sourceWorkspaceId,
      documentId,
      checksums
    })
    const created: { checksum: string; storageObjectId: string }[] = []
    const rehomed: { checksum: string; storageObjectId: string }[] = []
    for (const checksum of checksums) {
      if (held.has(checksum)) continue
      const planned = input.plan.images.get(checksum)
      const storageObjectId = sourceRowOf.get(checksum)
      // An image no workspace row holds has nothing to move.
      if (!planned && storageObjectId === undefined) continue
      if (planned?.kind === 'copy') {
        created.push({ checksum, storageObjectId: planned.storageObjectId })
      } else if (
        planned?.kind === 'rehome' &&
        storageObjectId !== undefined &&
        !shared.has(checksum)
      ) {
        rehomed.push({ checksum, storageObjectId })
      } else {
        throw new StalePlanError()
      }
    }
    const revisions = transaction
      .selectFrom('documentRevision')
      .select('documentRevision.id')
      .where('documentRevision.documentId', '=', documentId)

    for (const batch of chunk(created, INSERT_BATCH)) {
      await transaction
        .insertInto('workspaceImage')
        .values(batch.map((image) => ({ ...image, workspaceId: targetWorkspaceId })))
        .execute()
    }
    if (rehomed.length > 0) {
      // A revision's row names its workspace's image, which cannot be in two workspaces at once,
      // so the rows leave while the image does and come back under the target.
      const rehomedChecksums = rehomed.map((image) => image.checksum)
      const names = await readByChecksum(rehomedChecksums, (batch) =>
        transaction
          .selectFrom('revisionImage')
          .select(['revisionId', 'name', 'checksum'])
          .where('revisionId', 'in', revisions)
          .where('workspaceId', '=', sourceWorkspaceId)
          .where('checksum', 'in', batch)
          .execute()
      )
      for (const batch of chunk(rehomedChecksums, CHECKSUM_BATCH)) {
        await transaction
          .deleteFrom('revisionImage')
          .where('revisionId', 'in', revisions)
          .where('workspaceId', '=', sourceWorkspaceId)
          .where('checksum', 'in', batch)
          .execute()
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
    await transaction
      .updateTable('revisionImage')
      .set({ workspaceId: targetWorkspaceId })
      .where('revisionId', 'in', revisions)
      .where('workspaceId', '=', sourceWorkspaceId)
      .execute()
    // An image the target held already leaves nothing of the source's using it, which then
    // frees its file at once rather than when a release finds it unused; the sweep deletes it.
    const unused = checksums.filter(
      (checksum) => held.has(checksum) && sourceRowOf.has(checksum) && !shared.has(checksum)
    )
    for (const batch of chunk(unused, CHECKSUM_BATCH)) {
      await transaction
        .deleteFrom('workspaceImage')
        .where('workspaceId', '=', sourceWorkspaceId)
        .where('checksum', 'in', batch)
        .execute()
    }
  }

  /** Adds `bytes`, which may be negative, to what a workspace's usage records. */
  async function changeUsage(
    transaction: Transaction<CloudDatabase>,
    workspaceId: string,
    bytes: number
  ): Promise<void> {
    if (bytes === 0) return
    await transaction
      .insertInto('workspaceStorageUsage')
      .values({ workspaceId, committedBytes: Math.max(bytes, 0) })
      .onConflict((conflict) =>
        conflict.column('workspaceId').doUpdateSet({
          committedBytes: (expression) =>
            expression('workspaceStorageUsage.committedBytes', '+', bytes),
          updatedAt: new Date()
        })
      )
      .execute()
  }

  async function commit(
    userId: string,
    documentId: string,
    targetWorkspaceId: string,
    movePlan: MovePlan,
    name: string | undefined
  ): Promise<DocumentSummary> {
    return database.transaction().execute(async (transaction) => {
      // Saves, deletions, and cleanup of the document wait for the move, or it for them.
      const locked = await transaction
        .selectFrom('document')
        .select(['workspaceId', 'deletedAt', 'disabledAt', 'purgedAt', 'cleanupClaimId'])
        .where('id', '=', documentId)
        .forUpdate()
        .executeTakeFirst()
      if (
        !locked ||
        locked.deletedAt ||
        locked.disabledAt ||
        locked.purgedAt ||
        locked.cleanupClaimId
      ) {
        throw new DocumentNotFoundError()
      }
      if (locked.workspaceId === targetWorkspaceId) {
        throw new DocumentNotMovableError('The document is in that workspace already')
      }
      if (locked.workspaceId !== movePlan.sourceWorkspaceId) throw new StalePlanError()
      const sourceWorkspaceId = movePlan.sourceWorkspaceId
      await assertAllowed(transaction, userId, documentId, targetWorkspaceId, name !== undefined)
      await assertMovable(transaction, documentId, sourceWorkspaceId)

      // The owners' allowance locks, as a reservation holds them while it counts.
      const owners = await quota.lockOwnersInTransaction(transaction, [
        sourceWorkspaceId,
        targetWorkspaceId
      ])
      const sourceBefore = await workspaceStoredBytes(transaction, sourceWorkspaceId)
      const targetBefore = await workspaceStoredBytes(transaction, targetWorkspaceId)

      await moveImages(transaction, {
        documentId,
        sourceWorkspaceId,
        targetWorkspaceId,
        plan: movePlan
      })
      // The document's changes stay as they were: moving it is no edit of its contents. A new name
      // lands with the move, so a move that is refused leaves the name as it was.
      await transaction
        .updateTable('document')
        .set({ workspaceId: targetWorkspaceId, ...(name === undefined ? {} : { name }) })
        .where('id', '=', documentId)
        .execute()

      const sourceChange =
        (await workspaceStoredBytes(transaction, sourceWorkspaceId)) - sourceBefore
      const targetChange =
        (await workspaceStoredBytes(transaction, targetWorkspaceId)) - targetBefore
      const targetOwnerId = owners.get(targetWorkspaceId)
      if (targetOwnerId === undefined) throw new Error('Workspace not found')
      // An owner's workspaces share one allowance, so a move between them adds only what it copies.
      await quota.checkAllowanceInTransaction(transaction, {
        ownerId: targetOwnerId,
        addedBytes:
          owners.get(sourceWorkspaceId) === targetOwnerId
            ? sourceChange + targetChange
            : targetChange,
        maximumBytes: movePlan.maximumBytes
      })
      await changeUsage(transaction, sourceWorkspaceId, sourceChange)
      await changeUsage(transaction, targetWorkspaceId, targetChange)

      const row = await getDocumentSummaryRow(transaction, documentId)
      if (!row) throw new DocumentNotFoundError()
      return documentSummary(row)
    })
  }

  return {
    /**
     * Moves the document to another workspace of the person's. The files it needs there are
     * copied before the move, outside its transaction, which takes the document's lock and
     * starts over from the plan when a save changed the images meanwhile. A name given is taken in
     * the same transaction.
     */
    async move(
      userId: string,
      documentId: string,
      targetWorkspaceId: string,
      name?: string
    ): Promise<DocumentSummary> {
      for (let attempt = 1; ; attempt++) {
        const movePlan = await plan(userId, documentId, targetWorkspaceId, name !== undefined)
        try {
          return await commit(userId, documentId, targetWorkspaceId, movePlan, name)
        } catch (error) {
          if (!(error instanceof StalePlanError)) throw error
          if (attempt >= MOVE_ATTEMPTS) {
            throw new DocumentNotMovableError('The document kept changing while it moved', {
              cause: error
            })
          }
        }
      }
    }
  }
}

export type DocumentMove = ReturnType<typeof createDocumentMove>
