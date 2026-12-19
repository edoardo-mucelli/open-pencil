import { describe, expect, test } from 'bun:test'

import { outcome } from '#cloud-tests/helpers/contract'
import { moveApp, people } from '#cloud-tests/helpers/move'

type Context = Awaited<ReturnType<typeof moveApp>>

/** The workspace's live folders as `name (parent name)`, in the order the API lists them. */
async function listed(context: Context, workspaceId = context.studio) {
  const { folders } = await context.api.documents.listFolders({ params: { workspaceId } })
  const names = new Map(folders.map((folder) => [folder.id, folder.name]))
  return folders.map((folder) =>
    folder.parentId === null ? folder.name : `${folder.name} (${names.get(folder.parentId)})`
  )
}

describe('folders of a workspace', () => {
  test('are made, renamed, and listed, a slash being part of a name', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const created = await context.api.documents.createFolder({
        params: { workspaceId: context.studio },
        body: { name: '  Q1 / Q2  ', parentId: product }
      })
      expect(created.folder).toMatchObject({ name: 'Q1 / Q2', parentId: product })
      const renamed = await context.api.documents.renameFolder({
        params: { folderId: product },
        body: { name: 'Products' }
      })
      expect(renamed.folder).toMatchObject({ id: product, name: 'Products', parentId: null })
      expect(await listed(context)).toEqual(['Products', 'Q1 / Q2 (Products)'])
      // Another workspace lists its own.
      expect(await listed(context, context.archive)).toEqual([])
      expect(
        await outcome(
          context.api.documents.createFolder({
            params: { workspaceId: context.studio },
            body: { name: '   ', parentId: null }
          })
        )
      ).toMatchObject({ status: 400 })
      // A parent from another workspace, or none at all, is nowhere to be found.
      const elsewhere = await context.folder('Elsewhere', null, context.archive)
      for (const parentId of [elsewhere, crypto.randomUUID()]) {
        expect(
          await outcome(
            context.api.documents.createFolder({
              params: { workspaceId: context.studio },
              body: { name: 'Child', parentId }
            })
          )
        ).toEqual({ status: 404, code: 'not_found' })
      }
    } finally {
      await context.runtime.close()
    }
  })

  test('never share a name with a live folder beside them, whatever its case', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const archive = await context.folder('Archive')
      const create = (name: string, parentId: string | null) =>
        outcome(
          context.api.documents.createFolder({
            params: { workspaceId: context.studio },
            body: { name, parentId }
          })
        )
      expect(await create('product', null)).toEqual({ status: 409, code: 'folder_name_taken' })
      // The database holds to it too, for a write that skips the check.
      await expect(
        context.runtime.database
          .insertInto('documentFolder')
          .values({ id: crypto.randomUUID(), workspaceId: context.studio, name: 'PRODUCT' })
          .execute()
      ).rejects.toMatchObject({
        code: '23505',
        constraint: 'document_folder_workspace_id_parent_id_name_key'
      })
      // Inside another folder, or in another workspace, the name is free.
      expect(await create('Product', product)).toBe('ok')
      expect(await context.folder('Product', null, context.archive)).toBeString()
      expect(
        await outcome(
          context.api.documents.renameFolder({
            params: { folderId: archive },
            body: { name: 'PRODUCT' }
          })
        )
      ).toEqual({ status: 409, code: 'folder_name_taken' })
      // Its own name in another case is no clash.
      expect(
        (
          await context.api.documents.renameFolder({
            params: { folderId: product },
            body: { name: 'PRODUCT' }
          })
        ).folder.name
      ).toBe('PRODUCT')
      // A folder in Trash leaves its name free.
      await context.api.documents.trashFolder({ params: { folderId: archive } })
      expect(await create('archive', null)).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })

  test('move inside their workspace, never into themselves or where they are', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const drafts = await context.folder('Drafts', roadmap)
      const archive = await context.folder('Archive')
      await context.folder('Roadmap', archive)
      const move = (folderId: string, parentId: string | null) =>
        outcome(
          context.api.documents.moveFolder({
            params: { folderId },
            body: { workspaceId: context.studio, parentId }
          })
        )
      const invalid = { status: 409, code: 'folder_move_invalid' }
      expect(await move(product, product)).toEqual(invalid)
      expect(await move(product, drafts)).toEqual(invalid)
      expect(await move(roadmap, product)).toEqual(invalid)
      expect(await move(product, null)).toEqual(invalid)
      expect(await move(roadmap, archive)).toEqual({ status: 409, code: 'folder_name_taken' })
      expect(await move(drafts, archive)).toBe('ok')
      expect(await move(roadmap, null)).toBe('ok')
      expect((await listed(context)).toSorted()).toEqual(
        ['Archive', 'Drafts (Archive)', 'Product', 'Roadmap', 'Roadmap (Archive)'].toSorted()
      )
    } finally {
      await context.runtime.close()
    }
  })

  test('take documents of their workspace, for whoever may edit them', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const poster = await context.create('Poster')
      const flyer = await context.create('Flyer')
      const before = (await context.api.documents.summary({ params: { documentId: poster } }))
        .document
      const moved = await context.move(poster, context.studio, product)
      // Only its folder changes: its last change and its room stay.
      expect(moved.document).toEqual({ ...before, folderId: product })
      expect(await context.place(poster)).toMatchObject({ folderId: product, epoch: 0 })
      const many = await context.api.documents.moveMany({
        params: { workspaceId: context.studio },
        body: { documentIds: [poster, flyer], workspaceId: context.studio, folderId: null }
      })
      expect(many.documents.map((document) => document.folderId)).toEqual([null, null])
      // A folder of another workspace is not one to put it in.
      const elsewhere = await context.folder('Elsewhere', null, context.archive)
      expect(await outcome(context.move(poster, context.studio, elsewhere))).toEqual({
        status: 404,
        code: 'not_found'
      })
      // A viewer may not; an editor may, a document made by someone else too.
      await context.join('bob', context.studio, 'viewer')
      await context.join('carol', context.studio, 'editor')
      context.as('bob')
      expect(await outcome(context.move(poster, context.studio, product))).toEqual({
        status: 403,
        code: 'forbidden'
      })
      context.as('carol')
      expect(await outcome(context.move(poster, context.studio, product))).toBe('ok')
      expect(await context.place(poster)).toMatchObject({ folderId: product })
    } finally {
      await context.runtime.close()
    }
  })

  test('stay the workspace’s own: a guest and a grant holder are told of none', async () => {
    const context = await moveApp()
    try {
      const { api } = context
      const product = await context.folder('Product')
      const poster = await context.create('Poster')
      await context.save(poster)
      await context.move(poster, context.studio, product)
      expect(
        (await api.documents.summary({ params: { documentId: poster } })).document
      ).toMatchObject({ folderId: product })

      const share = await api.sharing.createShare({
        params: { documentId: poster },
        body: { permission: 'view' }
      })
      const guest = await api.publicSharing.document({
        params: { shareId: share.share.id },
        body: { secret: share.secret }
      })
      expect(guest.document.document).toMatchObject({ id: poster, folderId: null })

      await context.runtime.database
        .insertInto('documentGrant')
        .values({
          id: crypto.randomUUID(),
          documentId: poster,
          userId: people.bob.userId,
          permission: 'view',
          createdBy: people.alice.userId
        })
        .execute()
      context.as('bob')
      const { documents } = await api.documents.listShared()
      expect(documents).toHaveLength(1)
      expect(documents[0]).toMatchObject({ id: poster, folderId: null })
    } finally {
      await context.runtime.close()
    }
  })

  test('are changed by whoever may create documents in their workspace', async () => {
    const context = await moveApp()
    try {
      const product = await context.folder('Product')
      const empty = await context.folder('Empty')
      const poster = await context.create('Poster')
      await context.move(poster, context.studio, product)
      await context.join('bob', context.studio, 'viewer')
      await context.join('carol', context.studio, 'editor')
      const trash = () => context.api.documents.trashFolder({ params: { folderId: product } })
      const trashEmpty = () => context.api.documents.trashFolder({ params: { folderId: empty } })
      const changes = {
        create: () =>
          context.api.documents.createFolder({
            params: { workspaceId: context.studio },
            body: { name: 'New', parentId: null }
          }),
        rename: () =>
          context.api.documents.renameFolder({
            params: { folderId: product },
            body: { name: 'Renamed' }
          }),
        move: () =>
          context.api.documents.moveFolder({
            params: { folderId: product },
            body: { workspaceId: context.studio, parentId: null }
          })
      }
      // A viewer lists them and changes none, Trash included, whatever the folder holds: it is
      // folder management, so even an empty folder stays.
      context.as('bob')
      expect(await listed(context)).toEqual(['Empty', 'Product'])
      for (const call of [...Object.values(changes), trash, trashEmpty]) {
        expect(await outcome(call())).toEqual({ status: 403, code: 'forbidden' })
      }
      expect(await listed(context)).toEqual(['Empty', 'Product'])
      // Someone outside the workspace learns nothing of them.
      await context.runtime.database
        .deleteFrom('workspaceMember')
        .where('workspaceId', '=', context.studio)
        .where('userId', '=', people.bob.userId)
        .execute()
      expect(
        await outcome(
          context.api.documents.listFolders({ params: { workspaceId: context.studio } })
        )
      ).toEqual({ status: 404, code: 'not_found' })
      for (const call of [...Object.values(changes), trash, trashEmpty]) {
        expect(await outcome(call())).toEqual({ status: 404, code: 'not_found' })
      }
      // An editor makes, renames, and moves them, and puts them in Trash with the documents inside.
      context.as('carol')
      expect(await outcome(changes.create())).toBe('ok')
      expect(await outcome(changes.rename())).toBe('ok')
      expect(await outcome(trashEmpty())).toBe('ok')
      expect(await outcome(trash())).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })
})
