import { describe, expect, test } from 'bun:test'

import type { FolderRow } from '@/app/home/folders'
import {
  expandableIDs,
  expandedFor,
  folderNodeID,
  isBlockedLocation,
  locationNodeID,
  pickerPlaces,
  pickerTree,
  sameLocation,
  searchPickerTree,
  withDraftRow,
  workspaceNodeID,
  type FolderListing,
  type PickerNode,
  type PickerWorkspace
} from '@/app/home/folders/picker'

const folder = (id: string, name: string, parentId: string | null = null): FolderRow => ({
  id,
  name,
  parentId
})

function ready(...folders: FolderRow[]): FolderListing {
  return { state: 'ready', folders }
}

const designFolders = [
  folder('product', 'Product'),
  folder('archive', 'Archive', 'product'),
  folder('brand', 'Brand'),
  folder('logos', 'Logos', 'brand'),
  folder('old', 'Old', 'logos')
]
const design: PickerWorkspace = {
  key: 'official/design',
  label: 'Design team',
  listing: ready(...designFolders)
}
const personal: PickerWorkspace = {
  key: 'official/personal',
  label: 'Personal',
  listing: ready()
}

/** The tree as indented names, so a failing diff stays readable. */
function outline(nodes: readonly PickerNode[], depth = 0): string[] {
  return nodes.flatMap((node) => {
    const name =
      node.kind === 'workspace' || node.kind === 'folder'
        ? `${node.name}${node.kind === 'folder' && node.blocked ? ' (blocked)' : ''}`
        : node.kind
    const children = 'children' in node ? outline(node.children ?? [], depth + 1) : []
    return [`${'  '.repeat(depth)}${name}`, ...children]
  })
}

describe('the picker tree', () => {
  test('roots are workspaces and folders nest to any depth below them, sorted by name', () => {
    expect(outline(pickerTree([design, personal], null, 'en'))).toEqual([
      'Design team',
      '  Brand',
      '    Logos',
      '      Old',
      '  Product',
      '    Archive',
      'Personal'
    ])
  })

  test('a workspace not read yet has a loading row, and one that failed says so', () => {
    const tree = pickerTree(
      [
        { key: 'a', label: 'A', listing: { state: 'loading' } },
        { key: 'b', label: 'B', listing: { state: 'failed' } }
      ],
      null,
      'en'
    )
    expect(outline(tree)).toEqual(['A', '  loading', 'B', '  failed'])
  })

  test('lists a folder of the server that holds no document, as any other', () => {
    const tree = pickerTree([{ ...design, listing: ready(folder('idee', 'Idee')) }], null, 'en')
    expect(outline(tree)).toEqual(['Design team', '  Idee'])
  })

  test('two folders of one name stay two rows, each with its own place', () => {
    const tree = pickerTree(
      [
        {
          ...design,
          listing: ready(folder('p', 'Parent'), folder('x', 'Same', 'p'), folder('y', 'Same'))
        }
      ],
      null,
      'en'
    )
    const same = pickerPlaces(tree).filter((place) => place.name === 'Same')
    expect(same.map((place) => place.location.folderId)).toEqual(['x', 'y'])
    expect(new Set(same.map((place) => place.id)).size).toBe(2)
  })

  test('rows have stable IDs and the place they stand for', () => {
    const [workspace] = pickerTree([design], null, 'en')
    const places = pickerPlaces(workspace ? [workspace] : [])
    const archive = places.find((place) => place.name === 'Archive')
    expect(archive?.id).toBe(folderNodeID('official/design', 'archive'))
    expect(archive?.location).toEqual({ key: 'official/design', folderId: 'archive' })
    const root = places.find((place) => place.kind === 'workspace')
    expect(root?.id).toBe(workspaceNodeID('official/design'))
    expect(root?.location).toEqual({ key: 'official/design', folderId: null })
    expect(folderNodeID('official/design', null)).toBe(workspaceNodeID('official/design'))
  })

  test('marks the folder being moved and every folder inside it, in its own workspace only', () => {
    const blocked = { key: 'official/design', folderId: 'brand' }
    expect(outline(pickerTree([design, personal], blocked, 'en'))).toEqual([
      'Design team',
      '  Brand (blocked)',
      '    Logos (blocked)',
      '      Old (blocked)',
      '  Product',
      '    Archive',
      'Personal'
    ])
    const sameNames = { ...personal, listing: ready(folder('brand', 'Brand')) }
    expect(outline(pickerTree([design, sameNames], blocked, 'en')).slice(-2)).toEqual([
      'Personal',
      '  Brand'
    ])
  })

  test('sets a folder whose parent is not listed at the top of the workspace', () => {
    const tree = pickerTree(
      [{ ...design, listing: ready(folder('b', 'Lost', 'gone')) }],
      null,
      'en'
    )
    expect(outline(tree)).toEqual(['Design team', '  Lost'])
  })
})

describe('searching the picker', () => {
  const tree = pickerTree([design, personal], null, 'en')

  test('keeps what matches with the ancestors that lead to it', () => {
    expect(outline(searchPickerTree(tree, 'archive'))).toEqual([
      'Design team',
      '  Product',
      '    Archive'
    ])
  })

  test('keeps the place picked, whatever its name, so a folder just made shows', () => {
    const kept = { key: 'official/design', folderId: 'brand' }
    expect(outline(searchPickerTree(tree, 'archive', kept))).toEqual([
      'Design team',
      '  Brand',
      '  Product',
      '    Archive'
    ])
  })

  test('matches a workspace by its name', () => {
    expect(outline(searchPickerTree(tree, 'person'))).toEqual(['Personal'])
  })

  test('ignores case and accents', () => {
    const accented = pickerTree(
      [
        {
          key: 'w',
          label: 'Équipe Créative',
          listing: ready(folder('cafe', 'Café'), folder('menu', 'Menu', 'cafe'))
        }
      ],
      null,
      'fr'
    )
    expect(outline(searchPickerTree(accented, 'cafe'))).toEqual(['Équipe Créative', '  Café'])
    expect(outline(searchPickerTree(accented, 'EQUIPE'))).toEqual(['Équipe Créative'])
  })

  test('a blank search keeps everything', () => {
    expect(searchPickerTree(tree, '  ')).toEqual(tree)
  })

  test('nothing matches nothing', () => {
    expect(searchPickerTree(tree, 'zzz')).toEqual([])
  })

  test('a workspace still loading stays, so a search never reads as empty too soon', () => {
    const loading = pickerTree(
      [{ key: 'a', label: 'A', listing: { state: 'loading' } }],
      null,
      'en'
    )
    expect(outline(searchPickerTree(loading, 'zzz'))).toEqual(['A', '  loading'])
  })

  test('lists the rows to open to show what matched', () => {
    const found = searchPickerTree(tree, 'old')
    expect(expandableIDs(found)).toEqual([
      workspaceNodeID('official/design'),
      folderNodeID('official/design', 'brand'),
      folderNodeID('official/design', 'logos')
    ])
  })
})

describe('where the picker opens', () => {
  const folders = [folder('a', 'A'), folder('b', 'B', 'a')]

  test('on the document’s own workspace and every folder down to it', () => {
    expect(expandedFor({ key: 'w', folderId: 'b' }, folders)).toEqual([
      workspaceNodeID('w'),
      folderNodeID('w', 'a'),
      folderNodeID('w', 'b')
    ])
    expect(expandedFor({ key: 'w', folderId: null }, folders)).toEqual([workspaceNodeID('w')])
    expect(expandedFor(null, folders)).toEqual([])
  })

  test('on the workspace alone until its folders are read', () => {
    expect(expandedFor({ key: 'w', folderId: 'b' })).toEqual([workspaceNodeID('w')])
  })

  test('places are compared by workspace and folder', () => {
    expect(sameLocation({ key: 'w', folderId: 'a' }, { key: 'w', folderId: 'a' })).toBe(true)
    expect(sameLocation({ key: 'w', folderId: 'a' }, { key: 'v', folderId: 'a' })).toBe(false)
    expect(sameLocation({ key: 'w', folderId: 'a' }, { key: 'w', folderId: 'b' })).toBe(false)
    expect(sameLocation({ key: 'w', folderId: null }, { key: 'w', folderId: null })).toBe(true)
    expect(sameLocation(null, null)).toBe(false)
    expect(locationNodeID({ key: 'w', folderId: 'a' })).toBe(folderNodeID('w', 'a'))
  })
})

describe('naming a new folder', () => {
  const tree = pickerTree([design], null, 'en')

  test('puts the naming row first inside the place asked about', () => {
    const withDraft = withDraftRow(tree, { key: 'official/design', folderId: 'product' })
    expect(outline(withDraft)).toEqual([
      'Design team',
      '  Brand',
      '    Logos',
      '      Old',
      '  Product',
      '    draft',
      '    Archive'
    ])
  })

  test('puts it in a workspace’s top level too', () => {
    const withDraft = withDraftRow(tree, { key: 'official/design', folderId: null })
    expect(outline(withDraft).slice(0, 2)).toEqual(['Design team', '  draft'])
  })
})

describe('a folder being moved', () => {
  const folders = [
    folder('a', 'A'),
    folder('b', 'B', 'a'),
    folder('c', 'C', 'b'),
    folder('bc', 'BC', 'a')
  ]
  const blocked = { key: 'ws', folderId: 'b' }

  test('blocks itself and the folders inside it, in its own workspace', () => {
    expect(isBlockedLocation({ key: 'ws', folderId: 'b' }, blocked, folders)).toBe(true)
    expect(isBlockedLocation({ key: 'ws', folderId: 'c' }, blocked, folders)).toBe(true)
  })

  test('blocks no other place', () => {
    expect(isBlockedLocation({ key: 'ws', folderId: 'a' }, blocked, folders)).toBe(false)
    expect(isBlockedLocation({ key: 'ws', folderId: null }, blocked, folders)).toBe(false)
    expect(isBlockedLocation({ key: 'ws', folderId: 'bc' }, blocked, folders)).toBe(false)
    expect(isBlockedLocation({ key: 'other', folderId: 'b' }, blocked, folders)).toBe(false)
    expect(isBlockedLocation({ key: 'ws', folderId: 'b' }, null, folders)).toBe(false)
  })
})
