import { describe, expect, test } from 'bun:test'

import { groupDocumentsByFolder, type DocumentFolder } from '@/app/home/folders'

interface Doc {
  id: string
  name: string
}

function group(...names: string[]) {
  return groupDocumentsByFolder(
    names.map((name, index): Doc => ({ id: String(index), name })),
    (doc) => doc.name,
    'en'
  )
}

/** A folder as the names it holds, so a failing diff stays small. */
function outline(folder: DocumentFolder<Doc>): unknown {
  return {
    path: folder.path,
    count: folder.count,
    folders: folder.folders.map(outline),
    documents: folder.documents.map((entry) => entry.label)
  }
}

describe('groupDocumentsByFolder', () => {
  test('keeps a name without a separator at the top, whole', () => {
    const tree = group('Loose document')
    expect(tree.folders).toEqual([])
    expect(tree.documents.map((entry) => entry.label)).toEqual(['Loose document'])
  })

  test('puts a document in the folder before the separator', () => {
    const tree = group('Product / Roadmap')
    expect(tree.documents).toEqual([])
    expect(tree.folders.map(outline)).toEqual([
      { path: 'Product', count: 1, folders: [], documents: ['Roadmap'] }
    ])
  })

  test('nests a third part as a subfolder', () => {
    const tree = group('Doop / Archive / Onboarding', 'Doop / Brand')
    expect(tree.folders.map(outline)).toEqual([
      {
        path: 'Doop',
        count: 2,
        folders: [{ path: 'Doop / Archive', count: 1, folders: [], documents: ['Onboarding'] }],
        documents: ['Brand']
      }
    ])
  })

  test('nests to any depth, the last part being the label', () => {
    const tree = group('A / B / C / D', 'A / B / C / E / F')
    const [a] = tree.folders
    const b = a?.folders[0]
    const c = b?.folders[0]
    expect(tree.folders.map(outline)).toEqual([
      {
        path: 'A',
        count: 2,
        folders: [
          {
            path: 'A / B',
            count: 2,
            folders: [
              {
                path: 'A / B / C',
                count: 2,
                folders: [{ path: 'A / B / C / E', count: 1, folders: [], documents: ['F'] }],
                documents: ['D']
              }
            ],
            documents: []
          }
        ],
        documents: []
      }
    ])
    expect(c?.segments).toEqual(['A', 'B', 'C'])
  })

  test('shows empty folders, to any depth, without counting documents in them', () => {
    const docs: Doc[] = [{ id: '1', name: 'A / Existing' }]
    const tree = groupDocumentsByFolder(docs, (doc) => doc.name, 'en', [
      ['A', 'New', 'Deeper'],
      ['B']
    ])
    expect(tree.folders.map(outline)).toEqual([
      {
        path: 'A',
        count: 1,
        folders: [
          {
            path: 'A / New',
            count: 0,
            folders: [{ path: 'A / New / Deeper', count: 0, folders: [], documents: [] }],
            documents: []
          }
        ],
        documents: ['Existing']
      },
      { path: 'B', count: 0, folders: [], documents: [] }
    ])
  })

  test('an empty folder a document already made adds nothing', () => {
    const tree = group('A / B / File')
    const again = groupDocumentsByFolder(
      [{ id: '1', name: 'A / B / File' }],
      (doc) => doc.name,
      'en',
      [['A', 'B']]
    )
    expect(again.folders.map(outline)).toEqual(tree.folders.map(outline))
  })

  test('does not split on a slash without spaces around it', () => {
    const tree = group('A/B', 'A /B', 'A/ B')
    expect(tree.folders).toEqual([])
    expect(tree.documents.map((entry) => entry.label)).toEqual(['A/B', 'A /B', 'A/ B'])
  })

  test('ignores empty and blank parts', () => {
    const tree = group('A / ', ' / A', 'A /  / B', 'A /    / B', ' /  / ')
    expect(tree.folders.map(outline)).toEqual([
      { path: 'A', count: 2, folders: [], documents: ['B', 'B'] }
    ])
    expect(tree.documents.map((entry) => entry.label)).toEqual(['A', 'A', ' /  / '])
  })

  test('trims the parts', () => {
    const tree = group('  Team  /  File  ')
    expect(tree.folders.map(outline)).toEqual([
      { path: 'Team', count: 1, folders: [], documents: ['File'] }
    ])
  })

  test('sorts folders and subfolders by name, and keeps documents in the order given', () => {
    const tree = group(
      'Zeta / z2',
      'Alpha / Zed / x',
      'Alpha / Beta / y',
      'Alpha / second',
      'Alpha / first',
      'Zeta / z1'
    )
    expect(tree.folders.map((folder) => folder.path)).toEqual(['Alpha', 'Zeta'])
    const alpha = tree.folders[0]
    expect(alpha?.folders.map((folder) => folder.path)).toEqual(['Alpha / Beta', 'Alpha / Zed'])
    expect(alpha?.documents.map((entry) => entry.label)).toEqual(['second', 'first'])
    expect(tree.folders[1]?.documents.map((entry) => entry.label)).toEqual(['z2', 'z1'])
  })

  test('counts the documents of subfolders in their folder', () => {
    const tree = group('A / B / 1', 'A / B / 2', 'A / C / 3', 'A / 4', 'Other')
    const [folder] = tree.folders
    expect(folder?.count).toBe(4)
    expect(folder?.folders.map((subfolder) => subfolder.count)).toEqual([2, 1])
  })

  test('hands back the items themselves, in input order at the top', () => {
    const docs: Doc[] = [
      { id: '1', name: 'Second' },
      { id: '2', name: 'A / In folder' },
      { id: '3', name: 'First' }
    ]
    const tree = groupDocumentsByFolder(docs, (doc) => doc.name, 'en')
    expect(tree.documents.map((entry) => entry.item.id)).toEqual(['1', '3'])
    expect(tree.folders[0]?.documents[0]?.item).toBe(docs[1])
  })
})
