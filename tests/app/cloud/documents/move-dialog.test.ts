import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { DocumentFolder, DocumentSummary } from '@open-pencil/cloud/contract'
import { createDeferred } from '@open-pencil/std/async'

import { useCloudDocumentMove } from '@/app/cloud/documents/move'
import { createMemoryLocalCanvasStore, type LocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'

import { PROVIDER, SERVER, serverFolder, workspace } from '#tests/helpers/cloud/move'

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
