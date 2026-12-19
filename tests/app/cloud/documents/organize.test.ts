import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { CloudAPIError } from '@open-pencil/cloud/client'
import type { DocumentFolder } from '@open-pencil/cloud/contract'

import {
  ORGANIZE_FAILURE_MESSAGES,
  nameRequestValue,
  organizeFailureOf,
  renameCloudDocument,
  renameCloudFolder,
  trashCloudFolder
} from '@/app/cloud/documents/organize'
import { createMemoryLocalCanvasStore, type LocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

const PROVIDER = 'openpencil-cloud'
const location = { providerId: PROVIDER, profileId: 'official', containerId: 'design' }
const elsewhere = { providerId: PROVIDER, profileId: 'official', containerId: 'brand' }

const refusal = (status: number, code?: string) => new CloudAPIError('refused', status, code)

/** A folder the server stores, its ID being its name in lower case. */
function serverFolder(name: string, parentId: string | null = null): DocumentFolder {
  return { id: name.toLowerCase(), parentId, name, createdAt: '', updatedAt: '' }
}

/** The server's folders of every workspace: Product, with Archive inside. */
const listFolders = async () => [serverFolder('Product'), serverFolder('Archive', 'product')]

describe('why a rename or a folder’s Trash failed', () => {
  test('tells the server’s refusals apart', () => {
    expect(organizeFailureOf(refusal(403, 'folder_not_trashable'))).toBe('not-trashable')
    expect(organizeFailureOf(refusal(400, 'invalid_request'))).toBe('too-long')
    expect(organizeFailureOf(refusal(403, 'forbidden'))).toBe('forbidden')
  })

  test('anything else is unavailable', () => {
    expect(organizeFailureOf(refusal(500))).toBe('unavailable')
    expect(organizeFailureOf(new TypeError('Failed to fetch'))).toBe('unavailable')
  })

  test('every failure has a message', () => {
    expect(Object.keys(ORGANIZE_FAILURE_MESSAGES).toSorted()).toEqual(
      ['forbidden', 'not-trashable', 'too-long', 'unavailable'].toSorted()
    )
  })
})

describe('what a name dialog opens with', () => {
  test('is the label of a document, the name of a folder, or nothing for a new one', () => {
    expect(nameRequestValue({ kind: 'document', id: '1', name: 'Product / Summary' })).toBe(
      'Summary'
    )
    expect(nameRequestValue({ kind: 'document', id: '1', name: 'Loose' })).toBe('Loose')
    expect(nameRequestValue({ kind: 'folder', path: ['Product', 'Archive'] })).toBe('Archive')
    expect(nameRequestValue({ kind: 'new-folder', parent: ['Product'] })).toBe('')
  })
})

describe('renaming in a workspace', () => {
  let store: LocalCanvasStore

  async function keep(id: string, name: string, at = location) {
    await store.writeCanvas({
      id,
      ...at,
      name,
      figBytes: new Uint8Array([1]),
      syncStatus: 'synced'
    })
  }

  beforeEach(() => {
    store = createMemoryLocalCanvasStore()
    resetLocalCanvasStoreForTests(store)
  })
  afterEach(() => resetLocalCanvasStoreForTests())

  test('a document is renamed on the server, then in this device’s copy', async () => {
    await keep('summary', 'Product / Summary')
    await keep('other', 'Product / Other')
    const asked: [string, string][] = []
    const events: (string | undefined)[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId))
    const result = await renameCloudDocument({
      client: {
        renameDocument: async (id, name) => {
          asked.push([id, name])
        }
      },
      documentId: 'summary',
      location,
      name: 'Product / Final'
    })
    stop()
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['summary', 'Product / Final']])
    expect((await store.getMeta('summary'))?.name).toBe('Product / Final')
    expect((await store.getMeta('other'))?.name).toBe('Product / Other')
    expect(events).toEqual(['design'])
  })

  test('a refused rename leaves the copy as it was', async () => {
    await keep('summary', 'Product / Summary')
    const result = await renameCloudDocument({
      client: {
        renameDocument: async () => {
          throw refusal(403, 'forbidden')
        }
      },
      documentId: 'summary',
      location,
      name: 'Product / Final'
    })
    expect(result).toEqual({ ok: false, failure: 'forbidden' })
    expect((await store.getMeta('summary'))?.name).toBe('Product / Summary')
  })

  test('a folder is renamed in every name under it, in this workspace’s copies only', async () => {
    await keep('a', 'Product / Roadmap')
    await keep('b', 'Product / Archive / Summary')
    await keep('c', 'Brand / Logo')
    await keep('d', 'Product / Roadmap', elsewhere)
    const asked: [string, string][] = []
    const result = await renameCloudFolder({
      client: {
        listFolders,
        renameFolder: async (folderId, name) => {
          asked.push([folderId, name])
          return serverFolder(name)
        }
      },
      location,
      path: ['Product'],
      name: 'Work'
    })
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['product', 'Work']])
    expect((await store.getMeta('a'))?.name).toBe('Work / Roadmap')
    expect((await store.getMeta('b'))?.name).toBe('Work / Archive / Summary')
    expect((await store.getMeta('c'))?.name).toBe('Brand / Logo')
    expect((await store.getMeta('d'))?.name).toBe('Product / Roadmap')
  })

  test('a name that would be too long is explained', async () => {
    const result = await renameCloudFolder({
      client: {
        listFolders,
        renameFolder: async () => {
          throw refusal(400, 'invalid_request')
        }
      },
      location,
      path: ['Product'],
      name: 'x'.repeat(300)
    })
    expect(result).toEqual({ ok: false, failure: 'too-long' })
  })

  test('a folder goes to Trash with how many documents went', async () => {
    const events: (string | undefined)[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId))
    const asked: string[] = []
    const result = await trashCloudFolder({
      client: {
        listFolders,
        trashFolder: async (folderId) => {
          asked.push(folderId)
          return 3
        }
      },
      location,
      path: ['Product', 'Archive']
    })
    stop()
    expect(result).toEqual({ ok: true, count: 3 })
    expect(asked).toEqual(['archive'])
    expect(events).toEqual(['design'])
  })

  test('a folder with a document the person cannot delete moves none', async () => {
    const result = await trashCloudFolder({
      client: {
        listFolders,
        trashFolder: async () => {
          throw refusal(403, 'folder_not_trashable')
        }
      },
      location,
      path: ['Product']
    })
    expect(result).toEqual({ ok: false, failure: 'not-trashable' })
  })

  test('without a signed-in client, a workspace, or the folder nothing is asked', async () => {
    expect(
      await renameCloudDocument({ client: null, documentId: 'a', location, name: 'B' })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(await renameCloudFolder({ client: null, location, path: ['A'], name: 'B' })).toEqual({
      ok: false,
      failure: 'unavailable'
    })
    expect(
      await trashCloudFolder({
        client: { listFolders, trashFolder: async () => 1 },
        location: { providerId: PROVIDER, profileId: 'official' },
        path: ['Product']
      })
    ).toEqual({ ok: false, failure: 'unavailable' })
    let asked = false
    const renameFolder = async () => {
      asked = true
      return serverFolder('B')
    }
    expect(
      await renameCloudFolder({
        client: { listFolders, renameFolder },
        location,
        path: ['Archive'],
        name: 'B'
      })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(asked).toBe(false)
  })
})
