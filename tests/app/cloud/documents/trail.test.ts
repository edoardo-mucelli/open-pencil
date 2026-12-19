import { describe, expect, test } from 'bun:test'

import type { DocumentFolder, DocumentSummary } from '@open-pencil/cloud/contract'

import { readFolderTrail } from '@/app/cloud/documents/trail'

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
