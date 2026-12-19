import { afterEach, describe, expect, test } from 'bun:test'

import { effectScope, shallowRef, type EffectScope } from 'vue'

import type { DocumentFolder, DocumentSummary } from '@open-pencil/cloud/contract'
import { createDeferred } from '@open-pencil/std/async'

import { readFolderTrail, useCloudFolderTrail } from '@/app/cloud/documents/trail'
import type { StorageDocumentBinding } from '@/app/integrations/storage'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

function folder(id: string, name: string, parentId: string | null = null): DocumentFolder {
  return { id, name, parentId, createdAt: '', updatedAt: '' }
}

const folders = [folder('product', 'Product'), folder('archive', 'Archive', 'product')]

/** A client whose workspace lists `documents`, each as its ID and the folder it is in. */
function client(documents: { id: string; folderId: string | null }[]) {
  const asked: string[] = []
  return {
    asked,
    listDocuments: async (workspaceId: string) => {
      asked.push(`documents:${workspaceId}`)
      return documents as DocumentSummary[]
    },
    listFolders: async (workspaceId: string) => {
      asked.push(`folders:${workspaceId}`)
      return folders
    }
  }
}

describe('the folders a document is in', () => {
  test('are the names of the chain from the top down, read from the server', async () => {
    const server = client([{ id: 'summary', folderId: 'archive' }])
    expect(await readFolderTrail(server, 'design', 'summary')).toEqual(['Product', 'Archive'])
    expect(server.asked.toSorted()).toEqual(['documents:design', 'folders:design'])
  })

  test('are none for a document at the top of its workspace', async () => {
    expect(
      await readFolderTrail(client([{ id: 'loose', folderId: null }]), 'design', 'loose')
    ).toEqual([])
  })

  test('are none for a document the server does not list', async () => {
    expect(await readFolderTrail(client([]), 'design', 'gone')).toEqual([])
  })

  test('are none for a folder the server no longer lists', async () => {
    const server = client([{ id: 'summary', folderId: 'deleted' }])
    expect(await readFolderTrail(server, 'design', 'summary')).toEqual([])
  })
})

describe('the folders shown above an open document’s name', () => {
  const location = { providerId: 'openpencil-cloud', profileId: 'official', containerId: 'design' }
  const summary: StorageDocumentBinding = { ...location, documentId: 'summary' }
  let scope: EffectScope | null = null

  afterEach(() => scope?.stop())

  /** A trail whose reads answer from `answers` in turn: a list of names, or a failure. */
  function shownTrail(
    answers: (string[] | Promise<string[]> | Error)[],
    opened: StorageDocumentBinding = summary
  ) {
    const binding = shallowRef<StorageDocumentBinding | null>(opened)
    const reads: string[] = []
    scope = effectScope()
    const trail = scope.run(() =>
      useCloudFolderTrail(
        () => binding.value,
        async (current) => {
          reads.push(current.documentId)
          const answer = answers[reads.length - 1] ?? []
          if (answer instanceof Error) throw answer
          return answer
        }
      )
    )
    if (!trail) throw new Error('The trail was not made')
    return { binding, reads, trail }
  }

  /** Lets the reads a change started finish. */
  const settle = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })

  test('are read when the document opens, and again when Home organizes its workspace', async () => {
    const { reads, trail } = shownTrail([['Product'], ['Product', 'Archive']])
    await settle()
    expect(trail.value).toEqual(['Product'])

    emitStorageWorkspaceEvent({ ...location, kind: 'organized' })
    await settle()
    expect(trail.value).toEqual(['Product', 'Archive'])
    expect(reads).toEqual(['summary', 'summary'])
  })

  test('are not read again as the document is saved or synced', async () => {
    const { reads, trail } = shownTrail([['Product']])
    await settle()

    emitStorageWorkspaceEvent({ ...location, documentId: 'summary', kind: 'changed' })
    emitStorageWorkspaceEvent({ ...location, documentId: 'summary', kind: 'synced' })
    emitStorageWorkspaceEvent({ ...location, kind: 'changed' })
    await settle()
    expect(reads).toEqual(['summary'])
    expect(trail.value).toEqual(['Product'])
  })

  test('ignore what Home does to another document or another workspace', async () => {
    const { reads } = shownTrail([['Product']])
    await settle()

    emitStorageWorkspaceEvent({ ...location, documentId: 'other', kind: 'organized' })
    emitStorageWorkspaceEvent({ ...location, containerId: 'brand', kind: 'organized' })
    await settle()
    expect(reads).toEqual(['summary'])
  })

  test('stay as shown when a later read fails', async () => {
    const { trail } = shownTrail([['Product'], new TypeError('Failed to fetch')])
    await settle()

    emitStorageWorkspaceEvent({ ...location, kind: 'organized' })
    await settle()
    expect(trail.value).toEqual(['Product'])
  })

  test('go when another document takes the place, read or not', async () => {
    const { binding, trail } = shownTrail([['Product'], new TypeError('Failed to fetch')])
    await settle()

    binding.value = { ...location, documentId: 'roadmap' }
    await settle()
    expect(trail.value).toEqual([])
  })

  test('are kept while the same document is read again in the workspace it moved to', async () => {
    const answer = createDeferred<string[]>()
    const { binding, trail } = shownTrail([['Product'], answer.promise])
    await settle()

    binding.value = { ...summary, containerId: 'brand' }
    await settle()
    expect(trail.value).toEqual(['Product'])
    answer.resolve(['Archive'])
    await settle()
    expect(trail.value).toEqual(['Archive'])
  })

  test('go when the workspace it moved to cannot be read', async () => {
    const { binding, trail } = shownTrail([['Product'], new TypeError('Failed to fetch')])
    await settle()

    binding.value = { ...summary, containerId: 'brand' }
    await settle()
    expect(trail.value).toEqual([])
  })
})
