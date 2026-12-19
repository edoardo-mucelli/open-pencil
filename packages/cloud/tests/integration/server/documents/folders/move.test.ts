import { describe, expect, test } from 'bun:test'

import { outcome } from '#cloud-tests/helpers/contract'
import { image, logo, moveApp, photo, pin } from '#cloud-tests/helpers/move'

type Context = Awaited<ReturnType<typeof moveApp>>

/** Marks the document as published as a library, which keeps it in its workspace. */
async function publishAsLibrary(context: Context, documentId: string) {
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
}

function moveFolder(
  context: Context,
  folderId: string,
  workspaceId: string,
  parentId: string | null
) {
  return context.api.documents.moveFolder({ params: { folderId }, body: { workspaceId, parentId } })
}

describe('moving a folder to another workspace', () => {
  test('takes the folders below it and their live documents, with their images', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const rare = image('R', 120)
      const own = image('X', 80)
      // The archive holds the rare image already, through a document of its own.
      const clients = await context.folder('Clients', null, context.archive)
      const held = await context.create('Held', context.archive)
      await context.save(held, [rare])

      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const poster = await context.create('Poster')
      const plan = await context.create('Plan')
      const sibling = await context.create('Sibling')
      const gone = await context.create('Gone')
      await context.move(poster, context.studio, product)
      await context.move(plan, context.studio, roadmap)
      await context.move(gone, context.studio, roadmap)
      await context.save(poster, [photo, logo])
      await context.save(poster, [photo, logo])
      await context.save(plan, [photo, own, rare])
      // The logo is used outside the folder too, so the archive gets its own copy of it.
      await context.save(sibling, [logo])
      await api.documents.remove({ params: { documentId: gone } })
      const { thread } = await api.comments.createThread({
        params: { documentId: poster },
        body: { ...pin, body: 'Nice' }
      })
      const history = await api.versions.list({ params: { documentId: poster }, query: {} })
      const studioRows = await context.imageRows(context.studio)
      const archiveRows = await context.imageRows(context.archive)
      const epochs = {
        poster: (await context.place(poster)).epoch,
        plan: (await context.place(plan)).epoch
      }
      expect(await context.usage()).toMatchObject({ corrections: [] })

      const moved = await moveFolder(context, product, context.archive, clients)

      expect(moved.folder).toMatchObject({ id: product, name: 'Product', parentId: clients })
      expect(await context.folderRows(context.archive)).toMatchObject({
        [product]: { parentId: clients, trashed: false },
        [roadmap]: { parentId: product, trashed: false }
      })
      expect(await context.folderRows(context.studio)).toEqual({})
      // Each document keeps its folder, and its room ends.
      expect(await context.place(poster)).toEqual({
        workspaceId: context.archive,
        folderId: product,
        trashed: false,
        epoch: epochs.poster + 1
      })
      expect(await context.place(plan)).toEqual({
        workspaceId: context.archive,
        folderId: roadmap,
        trashed: false,
        epoch: epochs.plan + 1
      })
      // The one in Trash stays where it was deleted, and goes back to its top.
      expect(await context.place(gone)).toMatchObject({
        workspaceId: context.studio,
        folderId: null,
        trashed: true
      })
      expect(await context.place(sibling)).toMatchObject({ workspaceId: context.studio })

      const rows = await context.imageRows(context.archive)
      // The photo only the folder's documents used went as it was, once for both.
      expect(rows[photo.checksum]).toEqual(studioRows[photo.checksum])
      expect(rows[own.checksum]).toEqual(studioRows[own.checksum])
      // The archive's own rare image serves the plan.
      expect(rows[rare.checksum]).toEqual(archiveRows[rare.checksum])
      // The logo the sibling keeps using was copied.
      expect(rows[logo.checksum]?.storageObjectId).not.toBe(
        studioRows[logo.checksum]?.storageObjectId
      )
      expect(rows[logo.checksum]?.objectKey).toStartWith(`documents/${context.archive}/images/`)
      // The studio keeps only what the sibling uses: its rare image, which the archive held
      // already, is nobody's there any more.
      expect(Object.keys(await context.imageRows(context.studio))).toEqual([logo.checksum])
      // Both workspaces count what reconciling would count.
      expect(await context.usage()).toMatchObject({ corrections: [] })
      expect(await api.versions.list({ params: { documentId: poster }, query: {} })).toEqual(
        history
      )
      expect(
        (await api.comments.list({ params: { documentId: poster } })).threads.map(
          (entry) => entry.id
        )
      ).toEqual([thread.id])
      expect((await context.imageURLs(plan))[photo.checksum]).toContain(
        studioRows[photo.checksum]?.objectKey
      )

      // Restoring what stayed behind puts it at the top of the workspace it was deleted from.
      await api.documents.restore({ params: { documentId: gone } })
      expect(await context.place(gone)).toMatchObject({
        workspaceId: context.studio,
        folderId: null,
        trashed: false
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('leaves a document an administrator took down at the top of its workspace', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const plan = await context.create('Plan')
      const taken = await context.create('Taken')
      await context.save(plan, [photo])
      await context.save(taken, [logo])
      await context.move(plan, context.studio, roadmap)
      await context.move(taken, context.studio, roadmap)
      await context.runtime.database
        .updateTable('document')
        .set({ disabledAt: new Date() })
        .where('id', '=', taken)
        .execute()

      // The folder goes, rather than being refused for the one document nobody may move.
      expect(await outcome(moveFolder(context, product, context.archive, null))).toBe('ok')

      expect(await context.folderRows(context.archive)).toMatchObject({
        [product]: { parentId: null, trashed: false },
        [roadmap]: { parentId: product, trashed: false }
      })
      expect(await context.place(plan)).toMatchObject({
        workspaceId: context.archive,
        folderId: roadmap
      })
      expect(await context.place(taken)).toMatchObject({
        workspaceId: context.studio,
        folderId: null
      })
      // Its image stays with it, and both workspaces count what reconciling would count.
      expect(Object.keys(await context.imageRows(context.studio))).toEqual([logo.checksum])
      expect(await context.usage()).toMatchObject({ corrections: [] })
      // Brought back, it shows at the top of the workspace it was in.
      await context.runtime.database
        .updateTable('document')
        .set({ disabledAt: null })
        .where('id', '=', taken)
        .execute()
      expect(await context.place(taken)).toMatchObject({
        workspaceId: context.studio,
        folderId: null
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('moves nothing when one document cannot go', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const poster = await context.create('Poster')
      const library = await context.create('Library')
      await context.save(poster, [photo])
      await context.move(poster, context.studio, product)
      await context.move(library, context.studio, roadmap)
      await publishAsLibrary(context, library)
      const usage = await context.usage()
      const folders = await context.folderRows(context.studio)
      const studioRows = await context.imageRows(context.studio)

      expect(await outcome(moveFolder(context, product, context.archive, null))).toEqual({
        status: 403,
        code: 'folder_not_movable'
      })
      expect(await context.folderRows(context.studio)).toEqual(folders)
      expect(await context.folderRows(context.archive)).toEqual({})
      expect(await context.place(poster)).toMatchObject({
        workspaceId: context.studio,
        folderId: product
      })
      expect(await context.place(library)).toMatchObject({ workspaceId: context.studio })
      expect(await context.imageRows(context.studio)).toEqual(studioRows)
      expect(await context.usage()).toEqual(usage)

      // A document of someone else's an editor may not take out holds the folder back too.
      await context.join('bob', context.studio, 'editor')
      await context.join('bob', context.archive, 'editor')
      context.as('bob')
      const bobs = await context.folder('Bobs')
      const own = await context.create('Own')
      await context.move(own, context.studio, bobs)
      context.as('alice')
      await context.move(poster, context.studio, bobs)
      context.as('bob')
      expect(await outcome(moveFolder(context, bobs, context.archive, null))).toEqual({
        status: 403,
        code: 'folder_not_movable'
      })
      // Without it the folder goes.
      context.as('alice')
      await context.move(poster, context.studio, null)
      context.as('bob')
      expect(await outcome(moveFolder(context, bobs, context.archive, null))).toBe('ok')
      expect(await context.place(own)).toMatchObject({
        workspaceId: context.archive,
        folderId: bobs
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('refuses a destination with a folder of its name, or one the person may not create in', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const poster = await context.create('Poster')
      await context.move(poster, context.studio, product)
      await context.folder('PRODUCT', null, context.archive)
      expect(await outcome(moveFolder(context, product, context.archive, null))).toEqual({
        status: 409,
        code: 'folder_name_taken'
      })
      // Inside a folder of the archive the name is free.
      const elsewhere = await context.folder('Elsewhere', null, context.archive)
      await context.join('bob', context.studio, 'admin')
      await context.join('bob', context.archive, 'viewer')
      context.as('bob')
      expect(await outcome(moveFolder(context, product, context.archive, elsewhere))).toEqual({
        status: 403,
        code: 'forbidden'
      })
      context.as('alice')
      expect(await outcome(moveFolder(context, product, context.archive, elsewhere))).toBe('ok')
      expect(await context.place(poster)).toMatchObject({ workspaceId: context.archive })
    } finally {
      await context.runtime.close()
    }
  })
})

describe('moving many documents at once', () => {
  test('moves all of them to a folder of another workspace, or none', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const clients = await context.folder('Clients', null, context.archive)
      const poster = await context.create('Poster')
      const flyer = await context.create('Flyer')
      const library = await context.create('Library')
      await context.save(poster, [photo])
      await context.save(flyer, [photo])
      await publishAsLibrary(context, library)
      const usage = await context.usage()
      const moveMany = (documentIds: string[]) =>
        api.documents.moveMany({
          params: { workspaceId: context.studio },
          body: { documentIds, workspaceId: context.archive, folderId: clients }
        })

      expect(await outcome(moveMany([poster, flyer, library]))).toEqual({
        status: 409,
        code: 'document_not_movable'
      })
      for (const documentId of [poster, flyer, library]) {
        expect(await context.place(documentId)).toMatchObject({
          workspaceId: context.studio,
          folderId: null
        })
      }
      expect(await context.imageRows(context.archive)).toEqual({})
      expect(await context.usage()).toEqual(usage)

      // A document of another workspace is not one of this one's.
      const other = await context.create('Other', context.archive)
      expect(await outcome(moveMany([poster, other]))).toEqual({ status: 404, code: 'not_found' })

      const studioRows = await context.imageRows(context.studio)
      const { documents } = await moveMany([poster, flyer])
      expect(documents.map((document) => [document.workspaceId, document.folderId])).toEqual([
        [context.archive, clients],
        [context.archive, clients]
      ])
      // The photo both used went once, as it was.
      expect((await context.imageRows(context.archive))[photo.checksum]).toEqual(
        studioRows[photo.checksum]
      )
      expect(await context.usage()).toMatchObject({ corrections: [] })
      expect(
        await outcome(
          api.documents.moveMany({
            params: { workspaceId: context.studio },
            body: { documentIds: [], workspaceId: context.archive, folderId: null }
          })
        )
      ).toMatchObject({ status: 400 })
    } finally {
      await context.runtime.close()
    }
  })
})
