import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { useCloudTrashMany } from '@/app/cloud/documents/trash'
import type { StorageDocument } from '@/app/integrations/storage'
import { recentDocuments } from '@/app/recent-files'
import { createMemoryLocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import { createMemoryOutbox, resetOutboxForTests } from '@/app/storage/sync'

const location = { providerId: 'openpencil-cloud', profileId: 'official', containerId: 'design' }
const poster: StorageDocument = {
  id: 'poster',
  name: 'Poster',
  updatedAt: '2026-10-01T00:00:00.000Z'
}
const flyer: StorageDocument = { ...poster, id: 'flyer', name: 'Flyer' }

let recentBefore: typeof recentDocuments.value

beforeEach(() => {
  // Recent files live in shared storage; each test leaves them as it found them.
  recentBefore = recentDocuments.value
  recentDocuments.value = []
  resetLocalCanvasStoreForTests(createMemoryLocalCanvasStore())
  resetOutboxForTests(createMemoryOutbox())
})

afterEach(() => {
  recentDocuments.value = recentBefore
  resetLocalCanvasStoreForTests()
  resetOutboxForTests()
})

describe('moving several documents to Trash', () => {
  function dialog(known: StorageDocument[]) {
    const trashed: string[][] = []
    const trash = useCloudTrashMany({
      location: () => location,
      find: (id) => known.find((document) => document.id === id),
      trashed: ({ ids }) => void trashed.push(ids)
    })
    return { trash, trashed }
  }

  test('keeps the state the dialog showed as it closes, and the next request starts ready', async () => {
    const { trash, trashed } = dialog([poster])
    trash.request([poster])
    await trash.confirm()

    expect(trashed).toEqual([['poster']])
    expect(trash.open.value).toBe(false)
    // Drawn as working while it animates out, not as a question that can be asked again.
    expect(trash.state.value).toEqual({ kind: 'working' })

    trash.request([flyer])
    expect(trash.state.value).toEqual({ kind: 'ready' })
  })

  test('stays open with the documents that did not go, and tries only those again', async () => {
    const { trash, trashed } = dialog([poster])
    trash.request([poster, flyer])
    await trash.confirm()

    expect(trashed).toEqual([['poster']])
    expect(trash.open.value).toBe(true)
    expect(trash.target.value.map((document) => document.id)).toEqual(['flyer'])
    expect(trash.state.value).toMatchObject({ kind: 'partial' })
  })
})
