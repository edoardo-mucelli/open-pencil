import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { CloudAPIError } from '@open-pencil/cloud/client'
import type { DocumentFolder } from '@open-pencil/cloud/contract'

import {
  ORGANIZE_FAILURE_MESSAGES,
  createCloudFolder,
  nameRequestValue,
  organizeFailureOf,
  renameCloudDocument,
  renameCloudFolder,
  trashCloudFolder,
  useCloudOrganize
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

describe('why a rename, a new folder, or a folder’s Trash failed', () => {
  test('tells the server’s refusals apart', () => {
    expect(organizeFailureOf(refusal(403, 'folder_not_trashable'))).toBe('not-trashable')
    expect(organizeFailureOf(refusal(409, 'folder_name_taken'))).toBe('name-taken')
    expect(organizeFailureOf(refusal(400, 'invalid_request'))).toBe('too-long')
    expect(organizeFailureOf(refusal(403, 'forbidden'))).toBe('forbidden')
  })

  test('anything else is unavailable', () => {
    expect(organizeFailureOf(refusal(500))).toBe('unavailable')
    expect(organizeFailureOf(refusal(404, 'not_found'))).toBe('unavailable')
    expect(organizeFailureOf(new TypeError('Failed to fetch'))).toBe('unavailable')
  })

  test('every failure has a message', () => {
    expect(Object.keys(ORGANIZE_FAILURE_MESSAGES).toSorted()).toEqual(
      ['forbidden', 'name-taken', 'not-trashable', 'too-long', 'unavailable'].toSorted()
    )
  })
})

describe('the dialogs that organize a workspace', () => {
  function dialogs() {
    return useCloudOrganize({
      serverId: () => 'official',
      workspace: () => location,
      changed: () => undefined,
      trashed: () => undefined,
      client: () => ({
        updateDocument: async () => undefined,
        createFolder: async (_workspaceId, name, parentId) => serverFolder(name, parentId),
        renameFolder: async (_folderId, name) => serverFolder(name),
        trashFolder: async () => 2
      })
    })
  }

  test('the name dialog keeps the state it showed as it closes, and the next request starts ready', async () => {
    const organize = dialogs()
    organize.requestName({ kind: 'folder', id: 'archive', name: 'Archive' })
    await organize.confirmName('Old work')

    expect(organize.nameOpen.value).toBe(false)
    // Drawn as working while it animates out, not as a form that can be sent again.
    expect(organize.nameState.value).toEqual({ kind: 'working' })

    organize.requestName({ kind: 'new-folder', parent: null })
    expect(organize.nameState.value).toEqual({ kind: 'ready' })
  })

  test('the Trash dialog keeps the state it showed as it closes, and the next request starts ready', async () => {
    const organize = dialogs()
    organize.requestTrash({ id: 'archive', name: 'Archive', count: 2 })
    await organize.confirmTrash()

    expect(organize.trashOpen.value).toBe(false)
    expect(organize.trashState.value).toEqual({ kind: 'working' })

    organize.requestTrash({ id: 'product', name: 'Product', count: 1 })
    expect(organize.trashState.value).toEqual({ kind: 'ready' })
  })
})

describe('what a name dialog opens with', () => {
  test('is the name of a document or a folder as it is, or nothing for a new one', () => {
    expect(nameRequestValue({ kind: 'document', id: '1', name: 'Q1 / Q2 summary' })).toBe(
      'Q1 / Q2 summary'
    )
    expect(nameRequestValue({ kind: 'folder', id: 'archive', name: 'Archive' })).toBe('Archive')
    expect(
      nameRequestValue({ kind: 'new-folder', parent: { id: 'product', name: 'Product' } })
    ).toBe('')
    expect(nameRequestValue({ kind: 'new-folder', parent: null })).toBe('')
  })
})

describe('making, renaming, and trashing in a workspace', () => {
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

  test('a folder is made on the server at once, inside its parent or at the top', async () => {
    const asked: [string, string, string | null][] = []
    const client = {
      createFolder: async (workspaceId: string, name: string, parentId: string | null) => {
        asked.push([workspaceId, name, parentId])
        return serverFolder(name, parentId)
      }
    }
    const inside = await createCloudFolder({
      client,
      workspaceId: 'design',
      parentId: 'product',
      name: 'Sprint 12'
    })
    const top = await createCloudFolder({
      client,
      workspaceId: 'design',
      parentId: null,
      name: 'Q1/Q2'
    })
    expect(inside).toEqual({ ok: true, folder: serverFolder('Sprint 12', 'product') })
    expect(top.ok).toBe(true)
    expect(asked).toEqual([
      ['design', 'Sprint 12', 'product'],
      ['design', 'Q1/Q2', null]
    ])
  })

  test('a name a folder beside it has is refused, and says so', async () => {
    const result = await createCloudFolder({
      client: {
        createFolder: async () => {
          throw refusal(409, 'folder_name_taken')
        }
      },
      workspaceId: 'design',
      parentId: null,
      name: 'Product'
    })
    expect(result).toEqual({ ok: false, failure: 'name-taken' })
  })

  test('a document is renamed on the server, then in this device’s copy, and only its name', async () => {
    await keep('summary', 'Summary')
    await keep('other', 'Other')
    const asked: [string, string][] = []
    const events: (string | undefined)[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId))
    const result = await renameCloudDocument({
      client: {
        updateDocument: async (id, input) => {
          asked.push([id, input.name ?? ''])
        }
      },
      documentId: 'summary',
      location,
      name: 'Q1 / Q2 final'
    })
    stop()
    expect(result).toEqual({ ok: true })
    // A slash in a name is only a character: it asks for a new name, never for a folder.
    expect(asked).toEqual([['summary', 'Q1 / Q2 final']])
    expect((await store.getMeta('summary'))?.name).toBe('Q1 / Q2 final')
    expect((await store.getMeta('other'))?.name).toBe('Other')
    expect(events).toEqual(['design'])
  })

  test('a refused rename leaves the copy as it was', async () => {
    await keep('summary', 'Summary')
    const result = await renameCloudDocument({
      client: {
        updateDocument: async () => {
          throw refusal(403, 'forbidden')
        }
      },
      documentId: 'summary',
      location,
      name: 'Final'
    })
    expect(result).toEqual({ ok: false, failure: 'forbidden' })
    expect((await store.getMeta('summary'))?.name).toBe('Summary')
  })

  test('a folder is renamed by its ID in one call, and no copy on this device is touched', async () => {
    await keep('a', 'Roadmap')
    await keep('d', 'Roadmap', elsewhere)
    const asked: [string, string][] = []
    const events: (string | undefined)[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId))
    const result = await renameCloudFolder({
      client: {
        renameFolder: async (folderId, name) => {
          asked.push([folderId, name])
          return serverFolder(name)
        }
      },
      location,
      folderId: 'product',
      name: 'Work'
    })
    stop()
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['product', 'Work']])
    // The workspace is read again, which a title showing the folder's name needs.
    expect(events).toEqual(['design'])
    expect((await store.getMeta('a'))?.name).toBe('Roadmap')
    expect((await store.getMeta('d'))?.name).toBe('Roadmap')
  })

  test('a folder rename that the server refuses says why', async () => {
    const refusing = (code: string, status: number) => ({
      renameFolder: async (): Promise<DocumentFolder> => {
        throw refusal(status, code)
      }
    })
    expect(
      await renameCloudFolder({
        client: refusing('folder_name_taken', 409),
        location,
        folderId: 'a',
        name: 'B'
      })
    ).toEqual({ ok: false, failure: 'name-taken' })
    expect(
      await renameCloudFolder({
        client: refusing('invalid_request', 400),
        location,
        folderId: 'a',
        name: 'x'.repeat(300)
      })
    ).toEqual({ ok: false, failure: 'too-long' })
  })

  test('a folder goes to Trash by its ID with how many documents went', async () => {
    const events: (string | undefined)[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId))
    const asked: string[] = []
    const result = await trashCloudFolder({
      client: {
        trashFolder: async (folderId) => {
          asked.push(folderId)
          return 3
        }
      },
      location,
      folderId: 'archive'
    })
    stop()
    expect(result).toEqual({ ok: true, count: 3 })
    expect(asked).toEqual(['archive'])
    expect(events).toEqual(['design'])
  })

  test('a folder with a document the person cannot delete moves none', async () => {
    const result = await trashCloudFolder({
      client: {
        trashFolder: async () => {
          throw refusal(403, 'folder_not_trashable')
        }
      },
      location,
      folderId: 'product'
    })
    expect(result).toEqual({ ok: false, failure: 'not-trashable' })
  })

  test('without a signed-in client or a workspace nothing is asked', async () => {
    let asked = false
    const note = async () => {
      asked = true
      return serverFolder('B')
    }
    expect(
      await renameCloudDocument({ client: null, documentId: 'a', location, name: 'B' })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(await renameCloudFolder({ client: null, location, folderId: 'a', name: 'B' })).toEqual({
      ok: false,
      failure: 'unavailable'
    })
    expect(
      await createCloudFolder({ client: null, workspaceId: 'design', parentId: null, name: 'B' })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(
      await createCloudFolder({
        client: { createFolder: note },
        workspaceId: undefined,
        parentId: null,
        name: 'B'
      })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(
      await trashCloudFolder({
        client: { trashFolder: async () => 1 },
        location: { providerId: PROVIDER, profileId: 'official' },
        folderId: 'product'
      })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(asked).toBe(false)
  })
})
