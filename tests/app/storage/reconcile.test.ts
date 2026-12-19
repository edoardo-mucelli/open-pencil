import { describe, expect, test } from 'bun:test'

import type { StorageDocument } from '@/app/integrations/storage'
import type { LocalCanvasMeta } from '@/app/storage/local-store'
import { reconcileStorageDocuments } from '@/app/storage/reconcile'

function localMeta(
  id: string,
  syncStatus: LocalCanvasMeta['syncStatus'],
  tombstoned = false
): LocalCanvasMeta {
  return {
    id,
    providerId: 's3-compatible',
    name: `Local ${id}`,
    updatedAt: '2026-01-02T00:00:00.000Z',
    revision: 1,
    syncStatus,
    lastSyncedAt: null,
    lastSyncError: null,
    tombstoned,
    hasFig: true,
    hasThumb: false,
    figSize: 1
  }
}

function remoteDocument(id: string): StorageDocument {
  return {
    id,
    name: `Remote ${id}`,
    updatedAt: '2026-01-01T00:00:00.000Z',
    metadataAuthoritative: true
  }
}

describe('storage workspace reconciliation', () => {
  test('keeps pending local metadata ahead of the remote listing', () => {
    const result = reconcileStorageDocuments(
      [localMeta('pending', 'pending')],
      [remoteDocument('pending'), remoteDocument('remote')]
    )

    expect(result.documents.map((document) => document.name)).toEqual([
      'Local pending',
      'Remote remote'
    ])
    expect(result.remoteDocumentsToSeed.map((document) => document.id)).toEqual(['remote'])
  })

  test('keeps what only the provider knows about a document with unsent or conflicted work', () => {
    const library = { name: 'Brand kit' }
    const listed = (id: string): StorageDocument => ({
      ...remoteDocument(id),
      kind: 'design',
      folderId: 'archive',
      library
    })
    const result = reconcileStorageDocuments(
      [localMeta('pending', 'pending'), localMeta('conflict', 'conflict')],
      [listed('pending'), listed('conflict')]
    )

    expect(result.documents.map((document) => document.name).sort()).toEqual([
      'Local conflict',
      'Local pending'
    ])
    for (const document of result.documents) {
      expect(document).toMatchObject({ kind: 'design', folderId: 'archive', library })
    }
  })

  test('shows unsent work the provider does not list at the top, with no folder', () => {
    const [document] = reconcileStorageDocuments([localMeta('unsent', 'pending')], []).documents
    expect(document).toMatchObject({ id: 'unsent', name: 'Local unsent' })
    expect(document?.folderId).toBeUndefined()
  })

  test('shows a document restored on the server since this device deleted it', () => {
    const restored = { ...remoteDocument('deleted'), updatedAt: '2026-01-03T00:00:00.000Z' }
    const result = reconcileStorageDocuments([localMeta('deleted', 'synced', true)], [restored])
    expect(result.documents).toEqual([restored])
    expect(result.localIdsToPurge).toEqual(['deleted'])

    // Until the deletion has gone through, the document stays hidden whatever the listing says.
    const pending = reconcileStorageDocuments([localMeta('deleted', 'pending', true)], [restored])
    expect(pending.documents).toEqual([])
    expect(pending.localIdsToPurge).toEqual([])
  })

  test('hides tombstones until deletion is confirmed and then purges them', () => {
    const waiting = reconcileStorageDocuments(
      [localMeta('deleted', 'synced', true)],
      [remoteDocument('deleted')]
    )
    expect(waiting.documents).toEqual([])
    expect(waiting.localIdsToPurge).toEqual([])
    expect(waiting.remoteDocumentsToSeed).toEqual([])

    const confirmed = reconcileStorageDocuments([localMeta('deleted', 'synced', true)], [])
    expect(confirmed.localIdsToPurge).toEqual(['deleted'])
  })
  test('drops a synced copy the provider no longer lists, and keeps unsent work', () => {
    const result = reconcileStorageDocuments(
      [localMeta('deleted', 'synced'), localMeta('unsent', 'pending'), localMeta('kept', 'synced')],
      [remoteDocument('kept')]
    )
    expect(result.documents.map((document) => document.id).sort()).toEqual(['kept', 'unsent'])
    expect(result.localIdsToPurge).toEqual(['deleted'])
  })
})
