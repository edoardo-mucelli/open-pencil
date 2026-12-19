import { describe, expect, test } from 'bun:test'

import { outcome } from '#cloud-tests/helpers/contract'
import { moveApp, people } from '#cloud-tests/helpers/move'

type Context = Awaited<ReturnType<typeof moveApp>>

/** The names of the workspace's documents that are in Trash, in order. */
async function trashed(context: Context, workspaceId: string) {
  return (
    await context.runtime.database
      .selectFrom('document')
      .select('name')
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is not', null)
      .orderBy('name')
      .execute()
  ).map((row) => row.name)
}

describe('trashing a folder', () => {
  test('puts the live documents under it in Trash, and no others', async () => {
    const context = await moveApp()
    try {
      for (const name of [
        'Prodotto / Archivio / Summary',
        'Prodotto / Roadmap',
        'Prodotto',
        'Produzione / Plan',
        'Pro / Other'
      ]) {
        await context.create(name)
      }
      const already = await context.create('Prodotto / Gone')
      await context.api.documents.remove({ params: { documentId: already } })
      await context.create('Prodotto / Elsewhere', context.archive)
      const deletedAt = async () =>
        (
          await context.runtime.database
            .selectFrom('document')
            .select('deletedAt')
            .where('id', '=', already)
            .executeTakeFirstOrThrow()
        ).deletedAt
      const firstDeletion = await deletedAt()

      const result = await context.api.documents.trashFolder({
        params: { workspaceId: context.studio },
        body: { path: ['Prodotto'] }
      })

      expect(result).toEqual({ count: 2 })
      expect(await trashed(context, context.studio)).toEqual([
        'Prodotto / Archivio / Summary',
        'Prodotto / Gone',
        'Prodotto / Roadmap'
      ])
      expect(await trashed(context, context.archive)).toEqual([])
      // One already in Trash keeps its time, and the rest show in Trash as any deleted document.
      expect(await deletedAt()).toEqual(firstDeletion)
      expect(
        (await context.api.documents.listTrash()).documents.map((entry) => entry.name).toSorted()
      ).toEqual(['Prodotto / Archivio / Summary', 'Prodotto / Gone', 'Prodotto / Roadmap'])
      expect(
        await context.api.documents.trashFolder({
          params: { workspaceId: context.studio },
          body: { path: ['Nothing'] }
        })
      ).toEqual({ count: 0 })
    } finally {
      await context.runtime.close()
    }
  })

  test('trashes all of it or none, by what the person may delete', async () => {
    const context = await moveApp()
    try {
      await context.join('bob', context.studio, 'editor')
      context.as('bob')
      await context.create('Shared / Bobs')
      context.as('alice')
      await context.create('Shared / Alices')
      // Bob, made a viewer, may still delete the document he made but not Alice's.
      await context.runtime.database
        .updateTable('workspaceMember')
        .set({ role: 'viewer' })
        .where('workspaceId', '=', context.studio)
        .where('userId', '=', people.bob.userId)
        .execute()

      context.as('bob')
      expect(
        await outcome(
          context.api.documents.trashFolder({
            params: { workspaceId: context.studio },
            body: { path: ['Shared'] }
          })
        )
      ).toEqual({ status: 403, code: 'folder_not_trashable' })
      expect(await trashed(context, context.studio)).toEqual([])

      // A stranger to the workspace learns nothing of it.
      context.as('carol')
      expect(
        await outcome(
          context.api.documents.trashFolder({
            params: { workspaceId: context.studio },
            body: { path: ['Shared'] }
          })
        )
      ).toEqual({ status: 404, code: 'not_found' })

      context.as('alice')
      expect(
        await context.api.documents.trashFolder({
          params: { workspaceId: context.studio },
          body: { path: ['Shared'] }
        })
      ).toEqual({ count: 2 })
      expect(await trashed(context, context.studio)).toEqual(['Shared / Alices', 'Shared / Bobs'])
    } finally {
      await context.runtime.close()
    }
  })
})
