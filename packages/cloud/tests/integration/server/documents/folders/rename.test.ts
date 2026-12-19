import { describe, expect, test } from 'bun:test'

import { outcome } from '#cloud-tests/helpers/contract'
import { moveApp } from '#cloud-tests/helpers/move'

type Context = Awaited<ReturnType<typeof moveApp>>

/** The names of the workspace's documents, in Trash too, in order. */
async function names(context: Context, workspaceId: string, trashed?: boolean) {
  let query = context.runtime.database
    .selectFrom('document')
    .select('name')
    .where('workspaceId', '=', workspaceId)
    .orderBy('name')
  if (trashed !== undefined) query = query.where('deletedAt', trashed ? 'is not' : 'is', null)
  return (await query.execute()).map((row) => row.name)
}

describe('renaming a document', () => {
  test('changes only its name, for whoever may edit it', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Draft')
      await context.save(documentId)
      const before = (await context.api.documents.summary({ params: { documentId } })).document
      const revisions = await context.runtime.database
        .selectFrom('documentRevision')
        .select('id')
        .where('documentId', '=', documentId)
        .execute()

      await context.api.documents.update({
        params: { documentId },
        body: { name: '  Prodotto / Archivio / Final  ' }
      })

      const after = (await context.api.documents.summary({ params: { documentId } })).document
      expect(after).toEqual({ ...before, name: 'Prodotto / Archivio / Final' })
      expect(
        await context.runtime.database
          .selectFrom('documentRevision')
          .select('id')
          .where('documentId', '=', documentId)
          .execute()
      ).toEqual(revisions)

      await context.join('bob', context.studio, 'editor')
      context.as('bob')
      expect(
        await outcome(
          context.api.documents.update({ params: { documentId }, body: { name: 'By Bob' } })
        )
      ).toBe('ok')
      expect(await names(context, context.studio)).toEqual(['By Bob'])
    } finally {
      await context.runtime.close()
    }
  })

  test('is refused for a viewer, and for a name that is empty or too long', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Draft')
      await context.join('carol', context.studio, 'viewer')
      context.as('carol')
      expect(
        await outcome(
          context.api.documents.update({ params: { documentId }, body: { name: 'Nope' } })
        )
      ).toEqual({ status: 403, code: 'forbidden' })

      context.as('alice')
      for (const name of ['   ', '', 'x'.repeat(256)]) {
        expect(
          await outcome(context.api.documents.update({ params: { documentId }, body: { name } }))
        ).toEqual({ status: 400, code: 'invalid_request' })
      }
      expect(await names(context, context.studio)).toEqual(['Draft'])
    } finally {
      await context.runtime.close()
    }
  })
})

describe('moving a document with a name', () => {
  test('takes the name in the target workspace', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Poster')
      await context.save(documentId)

      const moved = await context.api.documents.move({
        params: { documentId },
        body: { workspaceId: context.archive, name: 'Old / Poster' }
      })

      expect(moved.document).toMatchObject({ workspaceId: context.archive, name: 'Old / Poster' })
      expect(await names(context, context.archive)).toEqual(['Old / Poster'])
      expect(await context.usage()).toMatchObject({ corrections: [] })
    } finally {
      await context.runtime.close()
    }
  })

  test('leaves the name as it was when the move is refused', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Poster')
      // An upload not yet committed keeps the document where it is.
      await context.api.documents.createUpload({
        params: { documentId },
        body: {
          baseRevisionId: null,
          byteSize: 100,
          checksum: `${'a'.repeat(43)}=`,
          contentType: 'application/octet-stream'
        }
      })
      expect(
        await outcome(
          context.api.documents.move({
            params: { documentId },
            body: { workspaceId: context.archive, name: 'Old / Poster' }
          })
        )
      ).toEqual({ status: 409, code: 'document_not_movable' })
      expect(await names(context, context.studio)).toEqual(['Poster'])

      // An editor may rename but not take a document out of its workspace.
      await context.join('bob', context.studio, 'editor')
      await context.join('bob', context.archive, 'editor')
      context.as('bob')
      expect(
        await outcome(
          context.api.documents.move({
            params: { documentId },
            body: { workspaceId: context.archive, name: 'By Bob' }
          })
        )
      ).toEqual({ status: 403, code: 'forbidden' })
      expect(await names(context, context.studio)).toEqual(['Poster'])
    } finally {
      await context.runtime.close()
    }
  })

  test('inside the workspace it is in is a rename, with no image or quota work', async () => {
    const context = await moveApp()
    try {
      const documentId = await context.create('Poster')
      await context.save(documentId)
      const writes = context.writes.length
      const usage = await context.usage()

      const moved = await context.api.documents.move({
        params: { documentId },
        body: { workspaceId: context.studio, name: 'Old / Poster' }
      })

      expect(moved.document).toMatchObject({ workspaceId: context.studio, name: 'Old / Poster' })
      expect(context.writes).toHaveLength(writes)
      expect(await context.usage()).toEqual(usage)
      // The same name in the same workspace moves nothing.
      expect(
        await outcome(
          context.api.documents.move({
            params: { documentId },
            body: { workspaceId: context.studio, name: 'Old / Poster' }
          })
        )
      ).toEqual({ status: 409, code: 'document_not_movable' })
      expect(
        await outcome(
          context.api.documents.move({
            params: { documentId },
            body: { workspaceId: context.studio }
          })
        )
      ).toEqual({ status: 409, code: 'document_not_movable' })

      // Whoever may edit may rename, an administrator or not; a viewer may not.
      await context.join('bob', context.studio, 'editor')
      await context.join('carol', context.studio, 'viewer')
      context.as('bob')
      expect(
        await outcome(
          context.api.documents.move({
            params: { documentId },
            body: { workspaceId: context.studio, name: 'Bobs / Poster' }
          })
        )
      ).toBe('ok')
      context.as('carol')
      expect(
        await outcome(
          context.api.documents.move({
            params: { documentId },
            body: { workspaceId: context.studio, name: 'Carols / Poster' }
          })
        )
      ).toEqual({ status: 403, code: 'forbidden' })
      expect(await names(context, context.studio)).toEqual(['Bobs / Poster'])
    } finally {
      await context.runtime.close()
    }
  })
})

describe('renaming a folder', () => {
  async function folderApp() {
    const context = await moveApp()
    const live = [
      'Prodotto / Archivio / Course summary',
      'Prodotto / Archivio / Deep / Notes',
      'Prodotto / Roadmap',
      'Prodotto',
      'Pro / Other',
      'Produzione / Plan',
      'Archivio / Loose'
    ]
    for (const name of live) await context.create(name)
    const trashed = await context.create('Prodotto / Archivio / Old')
    await context.api.documents.remove({ params: { documentId: trashed } })
    await context.create('Prodotto / Elsewhere', context.archive)
    return context
  }

  test('renames the segment in nested names, in Trash too, and counts them', async () => {
    const context = await folderApp()
    try {
      const result = await context.api.documents.renameFolder({
        params: { workspaceId: context.studio },
        body: { path: ['Prodotto'], name: 'Product' }
      })

      expect(result).toEqual({ count: 4 })
      expect(await names(context, context.studio)).toEqual(
        [
          'Archivio / Loose',
          'Pro / Other',
          'Produzione / Plan',
          'Prodotto',
          'Product / Archivio / Course summary',
          'Product / Archivio / Deep / Notes',
          'Product / Archivio / Old',
          'Product / Roadmap'
        ].toSorted()
      )
      expect(await names(context, context.studio, true)).toEqual(['Product / Archivio / Old'])
      // Another workspace keeps its own folders.
      expect(await names(context, context.archive)).toEqual(['Prodotto / Elsewhere'])
    } finally {
      await context.runtime.close()
    }
  })

  test('renames a subfolder by its whole path', async () => {
    const context = await folderApp()
    try {
      const result = await context.api.documents.renameFolder({
        params: { workspaceId: context.studio },
        body: { path: ['Prodotto', 'Archivio'], name: 'Old' }
      })

      expect(result).toEqual({ count: 3 })
      const renamed = await names(context, context.studio)
      expect(renamed).toContain('Prodotto / Old / Deep / Notes')
      expect(renamed).toContain('Prodotto / Old / Course summary')
      expect(renamed).toContain('Prodotto / Roadmap')
      expect(renamed).toContain('Archivio / Loose')
    } finally {
      await context.runtime.close()
    }
  })

  test('does not match a partial segment', async () => {
    const context = await folderApp()
    try {
      const before = await names(context, context.studio)

      expect(
        await context.api.documents.renameFolder({
          params: { workspaceId: context.studio },
          body: { path: ['Pro'], name: 'Q' }
        })
      ).toEqual({ count: 1 })
      expect(await names(context, context.studio)).toEqual(
        before.map((name) => (name === 'Pro / Other' ? 'Q / Other' : name)).toSorted()
      )
      // A name that is the last part of a document name is not a folder above it.
      expect(
        await context.api.documents.renameFolder({
          params: { workspaceId: context.studio },
          body: { path: ['Plan'], name: 'X' }
        })
      ).toEqual({ count: 0 })
    } finally {
      await context.runtime.close()
    }
  })

  test('is refused for a viewer, a stranger, a separator, and a name left too long', async () => {
    const context = await folderApp()
    try {
      const before = await names(context, context.studio)
      const rename = (name: string, path = ['Prodotto']) =>
        outcome(
          context.api.documents.renameFolder({
            params: { workspaceId: context.studio },
            body: { path, name }
          })
        )
      expect(await rename('A / B')).toEqual({ status: 400, code: 'invalid_request' })
      expect(await rename('  ')).toEqual({ status: 400, code: 'invalid_request' })
      expect(await rename('X', ['A / B'])).toEqual({ status: 400, code: 'invalid_request' })
      expect(await rename('x'.repeat(250))).toEqual({ status: 400, code: 'invalid_request' })
      expect(await names(context, context.studio)).toEqual(before)

      await context.join('carol', context.studio, 'viewer')
      context.as('carol')
      expect(await rename('Product')).toEqual({ status: 403, code: 'forbidden' })
      context.as('bob')
      expect(await rename('Product')).toEqual({ status: 404, code: 'not_found' })
      expect(await names(context, context.studio)).toEqual(before)
    } finally {
      await context.runtime.close()
    }
  })
})
