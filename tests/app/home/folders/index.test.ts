import { describe, expect, test } from 'bun:test'

import {
  buildFolderTree,
  folderChain,
  folderSubtreeIDs,
  isBlankName,
  type FolderNode,
  type FolderRow
} from '@/app/home/folders'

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

function group(docs: Doc[], folders: FolderRow[], locale = 'en') {
  return buildFolderTree(docs, folders, {
    nameOf: (item) => item.name,
    folderOf: (item) => item.folderId,
    locale
  })
}

/** A folder as the names it holds, so a failing diff stays small. */
function outline(node: FolderNode<Doc>): unknown {
  return {
    id: node.id,
    name: node.name,
    count: node.count,
    folders: node.folders.map(outline),
    documents: node.documents.map((entry) => entry.label)
  }
}

describe('buildFolderTree', () => {
  test('keeps a document with no folder at the top, under its name as it is', () => {
    const tree = group([doc('1', 'Product / Loose document')], [])
    expect(tree.folders).toEqual([])
    expect(tree.documents.map((entry) => entry.label)).toEqual(['Product / Loose document'])
  })

  test('puts a document in its folder, whatever its name holds', () => {
    const tree = group(
      [doc('1', 'Q1 / Q2 plan', 'a'), doc('2', 'Roadmap', 'a')],
      [folder('a', 'Product')]
    )
    expect(tree.documents).toEqual([])
    expect(tree.folders.map(outline)).toEqual([
      { id: 'a', name: 'Product', count: 2, folders: [], documents: ['Q1 / Q2 plan', 'Roadmap'] }
    ])
  })

  test('nests folders by parent to any depth, and counts what is below in each folder', () => {
    const tree = group(
      [doc('1', 'D', 'c'), doc('2', 'F', 'e'), doc('3', 'Brand', 'a')],
      [
        folder('a', 'A'),
        folder('b', 'B', 'a'),
        folder('c', 'C', 'b'),
        folder('e', 'E', 'c'),
        folder('z', 'Z')
      ]
    )
    expect(tree.folders.map(outline)).toEqual([
      {
        id: 'a',
        name: 'A',
        count: 3,
        folders: [
          {
            id: 'b',
            name: 'B',
            count: 2,
            folders: [
              {
                id: 'c',
                name: 'C',
                count: 2,
                folders: [{ id: 'e', name: 'E', count: 1, folders: [], documents: ['F'] }],
                documents: ['D']
              }
            ],
            documents: []
          }
        ],
        documents: ['Brand']
      },
      { id: 'z', name: 'Z', count: 0, folders: [], documents: [] }
    ])
  })

  test('shows a folder with no document, the way an empty one is on the server', () => {
    const tree = group([], [folder('a', 'Idee')])
    expect(tree.folders.map(outline)).toEqual([
      { id: 'a', name: 'Idee', count: 0, folders: [], documents: [] }
    ])
  })

  test('tells apart two folders of one name by their IDs', () => {
    const tree = group(
      [doc('1', 'One', 'x'), doc('2', 'Two', 'y')],
      [folder('p', 'Parent'), folder('x', 'Same', 'p'), folder('y', 'Same')]
    )
    const parent = tree.folders.find((node) => node.id === 'p')
    const top = tree.folders.find((node) => node.id === 'y')
    expect(parent?.folders[0]?.documents.map((entry) => entry.label)).toEqual(['One'])
    expect(top?.documents.map((entry) => entry.label)).toEqual(['Two'])
  })

  test('sorts folders and subfolders by name, and keeps documents in the order given', () => {
    const tree = group(
      [
        doc('1', 'z2', 'zeta'),
        doc('2', 'second', 'alpha'),
        doc('3', 'first', 'alpha'),
        doc('4', 'z1', 'zeta')
      ],
      [
        folder('zeta', 'Zeta'),
        folder('zed', 'Zed', 'alpha'),
        folder('alpha', 'Alpha'),
        folder('beta', 'Beta', 'alpha')
      ]
    )
    expect(tree.folders.map((node) => node.name)).toEqual(['Alpha', 'Zeta'])
    expect(tree.folders[0]?.folders.map((node) => node.name)).toEqual(['Beta', 'Zed'])
    expect(tree.folders[0]?.documents.map((entry) => entry.label)).toEqual(['second', 'first'])
    expect(tree.folders[1]?.documents.map((entry) => entry.label)).toEqual(['z2', 'z1'])
  })

  test('sorts by the locale it is given', () => {
    const folders = [folder('a', 'Zebra'), folder('b', 'Ångström'), folder('c', 'Apple')]
    expect(group([], folders, 'sv').folders.map((node) => node.name)).toEqual([
      'Apple',
      'Zebra',
      'Ångström'
    ])
    expect(group([], folders, 'en').folders.map((node) => node.name)).toEqual([
      'Ångström',
      'Apple',
      'Zebra'
    ])
  })

  test('hands back the items themselves, in input order at the top', () => {
    const docs = [doc('1', 'Second'), doc('2', 'In folder', 'a'), doc('3', 'First')]
    const tree = group(docs, [folder('a', 'A')])
    expect(tree.documents.map((entry) => entry.item.id)).toEqual(['1', '3'])
    expect(tree.folders[0]?.documents[0]?.item).toBe(docs[1])
  })

  test('sets a document aside at the top when its folder is not listed', () => {
    const tree = group([doc('1', 'Lost', 'gone')], [folder('a', 'A')])
    expect(tree.documents.map((entry) => entry.label)).toEqual(['Lost'])
    expect(tree.folders[0]?.count).toBe(0)
  })

  test('sets a folder aside at the top when its parent is not listed', () => {
    const tree = group([doc('1', 'File', 'b')], [folder('b', 'B', 'gone')])
    expect(tree.folders.map(outline)).toEqual([
      { id: 'b', name: 'B', count: 1, folders: [], documents: ['File'] }
    ])
  })

  test('does not loop on data that makes a folder its own ancestor', () => {
    const tree = group(
      [doc('1', 'File', 'a')],
      [folder('a', 'A', 'b'), folder('b', 'B', 'a'), folder('s', 'Self', 's')]
    )
    // The two that hold each other are out of reach, which is better than a page that never ends.
    expect(tree.folders.map((node) => node.id)).toEqual(['s'])
  })
})

describe('folderSubtreeIDs', () => {
  const folders = [
    folder('a', 'A'),
    folder('b', 'B', 'a'),
    folder('c', 'C', 'b'),
    folder('d', 'D'),
    folder('e', 'E', 'd')
  ]

  test('is the folder and every folder below it', () => {
    expect([...folderSubtreeIDs(folders, 'a')].toSorted()).toEqual(['a', 'b', 'c'])
    expect([...folderSubtreeIDs(folders, 'c')]).toEqual(['c'])
  })

  test('is the folder alone when the list does not hold it', () => {
    expect([...folderSubtreeIDs(folders, 'x')]).toEqual(['x'])
  })
})

describe('folderChain', () => {
  const folders = [folder('a', 'Product'), folder('b', 'Archive', 'a'), folder('c', '2025', 'b')]

  test('lists the folders from the top down that lead to a folder, itself last', () => {
    expect(folderChain(folders, 'c').map((node) => node.name)).toEqual([
      'Product',
      'Archive',
      '2025'
    ])
    expect(folderChain(folders, 'a').map((node) => node.name)).toEqual(['Product'])
  })

  test('is empty for the top of a workspace and for a folder the list lacks', () => {
    expect(folderChain(folders, null)).toEqual([])
    expect(folderChain(folders, 'gone')).toEqual([])
  })

  test('stops at a loop in the data', () => {
    const loop = [folder('a', 'A', 'b'), folder('b', 'B', 'a')]
    expect(folderChain(loop, 'a').map((node) => node.name)).toEqual(['B', 'A'])
  })
})

describe('a name typed for a folder or a document', () => {
  test('is blank when it holds nothing but space', () => {
    expect(isBlankName('')).toBe(true)
    expect(isBlankName('  \t ')).toBe(true)
  })

  test('is anything else, a slash included', () => {
    expect(isBlankName('Q1/Q2')).toBe(false)
    expect(isBlankName('A / B')).toBe(false)
  })
})
