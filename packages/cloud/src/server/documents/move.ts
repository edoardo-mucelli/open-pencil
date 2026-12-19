import type { DocumentSummary } from '#cloud/contract'
import { workspaceRoleCan } from '#cloud/server/auth/access-control'
import type { CloudDatabase } from '#cloud/server/db'
import {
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
import { chunk, isEqual, uniq } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

type Executor = Kysely<CloudDatabase> | Transaction<CloudDatabase>

/** How many rows one insert carries, well under a statement's limit of parameters. */
const INSERT_BATCH = 500

/** How many times a move starts over when the documents' images change under its plan. */
const MOVE_ATTEMPTS = 3

/** How many checksums one query names, well under a statement's limit of parameters. */
const CHECKSUM_BATCH = 1000

/** What happens to an image the documents use when they move, found before the move starts. */
type ImagePlan =
  /** The target workspace holds this image already. */
  | { kind: 'reuse' }
  /** Only the moving documents use it in the source workspace, so its row and file move as they are. */
  | { kind: 'rehome' }
  /** Others use it there, so the target got its own file, which `storageObjectId` names. */
  | { kind: 'copy'; storageObjectId: string }

/**
 * What moves from one workspace to another, all together or not at all: documents, and with a
 * folder its rows, which `alongside` changes in the same transaction.
 */
export type MoveRequest = {
  userId: string
  sourceWorkspaceId: string
  targetWorkspaceId: string
  /**
   * The documents that go, each in the source workspace: a list the request names, or what a
   * folder holds. Read when the move is planned and again in its transaction, which starts over
   * when they differ.
   */
  documents(executor: Executor): Promise<string[]>
  /** The folder of the target they land in, null for its top; left out, each keeps its folder. */
  folderId?: string | null
  /** More changes inside the move's transaction, once the documents are in the target. */
  alongside?(transaction: Transaction<CloudDatabase>): Promise<void>
  /**
   * What a document's own refusal becomes, such as the refusal of the folder holding it: one the
   * person may not take out, or that cannot leave now. By default it stays as it is.
   */
  refusal?(cause: Error): Error
}

type MovePlan = {
  /** The documents the plan is for, sorted, so the transaction locks them in one order. */
  documentIds: string[]
  /** The most the target workspace's owner may hold, or null for no limit. */
  maximumBytes: number | null
  images: Map<string, ImagePlan>
}

/** The plan no longer fits the documents, which a save or a release changed meanwhile. */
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

/** The checksums of every image the documents' revisions use, and of their covers. */
async function documentImageChecksums(
  executor: Executor,
  documentIds: string[]
): Promise<string[]> {
  if (documentIds.length === 0) return []
  const images = await executor
    .selectFrom('revisionImage')
    .innerJoin('documentRevision', 'documentRevision.id', 'revisionImage.revisionId')
    .select('revisionImage.checksum')
    .distinct()
    .where('documentRevision.documentId', 'in', documentIds)
    .execute()
  const covers = await executor
    .selectFrom('documentRevision')
    .select('coverChecksum')
    .distinct()
    .where('documentId', 'in', documentIds)
    .where('coverChecksum', 'is not', null)
    .execute()
  return uniq([
    ...images.map((row) => row.checksum),
    ...covers.flatMap((row) => (row.coverChecksum === null ? [] : [row.coverChecksum]))
  ])
}

/**
 * Which of `checksums` a document of the workspace other than the moving ones uses, as an image or
 * as a cover. Only documents that use images reach it, so `documentIds` is never empty here.
 */
async function checksumsUsedElsewhere(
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

/**
 * Moving documents to another workspace: each keeps its ID, revisions, versions, comments, grants,
 * and share links, and the images of their revisions follow them, since a workspace holds each
 * image once and a revision names the image of its document's workspace. Every change of
 * `document.workspace_id` goes through `move`, one document or many.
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

  /**
   * What the person may do in the target: create documents there, and put them in its folder,
   * which must be live; in the transaction the folder's row holds until the move ends.
   */
  async function assertTarget(executor: Executor, request: MoveRequest): Promise<void> {
    if (request.sourceWorkspaceId === request.targetWorkspaceId) {
      throw new DocumentNotMovableError('The documents are in that workspace already')
    }
    const role = await workspaceRole(executor, request.userId, request.targetWorkspaceId)
    if (!role) throw new DocumentNotFoundError()
    if (!workspaceRoleCan(role, { document: ['create'] })) throw new DocumentForbiddenError()
    if (!request.folderId) return
    let folder = executor
      .selectFrom('documentFolder')
      .select('id')
      .where('id', '=', request.folderId)
      .where('workspaceId', '=', request.targetWorkspaceId)
      .where('deletedAt', 'is', null)
    if (executor.isTransaction) folder = folder.forShare()
    if (!(await folder.executeTakeFirst())) throw new DocumentNotFoundError()
  }

  /**
   * Whether the person may take a document out of the source workspace, which must hold it live,
   * and whether it can leave now.
   */
  async function assertDocument(
    executor: AccessDatabase,
    request: MoveRequest,
    documentId: string
  ): Promise<void> {
    const access = await resolveDocumentAccess(executor, request.userId, documentId)
    if (!access) throw new DocumentNotFoundError()
    if (!(await canMoveDocument(executor, request.userId, documentId))) {
      throw new DocumentForbiddenError()
    }
    const document = await executor
      .selectFrom('document')
      .select('workspaceId')
      .where('id', '=', documentId)
      .where('deletedAt', 'is', null)
      .where('disabledAt', 'is', null)
      .where('purgedAt', 'is', null)
      .where('cleanupClaimId', 'is', null)
      .executeTakeFirst()
    if (document?.workspaceId !== request.sourceWorkspaceId) throw new DocumentNotFoundError()
    await assertMovable(executor, documentId, request.sourceWorkspaceId)
  }

  /** Runs `work`, turning a document's refusal into the request's own. */
  async function refusing<T>(request: MoveRequest, work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      const refused =
        error instanceof DocumentNotFoundError ||
        error instanceof DocumentForbiddenError ||
        error instanceof DocumentNotMovableError
      throw refused && request.refusal ? request.refusal(error) : error
    }
  }

  /**
   * Checks the move and decides what becomes of each image, copying the files the target needs
   * of its own. A copy's row is written at once, so a move that fails leaves a file nothing
   * refers to, which the object sweep deletes (`unreferencedObject`).
   */
  async function plan(request: MoveRequest): Promise<MovePlan> {
    const { sourceWorkspaceId, targetWorkspaceId } = request
    await assertTarget(database, request)
    const documentIds = uniq(await request.documents(database)).toSorted()
    await refusing(request, async () => {
      for (const documentId of documentIds) await assertDocument(database, request, documentId)
    })

    const owners = await database
      .selectFrom('workspace')
      .select(['id', 'ownerId'])
      .where('id', 'in', [sourceWorkspaceId, targetWorkspaceId])
      .execute()
    const ownerOf = (workspaceId: string) => owners.find((row) => row.id === workspaceId)?.ownerId
    // Another owner's allowance grows by the move, so one holding all of theirs takes none.
    if (
      documentIds.length > 0 &&
      ownerOf(sourceWorkspaceId) !== ownerOf(targetWorkspaceId) &&
      (await storageLimitReached(database, options.policy, { workspaceId: targetWorkspaceId }))
    ) {
      throw new StorageQuotaExceededError('The owner holds their whole storage allowance')
    }

    const checksums = await documentImageChecksums(database, documentIds)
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
      documentIds,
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
      documentIds,
      maximumBytes: await storageMaximumBytes(database, options.policy, targetWorkspaceId),
      images
    }
  }

  /**
   * Moves the images of the documents' revisions to the target workspace's rows, as the plan
   * says; the documents are locked, and the plan starts over when it no longer fits.
   */
  async function moveImages(
    transaction: Transaction<CloudDatabase>,
    request: MoveRequest,
    movePlan: MovePlan
  ): Promise<void> {
    const { sourceWorkspaceId, targetWorkspaceId } = request
    const { documentIds } = movePlan
    const checksums = await documentImageChecksums(transaction, documentIds)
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
      documentIds,
      checksums
    })
    const created: { checksum: string; storageObjectId: string }[] = []
    const rehomed: { checksum: string; storageObjectId: string }[] = []
    for (const checksum of checksums) {
      if (held.has(checksum)) continue
      const planned = movePlan.images.get(checksum)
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
      .where('documentRevision.documentId', 'in', documentIds)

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

  /** Holds the documents until the transaction ends, and checks they are still where the plan found them. */
  async function lockDocuments(
    transaction: Transaction<CloudDatabase>,
    request: MoveRequest,
    documentIds: string[]
  ): Promise<void> {
    if (documentIds.length === 0) return
    const locked = await transaction
      .selectFrom('document')
      .select(['id', 'workspaceId', 'deletedAt', 'disabledAt', 'purgedAt', 'cleanupClaimId'])
      .where('id', 'in', documentIds)
      .orderBy('id')
      .forUpdate()
      .execute()
    for (const documentId of documentIds) {
      const row = locked.find((entry) => entry.id === documentId)
      if (!row || row.deletedAt || row.disabledAt || row.purgedAt || row.cleanupClaimId) {
        throw new DocumentNotFoundError()
      }
      if (row.workspaceId !== request.sourceWorkspaceId) throw new StalePlanError()
    }
  }

  async function commit(request: MoveRequest, movePlan: MovePlan): Promise<DocumentSummary[]> {
    const { sourceWorkspaceId, targetWorkspaceId } = request
    return database.transaction().execute(async (transaction) => {
      const documentIds = uniq(await request.documents(transaction)).toSorted()
      if (!isEqual(documentIds, movePlan.documentIds)) throw new StalePlanError()
      // Saves, deletions, and cleanup of the documents wait for the move, or it for them.
      await refusing(request, () => lockDocuments(transaction, request, documentIds))
      await assertTarget(transaction, request)
      await refusing(request, async () => {
        for (const documentId of documentIds) {
          await assertDocument(transaction, request, documentId)
        }
      })

      // The owners' allowance locks, as a reservation holds them while it counts.
      const owners = await quota.lockOwnersInTransaction(transaction, [
        sourceWorkspaceId,
        targetWorkspaceId
      ])
      const sourceBefore = await workspaceStoredBytes(transaction, sourceWorkspaceId)
      const targetBefore = await workspaceStoredBytes(transaction, targetWorkspaceId)

      if (documentIds.length > 0) {
        await moveImages(transaction, request, movePlan)
        // The documents' changes stay as they were: moving them is no edit of their contents. Their
        // rooms end, so no editor keeps a room, or its tickets, from the workspace they left.
        await transaction
          .updateTable('document')
          .set({
            workspaceId: targetWorkspaceId,
            collaborationEpoch: (expression) => expression('collaborationEpoch', '+', 1),
            ...(request.folderId === undefined ? {} : { folderId: request.folderId })
          })
          .where('id', 'in', documentIds)
          .execute()
      }
      await request.alongside?.(transaction)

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

      const summaries: DocumentSummary[] = []
      for (const documentId of documentIds) {
        const row = await getDocumentSummaryRow(transaction, documentId)
        if (!row) throw new DocumentNotFoundError()
        summaries.push(documentSummary(row))
      }
      return summaries
    })
  }

  return {
    /**
     * Moves documents to another workspace of the person's, all of them or none. The files they
     * need there are copied before the move, outside its transaction, which locks the documents
     * and starts over from a new plan when a save changed their images, or what the request
     * names changed, meanwhile. Answers the documents as they are in the target.
     */
    async move(request: MoveRequest): Promise<DocumentSummary[]> {
      for (let attempt = 1; ; attempt++) {
        const movePlan = await plan(request)
        try {
          return await commit(request, movePlan)
        } catch (error) {
          if (!(error instanceof StalePlanError)) throw error
          if (attempt >= MOVE_ATTEMPTS) {
            const refusal = new DocumentNotMovableError(
              'The documents kept changing while they moved',
              {
                cause: error
              }
            )
            throw request.refusal ? request.refusal(refusal) : refusal
          }
        }
      }
    }
  }
}

export type DocumentMove = ReturnType<typeof createDocumentMove>
