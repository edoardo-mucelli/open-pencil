import { describe, expect, test } from 'bun:test'

import { outcome } from '#cloud-tests/helpers/contract'
import { moveApp, people } from '#cloud-tests/helpers/move'

describe('a folder in Trash', () => {
  test('takes the folders below it and their live documents along, and no others', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const other = await context.folder('Other')
      const summary = await context.create('Summary')
      const plan = await context.create('Plan')
      const outside = await context.create('Outside')
      const already = await context.create('Already')
      await context.move(summary, context.studio, product)
      await context.move(plan, context.studio, roadmap)
      await context.move(outside, context.studio, other)
      await context.move(already, context.studio, roadmap)
      await api.documents.remove({ params: { documentId: already } })
      const deletedAt = async () =>
        (
          await context.runtime.database
            .selectFrom('document')
            .select('deletedAt')
            .where('id', '=', already)
            .executeTakeFirstOrThrow()
        ).deletedAt
      const firstDeletion = await deletedAt()

      expect(await api.documents.trashFolder({ params: { folderId: product } })).toEqual({
        count: 2
      })
      expect(await context.place(summary)).toMatchObject({ folderId: product, trashed: true })
      expect(await context.place(plan)).toMatchObject({ folderId: roadmap, trashed: true })
      expect(await context.place(outside)).toMatchObject({ folderId: other, trashed: false })
      // One in Trash already keeps its time.
      expect(await deletedAt()).toEqual(firstDeletion)
      expect(await context.folderRows(context.studio)).toMatchObject({
        [product]: { trashed: true },
        [roadmap]: { trashed: true },
        [other]: { trashed: false }
      })
      expect(
        (await api.documents.listFolders({ params: { workspaceId: context.studio } })).folders.map(
          (folder) => folder.id
        )
      ).toEqual([other])
      expect(
        (await api.documents.listTrash()).documents.map((entry) => entry.id).toSorted()
      ).toEqual([summary, plan, already].toSorted())
      // A folder in Trash takes nothing more.
      expect(await outcome(api.documents.trashFolder({ params: { folderId: product } }))).toEqual({
        status: 404,
        code: 'not_found'
      })
      expect(await outcome(context.move(outside, context.studio, roadmap))).toEqual({
        status: 404,
        code: 'not_found'
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('is folder management: a viewer never does it, even for a folder of their own documents', async () => {
    const context = await moveApp()
    try {
      await context.join('bob', context.studio, 'editor')
      const mine = await context.folder('Mine')
      const shared = await context.folder('Shared')
      context.as('bob')
      const bobs = await context.create('Bobs')
      await context.move(bobs, context.studio, mine)
      await context.move(await context.create('Also bobs'), context.studio, shared)
      context.as('alice')
      const alices = await context.create('Alices')
      await context.move(alices, context.studio, shared)
      // Bob, made a viewer, may still delete the documents he made.
      const setRole = (role: 'viewer' | 'editor') =>
        context.runtime.database
          .updateTable('workspaceMember')
          .set({ role })
          .where('workspaceId', '=', context.studio)
          .where('userId', '=', people.bob.userId)
          .execute()
      await setRole('viewer')

      context.as('bob')
      for (const folderId of [mine, shared]) {
        expect(await outcome(context.api.documents.trashFolder({ params: { folderId } }))).toEqual({
          status: 403,
          code: 'forbidden'
        })
      }
      expect(await context.place(bobs)).toMatchObject({ trashed: false })
      expect(await context.place(alices)).toMatchObject({ trashed: false })
      expect(await context.folderRows(context.studio)).toMatchObject({
        [mine]: { trashed: false },
        [shared]: { trashed: false }
      })

      // An editor may delete anyone's documents, so the folder goes with all of them.
      await setRole('editor')
      expect(await context.api.documents.trashFolder({ params: { folderId: shared } })).toEqual({
        count: 2
      })
      context.as('alice')
      expect(await context.api.documents.trashFolder({ params: { folderId: mine } })).toEqual({
        count: 1
      })
    } finally {
      await context.runtime.close()
    }
  })

  test('leaves a document an administrator took down at the top of its workspace', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const taken = await context.create('Taken')
      const plan = await context.create('Plan')
      await context.move(taken, context.studio, product)
      await context.move(plan, context.studio, product)
      await context.runtime.database
        .updateTable('document')
        .set({ disabledAt: new Date() })
        .where('id', '=', taken)
        .execute()

      expect(await context.api.documents.trashFolder({ params: { folderId: product } })).toEqual({
        count: 1
      })
      expect(await context.place(taken)).toMatchObject({ folderId: null, trashed: false })
      expect(await context.place(plan)).toMatchObject({ folderId: product, trashed: true })
    } finally {
      await context.runtime.close()
    }
  })

  test('comes back with a document restored from it, or gives way to a live folder of its name', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const drafts = await context.folder('Drafts', roadmap)
      const plan = await context.create('Plan')
      const sketch = await context.create('Sketch')
      await context.move(plan, context.studio, roadmap)
      await context.move(sketch, context.studio, drafts)
      await api.documents.trashFolder({ params: { folderId: product } })
      // Meanwhile a new Product folder is made where the old one was.
      const replacement = await context.folder('product')

      await api.documents.restore({ params: { documentId: plan } })

      // Roadmap comes back inside the live folder of the same name; Product stays in Trash.
      expect(await context.place(plan)).toMatchObject({ folderId: roadmap, trashed: false })
      expect(await context.folderRows(context.studio)).toMatchObject({
        [product]: { trashed: true },
        [roadmap]: { parentId: replacement, trashed: false },
        [drafts]: { trashed: true }
      })

      // A document whose folder came back already finds it, and its own folder follows.
      await api.documents.restore({ params: { documentId: sketch } })
      expect(await context.place(sketch)).toMatchObject({ folderId: drafts, trashed: false })
      expect(await context.folderRows(context.studio)).toMatchObject({
        [drafts]: { parentId: roadmap, trashed: false }
      })

      // A document deleted on its own goes back to its folder, which never left.
      const note = await context.create('Note')
      await context.move(note, context.studio, roadmap)
      await api.documents.remove({ params: { documentId: note } })
      await api.documents.restore({ params: { documentId: note } })
      expect(await context.place(note)).toMatchObject({ folderId: roadmap, trashed: false })
    } finally {
      await context.runtime.close()
    }
  })
})
