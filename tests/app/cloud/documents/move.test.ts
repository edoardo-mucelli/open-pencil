import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { CloudAPIError } from '@open-pencil/cloud/client'
import type { DocumentSummary } from '@open-pencil/cloud/contract'

import {
  MOVE_FAILURE_MESSAGES,
  moveCloudDocument,
  moveDestinations,
  moveFailureOf,
  readWorkspaceFolders
} from '@/app/cloud/documents/move'
import { createMemoryLocalCanvasStore, type LocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import { saveDestinationKey, type SaveDestination } from '@/app/storage/save-to/model'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

const PROVIDER = 'openpencil-cloud'
const SERVER = 'official'

function workspace(
  id: string,
  role: SaveDestination['role'],
  extra: Partial<SaveDestination> = {}
): SaveDestination {
  const location = { providerId: PROVIDER, profileId: SERVER, containerId: id }
  return {
    key: saveDestinationKey(location),
    location,
    label: id,
    kind: 'workspace',
    place: { id: SERVER, label: 'cloud.example.com' },
    role,
    ...extra
  }
}

describe('where a Cloud document may move to', () => {
  test('lists the workspaces where the person edits or administers, the document’s own too', () => {
    const choices = moveDestinations([
      workspace('source', 'admin'),
      workspace('design', 'editor'),
      workspace('brand', 'viewer'),
      workspace('personal', 'admin')
    ])
    expect(choices.map((choice) => choice.label)).toEqual(['source', 'design', 'personal'])
  })

  test('leaves out the community gallery and anything that is not a workspace', () => {
    const bucket: SaveDestination = {
      key: 's3',
      location: { providerId: 's3-compatible' },
      label: 'bucket',
      kind: 'bucket',
      place: null
    }
    const choices = moveDestinations([
      workspace('gallery', 'admin', { public: true }),
      bucket,
      workspace('design', 'editor')
    ])
    expect(choices.map((choice) => choice.label)).toEqual(['design'])
  })
})

describe('why a move failed', () => {
  const refusal = (status: number, code?: string) => new CloudAPIError('refused', status, code)

  test('tells the server’s refusals apart', () => {
    expect(moveFailureOf(refusal(409, 'document_not_movable'))).toBe('not-movable')
    expect(moveFailureOf(refusal(409, 'storage_quota_exceeded'))).toBe('quota')
    expect(moveFailureOf(refusal(403, 'forbidden'))).toBe('forbidden')
  })

  test('anything else is unavailable, a missing document included', () => {
    expect(moveFailureOf(refusal(404, 'not_found'))).toBe('unavailable')
    expect(moveFailureOf(refusal(500))).toBe('unavailable')
    expect(moveFailureOf(new TypeError('Failed to fetch'))).toBe('unavailable')
  })

  test('every failure has a message', () => {
    expect(Object.keys(MOVE_FAILURE_MESSAGES).toSorted()).toEqual(
      ['forbidden', 'not-movable', 'quota', 'unavailable'].toSorted()
    )
  })
})

describe('moving a Cloud document', () => {
  // The move reads nothing from the summary the server answers.
  const movedSummary = {} as DocumentSummary
  const from = { providerId: PROVIDER, profileId: SERVER, containerId: 'source' }
  const to = workspace('design', 'editor')
  let store: LocalCanvasStore

  beforeEach(() => {
    store = createMemoryLocalCanvasStore()
    resetLocalCanvasStoreForTests(store)
  })
  afterEach(() => resetLocalCanvasStoreForTests())

  test('asks the server, then points this device’s copy at the new workspace', async () => {
    await store.writeCanvas({
      id: 'poster',
      ...from,
      name: 'Poster',
      figBytes: new Uint8Array([1]),
      syncStatus: 'synced'
    })
    const asked: [string, string, string | undefined][] = []
    const events: string[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId ?? ''))
    const result = await moveCloudDocument({
      client: {
        moveDocument: async (documentId, workspaceId, options) => {
          asked.push([documentId, workspaceId, options?.name])
          return movedSummary
        }
      },
      documentId: 'poster',
      from,
      to,
      name: 'Archive / Poster'
    })
    stop()
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['poster', 'design', 'Archive / Poster']])
    const copy = await store.getMeta('poster')
    expect(copy?.containerId).toBe('design')
    expect(copy?.name).toBe('Archive / Poster')
    expect(events).toEqual(['source', 'design'])
  })

  test('into another folder of its own workspace it is a rename of the copy too', async () => {
    await store.writeCanvas({
      id: 'poster',
      ...from,
      name: 'Poster',
      figBytes: new Uint8Array([1]),
      syncStatus: 'synced'
    })
    const events: string[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId ?? ''))
    const result = await moveCloudDocument({
      client: { moveDocument: async () => movedSummary },
      documentId: 'poster',
      from,
      to: workspace('source', 'editor'),
      name: 'Archive / Poster'
    })
    stop()
    expect(result).toEqual({ ok: true })
    const copy = await store.getMeta('poster')
    expect(copy?.containerId).toBe('source')
    expect(copy?.name).toBe('Archive / Poster')
    expect(events).toEqual(['source'])
  })

  test('a refused move leaves the copy where it was', async () => {
    await store.writeCanvas({
      id: 'poster',
      ...from,
      name: 'Poster',
      figBytes: new Uint8Array([1]),
      syncStatus: 'synced'
    })
    const result = await moveCloudDocument({
      client: {
        moveDocument: async () => {
          throw new CloudAPIError('Forbidden', 403, 'forbidden')
        }
      },
      documentId: 'poster',
      from,
      to,
      name: 'Poster'
    })
    expect(result).toEqual({ ok: false, failure: 'forbidden' })
    const copy = await store.getMeta('poster')
    expect(copy?.containerId).toBe('source')
    expect(copy?.name).toBe('Poster')
  })

  test('says why the server refused', async () => {
    const result = await moveCloudDocument({
      client: {
        moveDocument: async () => {
          throw new CloudAPIError('Not movable', 409, 'document_not_movable')
        }
      },
      documentId: 'poster',
      from,
      to,
      name: 'Poster'
    })
    expect(result).toEqual({ ok: false, failure: 'not-movable' })
  })

  test('without a signed-in client nothing is asked', async () => {
    expect(
      await moveCloudDocument({ client: null, documentId: 'poster', from, to, name: 'Poster' })
    ).toEqual({ ok: false, failure: 'unavailable' })
  })
})

describe('reading a workspace’s folders for the move dialog', () => {
  test('takes the names of its documents', async () => {
    const listing = await readWorkspaceFolders(
      {
        listDocuments: async (workspaceId) => {
          expect(workspaceId).toBe('design')
          return [{ name: 'Product / Roadmap' }, { name: 'Loose' }] as DocumentSummary[]
        }
      },
      'design'
    )
    expect(listing).toEqual({
      state: 'ready',
      names: ['Product / Roadmap', 'Loose'],
      empty: []
    })
  })

  test('fails when the server cannot list, or no one is signed in', async () => {
    const refusing = {
      listDocuments: async (): Promise<DocumentSummary[]> => {
        throw new TypeError('Failed to fetch')
      }
    }
    expect(await readWorkspaceFolders(refusing, 'design')).toEqual({ state: 'failed' })
    expect(await readWorkspaceFolders(null, 'design')).toEqual({ state: 'failed' })
  })
})
