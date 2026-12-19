import { describe, expect, test } from 'bun:test'

import { moveApp, people, photo } from '#cloud-tests/helpers/move'
import { createQueryRecorder } from '#cloud-tests/helpers/queries'

/**
 * More folders and documents than one statement may name, which is 500. The images they use
 * add one list that is no limit of this test: what the moving documents exclude, which a
 * statement cannot split.
 */
const MANY = 501

describe('a folder of many folders and documents', () => {
  test('moves and goes to Trash with no statement naming more than a batch', async () => {
    const recorder = createQueryRecorder()
    const context = await moveApp({ plugins: [recorder.plugin] })
    try {
      const { api, studio, archive } = context
      const { database } = context.runtime
      const root = await context.folder('Big')
      const folders = Array.from({ length: MANY }, (_, index) => ({
        id: crypto.randomUUID(),
        workspaceId: studio,
        parentId: root,
        name: `Folder ${index}`
      }))
      await database.insertInto('documentFolder').values(folders).execute()
      // The last folder holds documents too, so the lists of both ever reach their second batch.
      const documents = Array.from({ length: MANY }, (_, index) => ({
        id: crypto.randomUUID(),
        workspaceId: studio,
        name: `Document ${index}`,
        kind: 'design' as const,
        createdBy: people.alice.userId,
        folderId: index % 2 === 0 ? root : (folders.at(-1)?.id ?? root)
      }))
      await database.insertInto('document').values(documents).execute()
      // One of them uses an image only the folder's documents use, which goes with them.
      const first = documents[0]
      if (!first) throw new Error('No document was made')
      await context.save(first.id, [photo])
      const photoRow = (await context.imageRows(studio))[photo.checksum]

      recorder.clear()
      await api.documents.moveFolder({
        params: { folderId: root },
        body: { workspaceId: archive, parentId: null }
      })
      expect(recorder.widest).toBeLessThanOrEqual(500)
      expect(await context.folderRows(archive)).toHaveProperty(root)
      expect(Object.keys(await context.folderRows(archive))).toHaveLength(MANY + 1)
      expect(Object.keys(await context.folderRows(studio))).toHaveLength(0)
      const moved = await database
        .selectFrom('document')
        .select('id')
        .where('workspaceId', '=', archive)
        .execute()
      expect(moved).toHaveLength(MANY)
      expect((await context.imageRows(archive))[photo.checksum]).toEqual(photoRow)
      expect(await context.imageRows(studio)).toEqual({})
      expect(await context.usage()).toMatchObject({ corrections: [] })

      recorder.clear()
      expect(await api.documents.trashFolder({ params: { folderId: root } })).toEqual({
        count: MANY
      })
      expect(recorder.widest).toBeLessThanOrEqual(500)
      expect(
        await database
          .selectFrom('document')
          .select('id')
          .where('workspaceId', '=', archive)
          .where('deletedAt', 'is', null)
          .execute()
      ).toEqual([])
      expect(
        Object.values(await context.folderRows(archive)).filter((folder) => !folder.trashed)
      ).toEqual([])
    } finally {
      await context.runtime.close()
    }
  })
})
