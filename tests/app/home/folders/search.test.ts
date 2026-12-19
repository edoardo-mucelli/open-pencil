import { describe, expect, test } from 'bun:test'

import { buildFolderTree, type FolderNode, type FolderRow } from '@/app/home/folders'
import { searchFolderTree, searchOpenFolderIDs } from '@/app/home/folders/search'

interface Doc {
  id: string
  name: string
  folderId: string | null
}

const folder = (id: string, name: string, parentId: string | null = null): FolderRow => ({
  id,
  name,
  parentId
})
const doc = (id: string, name: string, folderId: string | null = null): Doc => ({
  id,
  name,
  folderId
})

const folders = [
  folder('doop', 'Doop'),
  folder('flash', 'Flashcards', 'doop'),
  folder('archive', 'Archive', 'doop'),
  folder('research', 'Research', 'archive'),
  folder('product', 'Product'),
  folder('ideas', 'Ideas')
]
const docs = [
  doc('1', 'Card 1 of 4', 'flash'),
  doc('2', 'Card 2 of 4', 'flash'),
  doc('3', 'Onboarding', 'archive'),
  doc('4', 'Interviews', 'research'),
  doc('5', 'Interview notes', 'research'),
  doc('6', 'Roadmap', 'product'),
  doc('7', 'Loose card'),
  doc('8', 'Loose page')
]
const tree = buildFolderTree(docs, folders, {
  nameOf: (item) => item.name,
  folderOf: (item) => item.folderId,
  locale: 'en'
})

/** A folder as the names it holds, so a failing diff stays small. */
function outline(node: FolderNode<Doc>): unknown {
  return {
    name: node.name,
    count: node.count,
    folders: node.folders.map(outline),
    documents: node.documents.map((entry) => entry.label)
  }
}

describe('searchFolderTree', () => {
  test('keeps every folder in its place and only the documents that match inside', () => {
    const found = searchFolderTree(tree, 'interview')
    expect(found.folders.map(outline)).toEqual([
      {
        name: 'Doop',
        count: 2,
        folders: [
          {
            name: 'Archive',
            count: 2,
            folders: [
              {
                name: 'Research',
                count: 2,
                folders: [],
                documents: ['Interviews', 'Interview notes']
              }
            ],
            documents: []
          },
          { name: 'Flashcards', count: 0, folders: [], documents: [] }
        ],
        documents: []
      },
      { name: 'Ideas', count: 0, folders: [], documents: [] },
      { name: 'Product', count: 0, folders: [], documents: [] }
    ])
  })

  test('filters the documents at the top the same way', () => {
    expect(searchFolderTree(tree, 'card').documents.map((entry) => entry.label)).toEqual([
      'Loose card'
    ])
    expect(searchFolderTree(tree, 'nothing like it').documents).toEqual([])
  })

  test('shows all of a folder whose name matches, its subfolders included', () => {
    const found = searchFolderTree(tree, 'archive')
    const doop = found.folders.find((node) => node.name === 'Doop')
    expect(doop && outline(doop)).toEqual({
      name: 'Doop',
      count: 3,
      folders: [
        {
          name: 'Archive',
          count: 3,
          folders: [
            {
              name: 'Research',
              count: 2,
              folders: [],
              documents: ['Interviews', 'Interview notes']
            }
          ],
          documents: ['Onboarding']
        },
        { name: 'Flashcards', count: 0, folders: [], documents: [] }
      ],
      documents: []
    })
  })

  test('takes a query already folded, and folds the names it reads', () => {
    const found = searchFolderTree(tree, 'roadmap')
    expect(found.folders.find((node) => node.name === 'Product')?.count).toBe(1)
  })

  test('leaves the tree as it is for an empty query', () => {
    expect(searchFolderTree(tree, '')).toBe(tree)
  })

  test('does not change the tree it was given', () => {
    searchFolderTree(tree, 'interview')
    expect(tree.folders.find((node) => node.name === 'Doop')?.count).toBe(5)
    expect(tree.documents).toHaveLength(2)
  })
})

describe('searchOpenFolderIDs', () => {
  test('opens the folders a match is in, and every folder above them', () => {
    expect([...searchOpenFolderIDs(searchFolderTree(tree, 'interview'))].toSorted()).toEqual([
      'archive',
      'doop',
      'research'
    ])
  })

  test('opens nothing when nothing matches in a folder', () => {
    expect(searchOpenFolderIDs(searchFolderTree(tree, 'loose'))).toEqual(new Set())
  })
})
