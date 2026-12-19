import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { CloudAPIError } from '@open-pencil/cloud/client'
import type { DocumentFolder, DocumentSummary } from '@open-pencil/cloud/contract'
import { createDeferred } from '@open-pencil/std/async'

import { readWorkspaceFolders } from '@/app/cloud/documents/folders'
import {
  MOVE_FAILURE_MESSAGES,
  moveCloudDocuments,
  moveCloudFolder,
  moveDestinations,
  moveFailureOf,
  sharedLocation,
  useCloudDocumentMove
} from '@/app/cloud/documents/move'
import { createMemoryLocalCanvasStore, type LocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import { saveDestinationKey, type SaveDestination } from '@/app/storage/save-to/model'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'
import { closeTab, createTab } from '@/app/tabs'

const PROVIDER = 'openpencil-cloud'
const SERVER = 'official'

/** A folder the server stores, its ID being its name in lower case. */
function serverFolder(name: string, parentId: string | null = null): DocumentFolder {
  return { id: name.toLowerCase(), parentId, name, createdAt: '', updatedAt: '' }
}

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
    expect(moveFailureOf(refusal(403, 'folder_not_movable'))).toBe('folder-not-movable')
    expect(moveFailureOf(refusal(409, 'folder_name_taken'))).toBe('name-taken')
    expect(moveFailureOf(refusal(409, 'folder_move_invalid'))).toBe('invalid-move')
    expect(moveFailureOf(refusal(409, 'storage_quota_exceeded'))).toBe('quota')
    expect(moveFailureOf(refusal(403, 'forbidden'))).toBe('forbidden')
  })

  test('a folder the person may not move is told apart from any other refusal of 403', () => {
    expect(moveFailureOf(refusal(403, 'folder_not_movable'))).not.toBe('forbidden')
  })

  test('anything else is unavailable, a missing document included', () => {
    expect(moveFailureOf(refusal(404, 'not_found'))).toBe('unavailable')
    expect(moveFailureOf(refusal(500))).toBe('unavailable')
    expect(moveFailureOf(new TypeError('Failed to fetch'))).toBe('unavailable')
  })

  test('every failure has a message', () => {
    expect(Object.keys(MOVE_FAILURE_MESSAGES).toSorted()).toEqual(
      [
        'folder-not-movable',
        'forbidden',
        'invalid-move',
        'name-taken',
        'not-movable',
        'quota',
        'unavailable'
      ].toSorted()
    )
  })
})

describe('moving Cloud documents', () => {
  // The move reads nothing from the summary the server answers.
  const movedSummary = {} as DocumentSummary
  const from = { providerId: PROVIDER, profileId: SERVER, containerId: 'source' }
  const to = workspace('design', 'editor')
  let store: LocalCanvasStore

  async function keep(id: string, name = 'Poster') {
    await store.writeCanvas({
      id,
      ...from,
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

  test('one document goes to a folder of another workspace in one call, and its copy follows', async () => {
    await keep('poster')
    const asked: [string, string, string | null][] = []
    const events: string[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId ?? ''))
    const result = await moveCloudDocuments({
      client: {
        moveDocument: async (documentId, workspaceId, folderId) => {
          asked.push([documentId, workspaceId, folderId])
          return movedSummary
        },
        moveDocuments: async () => {
          throw new Error('one document is not a batch')
        }
      },
      documentIds: ['poster'],
      from,
      to,
      folderId: 'archive'
    })
    stop()
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['poster', 'design', 'archive']])
    const copy = await store.getMeta('poster')
    expect(copy?.containerId).toBe('design')
    // The document keeps its name: its folder is a field of its own.
    expect(copy?.name).toBe('Poster')
    expect(events).toEqual(['source', 'design'])
  })

  test('a tab open on it saves to the new workspace, and no other tab is touched', async () => {
    await keep('poster')
    const stored = (documentId: string, containerId = 'source') => ({
      ...from,
      containerId,
      documentId
    })
    const open = createTab()
    const other = createTab()
    const elsewhere = createTab()
    open.store.setStorageDocumentSource(stored('poster'), 'Poster')
    other.store.setStorageDocumentSource(stored('roadmap'), 'Roadmap')
    // The same ID in a workspace that is not the one it left is another document.
    elsewhere.store.setStorageDocumentSource(stored('poster', 'brand'), 'Poster')
    try {
      await moveCloudDocuments({
        client: { moveDocument: async () => movedSummary, moveDocuments: async () => [] },
        documentIds: ['poster'],
        from,
        to,
        folderId: null
      })
      expect(open.store.getStorageBinding()).toEqual(stored('poster', 'design'))
      expect(other.store.getStorageBinding()).toEqual(stored('roadmap'))
      expect(elsewhere.store.getStorageBinding()).toEqual(stored('poster', 'brand'))
    } finally {
      for (const tab of [open, other, elsewhere]) await closeTab(tab.id, 'discard')
    }
  })

  test('into another folder of its own workspace only its folder changes', async () => {
    await keep('poster')
    const events: string[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId ?? ''))
    const result = await moveCloudDocuments({
      client: { moveDocument: async () => movedSummary, moveDocuments: async () => [] },
      documentIds: ['poster'],
      from,
      to: workspace('source', 'editor'),
      folderId: 'archive'
    })
    stop()
    expect(result).toEqual({ ok: true })
    expect((await store.getMeta('poster'))?.containerId).toBe('source')
    expect(events).toEqual(['source'])
  })

  test('to the top of a workspace is a move to no folder', async () => {
    const asked: (string | null)[] = []
    await moveCloudDocuments({
      client: {
        moveDocument: async (_id, _workspaceId, folderId) => {
          asked.push(folderId)
          return movedSummary
        },
        moveDocuments: async () => []
      },
      documentIds: ['poster'],
      from,
      to,
      folderId: null
    })
    expect(asked).toEqual([null])
  })

  test('several documents go in one call from their workspace, and every copy follows', async () => {
    await keep('a', 'A')
    await keep('b', 'B')
    await keep('c', 'C')
    const asked: unknown[] = []
    const result = await moveCloudDocuments({
      client: {
        moveDocument: async () => {
          throw new Error('several documents are one batch')
        },
        moveDocuments: async (input) => {
          asked.push(input)
          return []
        }
      },
      documentIds: ['a', 'b'],
      from,
      to,
      folderId: 'archive'
    })
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([
      { from: 'source', documentIds: ['a', 'b'], to: 'design', folderId: 'archive' }
    ])
    expect((await store.getMeta('a'))?.containerId).toBe('design')
    expect((await store.getMeta('b'))?.containerId).toBe('design')
    expect((await store.getMeta('c'))?.containerId).toBe('source')
  })

  test('a refused move leaves every copy where it was, and says why', async () => {
    await keep('a')
    await keep('b')
    const refusing = (status: number, code: string) => ({
      moveDocument: async (): Promise<DocumentSummary> => {
        throw new CloudAPIError('refused', status, code)
      },
      moveDocuments: async (): Promise<DocumentSummary[]> => {
        throw new CloudAPIError('refused', status, code)
      }
    })
    const attempt = (client: ReturnType<typeof refusing>, documentIds: string[]) =>
      moveCloudDocuments({ client, documentIds, from, to, folderId: null })
    expect(await attempt(refusing(403, 'forbidden'), ['a'])).toEqual({
      ok: false,
      failure: 'forbidden'
    })
    expect(await attempt(refusing(409, 'document_not_movable'), ['a', 'b'])).toEqual({
      ok: false,
      failure: 'not-movable'
    })
    expect((await store.getMeta('a'))?.containerId).toBe('source')
    expect((await store.getMeta('b'))?.containerId).toBe('source')
  })

  test('without a signed-in client, a workspace, or a document nothing is asked', async () => {
    let asked = false
    const client = {
      moveDocument: async () => {
        asked = true
        return movedSummary
      },
      moveDocuments: async () => {
        asked = true
        return []
      }
    }
    const unavailable = { ok: false, failure: 'unavailable' } as const
    expect(
      await moveCloudDocuments({ client: null, documentIds: ['a'], from, to, folderId: null })
    ).toEqual(unavailable)
    expect(await moveCloudDocuments({ client, documentIds: [], from, to, folderId: null })).toEqual(
      unavailable
    )
    expect(
      await moveCloudDocuments({
        client,
        documentIds: ['a'],
        from: { providerId: PROVIDER, profileId: SERVER },
        to,
        folderId: null
      })
    ).toEqual(unavailable)
    expect(asked).toBe(false)
  })
})

describe('moving a Cloud folder', () => {
  const location = { providerId: PROVIDER, profileId: SERVER, containerId: 'design' }
  const brand = workspace('brand', 'editor')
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

  test('inside its workspace it asks the server once and renames nothing', async () => {
    await keep('a', 'Roadmap')
    await keep('b', 'Summary')
    const asked: [string, string, string | null][] = []
    const result = await moveCloudFolder({
      client: {
        moveFolder: async (folderId, workspaceId, parentId) => {
          asked.push([folderId, workspaceId, parentId])
          return serverFolder('Archive', parentId)
        }
      },
      folderId: 'archive',
      documentIds: ['a', 'b'],
      from: location,
      to: workspace('design', 'editor'),
      parentId: 'brand'
    })
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['archive', 'design', 'brand']])
    expect((await store.getMeta('a'))?.name).toBe('Roadmap')
    expect((await store.getMeta('b'))?.containerId).toBe('design')
  })

  test('into another workspace the copies of its documents follow, the others stay', async () => {
    await keep('a', 'Roadmap')
    await keep('b', 'Summary')
    await keep('outside', 'Outside')
    const events: string[] = []
    const stop = onStorageWorkspaceEvent((event) => events.push(event.containerId ?? ''))
    const asked: [string, string, string | null][] = []
    const result = await moveCloudFolder({
      client: {
        moveFolder: async (folderId, workspaceId, parentId) => {
          asked.push([folderId, workspaceId, parentId])
          return serverFolder('Archive', parentId)
        }
      },
      folderId: 'archive',
      documentIds: ['a', 'b'],
      from: location,
      to: brand,
      parentId: null
    })
    stop()
    expect(result).toEqual({ ok: true })
    expect(asked).toEqual([['archive', 'brand', null]])
    expect((await store.getMeta('a'))?.containerId).toBe('brand')
    expect((await store.getMeta('b'))?.containerId).toBe('brand')
    expect((await store.getMeta('outside'))?.containerId).toBe('design')
    expect(events).toEqual(['design', 'brand'])
  })

  test('a refusal leaves the copies as they were, and says why', async () => {
    await keep('a', 'Roadmap')
    const refusing = (status: number, code: string) => ({
      moveFolder: async (): Promise<DocumentFolder> => {
        throw new CloudAPIError('refused', status, code)
      }
    })
    const attempt = (client: ReturnType<typeof refusing>) =>
      moveCloudFolder({
        client,
        folderId: 'archive',
        documentIds: ['a'],
        from: location,
        to: brand,
        parentId: null
      })
    expect(await attempt(refusing(409, 'folder_name_taken'))).toEqual({
      ok: false,
      failure: 'name-taken'
    })
    expect(await attempt(refusing(409, 'folder_move_invalid'))).toEqual({
      ok: false,
      failure: 'invalid-move'
    })
    expect(await attempt(refusing(403, 'folder_not_movable'))).toEqual({
      ok: false,
      failure: 'folder-not-movable'
    })
    expect(await attempt(refusing(403, 'forbidden'))).toEqual({
      ok: false,
      failure: 'forbidden'
    })
    expect((await store.getMeta('a'))?.containerId).toBe('design')
  })

  test('without a signed-in client or a workspace nothing is asked', async () => {
    let asked = false
    const client = {
      moveFolder: async () => {
        asked = true
        return serverFolder('A')
      }
    }
    const input = {
      folderId: 'a',
      documentIds: [],
      from: location,
      to: brand,
      parentId: null
    }
    expect(await moveCloudFolder({ ...input, client: null })).toEqual({
      ok: false,
      failure: 'unavailable'
    })
    expect(
      await moveCloudFolder({
        ...input,
        client,
        to: { ...brand, location: { providerId: PROVIDER, profileId: SERVER } }
      })
    ).toEqual({ ok: false, failure: 'unavailable' })
    expect(asked).toBe(false)
  })
})

describe('the move dialog', () => {
  const from = { providerId: PROVIDER, profileId: SERVER, containerId: 'source' }
  const source = workspace('source', 'editor')
  const design = workspace('design', 'editor')
  const poster = { id: 'poster', name: 'Poster', folderId: null }
  let store: LocalCanvasStore

  const settle = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })

  /** The dialog on a server that lists `listFolders` and makes folders by `createFolder`. */
  function dialog(
    server: Partial<{
      listFolders: () => Promise<DocumentFolder[]>
      createFolder: (
        workspaceId: string,
        name: string,
        parentId: string | null
      ) => Promise<DocumentFolder>
    }> = {}
  ) {
    const moved: string[] = []
    const unexpected = () => Promise.reject(new Error('The dialog asked for more than it needs'))
    const move = useCloudDocumentMove({
      serverId: () => SERVER,
      workspace: () => from,
      moved: ({ workspace: name }) => void moved.push(name),
      created: () => undefined,
      places: () => [source, design],
      client: () => ({
        listFolders: server.listFolders ?? (async () => []),
        createFolder:
          server.createFolder ??
          (async (_workspaceId, name, parentId) => serverFolder(name, parentId)),
        moveDocument: async () => ({}) as DocumentSummary,
        moveDocuments: unexpected,
        moveFolder: unexpected
      })
    })
    return { move, moved }
  }

  beforeEach(() => {
    store = createMemoryLocalCanvasStore()
    resetLocalCanvasStoreForTests(store)
  })
  afterEach(() => resetLocalCanvasStoreForTests())

  test('a folder made while its workspace is still being read is in the listing that arrives', async () => {
    const reading = createDeferred<DocumentFolder[]>()
    const { move } = dialog({ listFolders: () => reading.promise })
    move.requestDocuments([poster])
    expect(move.listings.value[source.key]).toEqual({ state: 'loading' })

    const made = await move.createFolder({ key: source.key, folderId: null }, 'Ideas')
    expect(made).toEqual({ ok: true, place: { key: source.key, folderId: 'ideas' } })
    reading.resolve([serverFolder('Product')])
    await settle()

    const listing = move.listings.value[source.key]
    expect(listing?.state === 'ready' ? listing.folders.map((folder) => folder.id) : null).toEqual([
      'product',
      'ideas'
    ])
  })

  test('a folder the listing already holds is listed once', async () => {
    const reading = createDeferred<DocumentFolder[]>()
    const { move } = dialog({ listFolders: () => reading.promise })
    move.requestDocuments([poster])
    await move.createFolder({ key: source.key, folderId: null }, 'Ideas')
    reading.resolve([serverFolder('Ideas'), serverFolder('Product')])
    await settle()

    const listing = move.listings.value[source.key]
    expect(listing?.state === 'ready' ? listing.folders.map((folder) => folder.id) : null).toEqual([
      'ideas',
      'product'
    ])
  })

  test('a folder made once its workspace is read is added to what is shown', async () => {
    const { move } = dialog({ listFolders: async () => [serverFolder('Product')] })
    move.requestDocuments([poster])
    await settle()
    await move.createFolder({ key: source.key, folderId: 'product' }, 'Archive')

    const listing = move.listings.value[source.key]
    expect(listing?.state === 'ready' ? listing.folders.map((folder) => folder.id) : null).toEqual([
      'product',
      'archive'
    ])
  })

  test('a folder made for an earlier asking is not shown in the next one', async () => {
    const making = createDeferred<DocumentFolder>()
    const { move } = dialog({ createFolder: () => making.promise })
    move.requestDocuments([poster])
    await settle()
    const made = move.createFolder({ key: source.key, folderId: null }, 'Ideas')
    move.requestDocuments([poster])
    making.resolve(serverFolder('Ideas'))
    await made
    await settle()

    expect(move.listings.value[source.key]).toEqual({ state: 'ready', folders: [] })
  })

  test('keeps the state it showed as it closes after a move, and the next asking starts ready', async () => {
    await store.writeCanvas({
      id: 'poster',
      ...from,
      name: 'Poster',
      figBytes: new Uint8Array([1]),
      syncStatus: 'synced'
    })
    const { move, moved } = dialog()
    move.requestDocuments([poster])
    move.selection.value = { key: design.key, folderId: null }
    await move.confirm()

    expect(moved).toEqual(['design'])
    expect(move.open.value).toBe(false)
    // The dialog is drawing the move while it animates out, not offering it again.
    expect(move.state.value).toEqual({ kind: 'moving' })

    move.requestDocuments([poster])
    expect(move.state.value).toEqual({ kind: 'ready' })
  })
})

describe('where documents are now', () => {
  test('is the place they share, which the dialog marks', () => {
    expect(sharedLocation('ws', [{ folderId: 'product' }, { folderId: 'product' }])).toEqual({
      key: 'ws',
      folderId: 'product'
    })
    expect(sharedLocation('ws', [{ folderId: null }])).toEqual({ key: 'ws', folderId: null })
  })

  test('is none when they are in several places, or there are none', () => {
    expect(sharedLocation('ws', [{ folderId: 'product' }, { folderId: 'brand' }])).toBeNull()
    expect(sharedLocation('ws', [{ folderId: 'product' }, { folderId: null }])).toBeNull()
    expect(sharedLocation('ws', [])).toBeNull()
  })
})

describe('reading a workspace’s folders for the move dialog', () => {
  test('takes the folders the server lists, with where each sits', async () => {
    const listing = await readWorkspaceFolders(
      {
        listFolders: async (workspaceId) => {
          expect(workspaceId).toBe('design')
          return [serverFolder('Product'), serverFolder('Archive', 'product')]
        }
      },
      'design'
    )
    expect(listing).toEqual({
      state: 'ready',
      folders: [
        { id: 'product', parentId: null, name: 'Product' },
        { id: 'archive', parentId: 'product', name: 'Archive' }
      ]
    })
  })

  test('is ready with no folder for a workspace that has none', async () => {
    expect(await readWorkspaceFolders({ listFolders: async () => [] }, 'design')).toEqual({
      state: 'ready',
      folders: []
    })
  })

  test('fails when the server cannot list, or no one is signed in', async () => {
    const refusing = {
      listFolders: async (): Promise<DocumentFolder[]> => {
        throw new TypeError('Failed to fetch')
      }
    }
    expect(await readWorkspaceFolders(refusing, 'design')).toEqual({ state: 'failed' })
    expect(await readWorkspaceFolders(null, 'design')).toEqual({ state: 'failed' })
  })
})
