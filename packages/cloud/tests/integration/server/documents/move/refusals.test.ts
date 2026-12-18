import { describe, expect, test } from 'bun:test'

import { contractClient, outcome } from '#cloud-tests/helpers/contract'
import {
  baseConfig,
  DAY_MS,
  FIGURE_BYTES,
  image,
  MAXIMUM_BYTES,
  moveApp,
  OCTETS,
  people,
  photo
} from '#cloud-tests/helpers/move'
import {
  createBetterAuthAdapter,
  createCloudApp,
  createRevisionCompactionService,
  parseCloudServerConfig
} from '#cloud/server'

describe('refusing to move a document', () => {
  test('refuses a move that would take the target owner past their allowance', async () => {
    const context = await moveApp({ maximumBytes: MAXIMUM_BYTES })
    try {
      const big = image('B', 600)
      const documentId = await context.create('Poster')
      const sibling = await context.create('Flyer')
      await context.save(documentId, [big])
      await context.save(sibling, [big])
      const usage = await context.usage()
      const objectCount = (
        await context.runtime.database.selectFrom('storageObject').select('id').execute()
      ).length

      // Alice owns both workspaces, so the move adds the copy of the shared image to her total.
      expect(await outcome(context.move(documentId, context.archive))).toEqual({
        status: 409,
        code: 'storage_quota_exceeded'
      })
      expect(await context.home(documentId)).toBe(context.studio)
      expect(await context.usage()).toEqual(usage)
      expect(await context.imageRows(context.archive)).toEqual({})

      // The copy made before the check is a file nothing refers to, which the sweep deletes.
      const orphans = await context.runtime.database
        .selectFrom('storageObject')
        .select('objectKey')
        .where('objectKey', 'like', `documents/${context.archive}/images/%`)
        .execute()
      expect(orphans).toHaveLength(1)
      expect(
        await context.runtime.database.selectFrom('storageObject').select('id').execute()
      ).toHaveLength(objectCount + 1)
      await createRevisionCompactionService(
        context.runtime.database,
        context.objects.store
      ).compactRevisions({ batchSize: 100, graceMs: DAY_MS, now: new Date(Date.now() + DAY_MS) })
      expect(context.objects.deletedKeys).toEqual(orphans.map((orphan) => orphan.objectKey))
      expect(
        await context.runtime.database.selectFrom('storageObject').select('id').execute()
      ).toHaveLength(objectCount)

      // A document whose images only it uses moves for nothing, so the allowance does not matter.
      const lone = await context.create('Lone')
      await context.save(lone, [image('O', 50)])
      expect(await outcome(context.move(lone, context.archive))).toBe('ok')
      expect(await context.usage()).toMatchObject({ corrections: [] })
    } finally {
      await context.runtime.close()
    }
  })

  test("refuses a move into another owner's workspace that is past their allowance", async () => {
    const context = await moveApp({ maximumBytes: MAXIMUM_BYTES })
    try {
      context.as('bob')
      const bobs = (await context.api.workspaces.create({ body: { name: 'Bobs', slug: 'bobs' } }))
        .workspace.id
      await context.runtime.database
        .insertInto('workspaceMember')
        .values({ workspaceId: bobs, userId: people.alice.userId, role: 'editor' })
        .execute()
      const held = await context.create('Held', bobs)
      await context.save(held, [image('H', 850)])
      context.as('alice')
      const documentId = await context.create('Poster')
      await context.save(documentId)
      const usage = await context.usage()

      expect(await outcome(context.move(documentId, bobs))).toEqual({
        status: 409,
        code: 'storage_quota_exceeded'
      })
      expect(await context.home(documentId)).toBe(context.studio)
      expect(await context.usage()).toEqual(usage)
    } finally {
      await context.runtime.close()
    }
  })

  test('answers who may move a document and where', async () => {
    const context = await moveApp()
    try {
      await context.join('bob', context.studio, 'editor')
      await context.join('bob', context.archive, 'editor')
      await context.join('carol', context.studio, 'editor')
      await context.join('carol', context.archive, 'viewer')
      const documentId = await context.create('Poster')
      await context.save(documentId)

      // An editor may not delete for good, so may not take the document out either.
      context.as('bob')
      expect(await outcome(context.move(documentId, context.archive))).toEqual({
        status: 403,
        code: 'forbidden'
      })
      // Their own documents they may.
      const bobs = await context.create('Bobs')
      expect(await outcome(context.move(bobs, context.archive))).toBe('ok')

      // A viewer in the target may not create there.
      context.as('carol')
      const carols = await context.create('Carols')
      expect(await outcome(context.move(carols, context.archive))).toEqual({
        status: 403,
        code: 'forbidden'
      })
      // And one who is no member of the target does not learn it exists.
      const elsewhere = (
        await (async () => {
          context.as('bob')
          return context.api.workspaces.create({ body: { name: 'Elsewhere', slug: 'elsewhere' } })
        })()
      ).workspace.id
      context.as('alice')
      expect(await outcome(context.move(documentId, elsewhere))).toEqual({
        status: 404,
        code: 'not_found'
      })
      // Nor does one who cannot see the document.
      const lonely = await context.create('Lonely', context.archive)
      context.as('carol')
      await context.runtime.database
        .deleteFrom('workspaceMember')
        .where('userId', '=', people.carol.userId)
        .where('workspaceId', '=', context.archive)
        .execute()
      expect(await outcome(context.move(lonely, context.studio))).toEqual({
        status: 404,
        code: 'not_found'
      })
      expect(await context.home(documentId)).toBe(context.studio)
    } finally {
      await context.runtime.close()
    }
  })

  test('refuses a document that is in the target already, gone, or taken down', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const documentId = await context.create('Poster')
      await context.save(documentId)
      expect(await outcome(context.move(documentId, context.studio))).toEqual({
        status: 409,
        code: 'document_not_movable'
      })

      const disabled = await context.create('Disabled')
      await context.runtime.database
        .updateTable('document')
        .set({ disabledAt: new Date(), disabledReason: 'reported' })
        .where('id', '=', disabled)
        .execute()
      expect(await outcome(context.move(disabled, context.archive))).toMatchObject({
        status: 404
      })

      const trashed = await context.create('Trashed')
      await api.documents.remove({ params: { documentId: trashed } })
      expect(await outcome(context.move(trashed, context.archive))).toMatchObject({ status: 404 })

      const purged = await context.create('Purged')
      await api.documents.remove({ params: { documentId: purged } })
      await api.documents.purge({ params: { documentId: purged } })
      expect(await outcome(context.move(purged, context.archive))).toMatchObject({ status: 404 })

      const claimed = await context.create('Claimed')
      await context.runtime.database
        .updateTable('document')
        .set({ cleanupClaimId: crypto.randomUUID(), cleanupClaimedAt: new Date() })
        .where('id', '=', claimed)
        .execute()
      expect(await outcome(context.move(claimed, context.archive))).toMatchObject({
        status: 404
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('waits for an upload that has not landed', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const documentId = await context.create('Poster')
      const base = await context.save(documentId)
      const upload = await api.documents.createUpload({
        params: { documentId },
        body: {
          baseRevisionId: base,
          byteSize: FIGURE_BYTES,
          checksum: `${'z'.repeat(43)}=`,
          contentType: OCTETS
        }
      })
      expect(await outcome(context.move(documentId, context.archive))).toEqual({
        status: 409,
        code: 'document_not_movable'
      })
      // Giving it up lets the document go.
      await context.runtime.database
        .updateTable('upload')
        .set({ status: 'abandoned' })
        .where('id', '=', upload.id)
        .execute()
      expect(await outcome(context.move(documentId, context.archive))).toBe('ok')

      // So does an image upload, until it lands.
      const second = await context.create('Flyer')
      const offers = await api.documents.requestImageUploads({
        params: { documentId: second },
        body: { images: [{ checksum: photo.checksum, byteSize: photo.bytes.byteLength }] }
      })
      expect(await outcome(context.move(second, context.archive))).toMatchObject({ status: 409 })
      await context.runtime.database
        .updateTable('upload')
        .set({ status: 'abandoned' })
        .where('id', '=', offers.uploads[0]?.uploadId ?? '')
        .execute()
      expect(await outcome(context.move(second, context.archive))).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })

  test('keeps a document published as a library where its workspace lists it', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Library')
      const revisionId = await context.save(documentId)
      const file = await context.runtime.database
        .selectFrom('documentRevision')
        .select('storageObjectId')
        .where('id', '=', revisionId)
        .executeTakeFirstOrThrow()
      await context.runtime.database
        .updateTable('documentVersion')
        .set({
          libraryId: 'library',
          libraryRevisionId: 'one',
          libraryName: 'Library',
          libraryAssetCount: 1,
          libraryPublishedAt: new Date(),
          libraryObjectId: file.storageObjectId
        })
        .where('documentId', '=', documentId)
        .execute()
      expect(await outcome(context.move(documentId, context.archive))).toEqual({
        status: 409,
        code: 'document_not_movable'
      })
      expect(await context.home(documentId)).toBe(context.studio)
    } finally {
      await context.runtime.close()
    }
  })

  test('keeps a document of the community gallery in it', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Showcase')
      await context.save(documentId)
      const gallery = createCloudApp({
        config: parseCloudServerConfig({
          ...baseConfig,
          community: { workspaceId: context.studio }
        }),
        database: context.runtime.database,
        auth: createBetterAuthAdapter(context.config, context.runtime.database),
        objects: context.objects.store,
        resolveSession: async () => people.alice
      })
      const api = contractClient(gallery)
      expect(
        await outcome(
          api.documents.move({ params: { documentId }, body: { workspaceId: context.archive } })
        )
      ).toEqual({ status: 409, code: 'document_not_movable' })
      // Documents outside the gallery move as ever, into it too.
      const archived = await context.create('Archived', context.archive)
      expect(
        await outcome(
          api.documents.move({
            params: { documentId: archived },
            body: { workspaceId: context.studio }
          })
        )
      ).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })

  test('cuts off the people of the old workspace the way removing them does', async () => {
    const context = await moveApp()
    try {
      await context.join('bob', context.studio, 'editor')
      const documentId = await context.create('Poster')
      await context.save(documentId)
      context.as('bob')
      const ticket = await context.api.sharing.collaborationTicket({ params: { documentId } })
      expect(ticket.ticket.permission).toBe('edit')

      context.as('alice')
      await context.move(documentId, context.archive)

      // The tickets Bob holds lapse on their own; asking for the next finds no access.
      context.as('bob')
      expect(
        await outcome(context.api.sharing.collaborationTicket({ params: { documentId } }))
      ).toMatchObject({ status: 404 })
      expect(
        await outcome(context.api.documents.download({ params: { documentId } }))
      ).toMatchObject({ status: 404 })
      context.as('alice')
      expect(
        await outcome(context.api.sharing.collaborationTicket({ params: { documentId } }))
      ).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })
})
