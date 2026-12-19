import { describe, expect, test } from 'bun:test'

import { moveApp } from '#cloud-tests/helpers/move'
import { createQueryRecorder } from '#cloud-tests/helpers/queries'

const lockOf = (workspaceId: string) => `document-folders:${workspaceId}`

describe('changes to the folders of a workspace', () => {
  // PGlite serves one connection, so two transactions cannot be made to meet; what keeps them from
  // clashing is the order they lock in, which the statements of each show.
  test('take the workspace folder lock first, before holding or writing anything', async () => {
    const recorder = createQueryRecorder()
    const context = await moveApp({ plugins: [recorder.plugin] })
    try {
      const { api, studio, archive } = context
      const product = await context.folder('Product')
      const roadmap = await context.folder('Roadmap', product)
      const ideas = await context.folder('Ideas')
      const shipped = await context.folder('Shipped')
      const clients = await context.folder('Clients', null, archive)
      const plan = await context.create('Plan')
      const poster = await context.create('Poster')
      const flyer = await context.create('Flyer')
      const old = await context.create('Old')
      await context.move(old, studio, roadmap)
      await api.documents.trashFolder({ params: { folderId: roadmap } })

      /**
       * The folder locks a call took, which came before any other lock, row it held, or row it
       * wrote, such as the storage allowance of a move.
       */
      async function locksOf(call: () => Promise<unknown>): Promise<string[]> {
        recorder.clear()
        await call()
        const first = recorder.events.find((event) => event.kind !== 'read')
        expect(first?.kind).toBe('lock')
        const locks = recorder.events.flatMap((event) => (event.kind === 'lock' ? [event.key] : []))
        const folders = locks.filter((key) => key.startsWith('document-folders:'))
        expect(locks.slice(0, folders.length)).toEqual(folders)
        return folders
      }
      const own = [lockOf(studio)]
      // A change that spans two workspaces locks both, in the order of their IDs.
      const both = [studio, archive].toSorted().map(lockOf)

      expect(
        await locksOf(() =>
          api.documents.createFolder({
            params: { workspaceId: studio },
            body: { name: 'Q1', parentId: null }
          })
        )
      ).toEqual(own)
      expect(
        await locksOf(() =>
          api.documents.renameFolder({ params: { folderId: ideas }, body: { name: 'Ideas 2' } })
        )
      ).toEqual(own)
      expect(
        await locksOf(() =>
          api.documents.moveFolder({
            params: { folderId: product },
            body: { workspaceId: studio, parentId: ideas }
          })
        )
      ).toEqual(own)
      expect(
        await locksOf(() =>
          api.documents.moveMany({
            params: { workspaceId: studio },
            body: { documentIds: [plan, poster], workspaceId: studio, folderId: product }
          })
        )
      ).toEqual(own)
      expect(await locksOf(() => context.move(plan, studio, ideas))).toEqual(own)
      // Restoring a document brings its folders back from Trash.
      expect(await locksOf(() => api.documents.restore({ params: { documentId: old } }))).toEqual(
        own
      )
      expect(
        await locksOf(() => api.documents.trashFolder({ params: { folderId: ideas } }))
      ).toEqual(own)
      expect(
        await locksOf(() =>
          api.documents.moveFolder({
            params: { folderId: shipped },
            body: { workspaceId: archive, parentId: clients }
          })
        )
      ).toEqual(both)
      expect(await locksOf(() => context.move(flyer, archive, clients))).toEqual(both)
      // Whichever way it goes, so that two moves in opposite directions meet at the same lock.
      expect(await locksOf(() => context.move(flyer, studio, null))).toEqual(both)
    } finally {
      await context.runtime.close()
    }
  })
})
