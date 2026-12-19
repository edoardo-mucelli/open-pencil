import { describe, expect, test } from 'bun:test'

import { FIGURE_BYTES, logo, moveApp, photo, pin } from '#cloud-tests/helpers/move'
import { COVER_PNG, saveDocument } from '#cloud-tests/helpers/save'

describe('moving a document to another workspace', () => {
  test('keeps the document, its history, comments, and share links', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Poster')
      await context.save(documentId, [photo])
      await context.save(documentId, [photo])
      const { api } = context
      const history = await api.versions.list({ params: { documentId }, query: {} })
      const before = (await api.documents.summary({ params: { documentId } })).document
      const { thread } = await api.comments.createThread({
        params: { documentId },
        body: { ...pin, body: 'Nice' }
      })
      const share = await api.sharing.createShare({
        params: { documentId },
        body: { permission: 'view' }
      })
      const epoch = await context.runtime.database
        .selectFrom('document')
        .select('collaborationEpoch')
        .where('id', '=', documentId)
        .executeTakeFirstOrThrow()
      expect(await context.usage()).toMatchObject({ corrections: [] })

      const moved = await context.move(documentId, context.archive)

      expect(moved.document).toEqual({ ...before, workspaceId: context.archive, folderId: null })
      expect(await context.home(documentId)).toBe(context.archive)
      expect(
        (await api.documents.list({ params: { workspaceId: context.studio } })).documents
      ).toEqual([])
      expect(
        (await api.documents.list({ params: { workspaceId: context.archive } })).documents.map(
          (entry) => entry.id
        )
      ).toEqual([documentId])
      expect(await api.versions.list({ params: { documentId }, query: {} })).toEqual(history)
      expect(
        await context.runtime.database
          .selectFrom('documentRevision')
          .select('id')
          .where('documentId', '=', documentId)
          .execute()
      ).toHaveLength(2)
      expect(
        (await api.comments.list({ params: { documentId } })).threads.map((entry) => entry.id)
      ).toEqual([thread.id])
      // The share link keeps working, and reads images from the workspace the document is in.
      expect(
        await api.publicSharing.imageLinks({
          params: { shareId: share.share.id },
          body: { secret: share.secret, checksums: [photo.checksum] }
        })
      ).toMatchObject({ images: [{ checksum: photo.checksum }] })
      // Its room ends, so no ticket from the workspace it left keeps it open.
      expect(
        await context.runtime.database
          .selectFrom('document')
          .select('collaborationEpoch')
          .where('id', '=', documentId)
          .executeTakeFirstOrThrow()
      ).toEqual({ collaborationEpoch: epoch.collaborationEpoch + 1 })
    } finally {
      await context.runtime.close()
    }
  })

  test('reuses an image the target holds and rehomes one only the document uses', async () => {
    const context = await moveApp()
    try {
      const other = await context.create('Archive notes', context.archive)
      await context.save(other, [photo])
      const documentId = await context.create('Poster')
      await context.save(documentId, [photo, logo])
      const studioRows = await context.imageRows(context.studio)
      const archiveRows = await context.imageRows(context.archive)
      const objectCount = await context.runtime.database
        .selectFrom('storageObject')
        .select('id')
        .execute()
      const writes = context.writes.length
      expect(await context.usage()).toMatchObject({ corrections: [] })

      await context.move(documentId, context.archive)

      const rows = await context.imageRows(context.archive)
      // The photo is the one the archive had; the logo is the very file the studio held.
      expect(rows[photo.checksum]).toEqual(archiveRows[photo.checksum])
      expect(rows[logo.checksum]).toEqual(studioRows[logo.checksum])
      // The studio holds neither: the logo went along, and the photo, which only this document
      // used there, is the archive's now.
      expect(await context.imageRows(context.studio)).toEqual({})
      // No bytes were copied, and no file was added.
      expect(context.writes).toHaveLength(writes)
      expect(
        await context.runtime.database.selectFrom('storageObject').select('id').execute()
      ).toHaveLength(objectCount.length)
      const urls = await context.imageURLs(documentId)
      expect(urls[logo.checksum]).toContain(studioRows[logo.checksum]?.objectKey)
      expect(await context.usage()).toMatchObject({ corrections: [] })
    } finally {
      await context.runtime.close()
    }
  })

  test('copies the bytes of an image another document of the workspace uses', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Poster')
      const sibling = await context.create('Flyer')
      await context.save(documentId, [photo, logo])
      await context.save(sibling, [photo])
      const studioRows = await context.imageRows(context.studio)
      const usageBefore = await context.usage()
      expect(usageBefore).toMatchObject({
        studio: 2 * FIGURE_BYTES + photo.bytes.byteLength + logo.bytes.byteLength,
        corrections: []
      })

      await context.move(documentId, context.archive)

      const rows = await context.imageRows(context.archive)
      const copy = rows[photo.checksum]
      expect(copy?.objectKey).toStartWith(`documents/${context.archive}/images/`)
      expect(copy?.storageObjectId).not.toBe(studioRows[photo.checksum]?.storageObjectId)
      expect(rows[logo.checksum]?.storageObjectId).toBe(studioRows[logo.checksum]?.storageObjectId)
      expect(await context.objects.store.read(copy?.objectKey ?? '')).toEqual(photo.bytes)
      // The workspace the sibling stays in keeps its own copy, which still downloads.
      expect((await context.imageRows(context.studio))[photo.checksum]).toEqual(
        studioRows[photo.checksum]
      )
      expect((await context.imageURLs(sibling))[photo.checksum]).toContain(
        studioRows[photo.checksum]?.objectKey
      )
      expect((await context.imageURLs(documentId))[photo.checksum]).toContain(copy?.objectKey)
      const after = await context.usage()
      expect(after).toEqual({
        studio: FIGURE_BYTES + photo.bytes.byteLength,
        archive: FIGURE_BYTES + photo.bytes.byteLength + logo.bytes.byteLength,
        corrections: []
      })
      // A live room's links come from the workspace the document is in now.
      const { images } = await context.api.documents.imageLinks({
        params: { documentId },
        body: { checksums: [photo.checksum, logo.checksum] }
      })
      expect(images.map((entry) => entry.download.url).toSorted()).toEqual(
        [copy?.objectKey, rows[logo.checksum]?.objectKey]
          .map((key) => `https://objects.example.com/${key}`)
          .toSorted()
      )
    } finally {
      await context.runtime.close()
    }
  })

  test('moves the covers of its revisions as it moves images', async () => {
    const context = await moveApp()
    try {
      const alone = await context.create('Alone')
      const first = await context.create('First')
      const second = await context.create('Second')
      let revision = await saveDocument(context.saver, alone, null, 'alone', COVER_PNG)
      const aloneCover = (
        await context.runtime.database
          .selectFrom('documentRevision')
          .select('coverChecksum')
          .where('id', '=', revision)
          .executeTakeFirstOrThrow()
      ).coverChecksum
      revision = await saveDocument(context.saver, first, null, 'first', COVER_PNG)
      await saveDocument(context.saver, second, null, 'second', COVER_PNG)
      const studioRows = await context.imageRows(context.studio)
      if (!aloneCover) throw new Error('The save left no cover')
      expect(Object.keys(studioRows)).toEqual([aloneCover])
      expect(await context.usage()).toMatchObject({ corrections: [] })

      // The cover is shared by three documents, so the first to move takes a copy of it.
      await context.move(first, context.archive)
      const copied = await context.imageRows(context.archive)
      expect(copied[aloneCover]?.storageObjectId).not.toBe(studioRows[aloneCover]?.storageObjectId)
      expect((await context.imageRows(context.studio))[aloneCover]).toEqual(studioRows[aloneCover])
      expect(
        (await context.api.documents.download({ params: { documentId: first } })).document.cover
      ).toBe(aloneCover)

      // The second finds the archive's copy, and the last, the only one the studio's file was
      // for, leaves the studio holding nothing.
      await context.move(second, context.archive)
      expect(await context.imageRows(context.archive)).toEqual(copied)
      expect(await context.imageRows(context.studio)).toEqual(studioRows)
      await context.move(alone, context.archive)
      expect(await context.imageRows(context.archive)).toEqual(copied)
      expect(await context.imageRows(context.studio)).toEqual({})
      expect(await context.usage()).toMatchObject({ corrections: [] })
    } finally {
      await context.runtime.close()
    }
  })
})
