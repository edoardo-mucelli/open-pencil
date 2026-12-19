import { describe, expect, test } from 'bun:test'

import {
  expandableIDs,
  expandedFor,
  folderExists,
  folderNodeID,
  isBlockedLocation,
  locationNodeID,
  pickerPlaces,
  pickerTree,
  sameLocation,
  searchPickerTree,
  withDraftRow,
  withMadeFolder,
  workspaceNodeID,
  type FolderListing,
  type PickerNode,
  type PickerWorkspace
} from '@/app/home/folders/picker'

function ready(names: string[], empty: string[][] = []): FolderListing {
  return { state: 'ready', names, empty }
}

const designNames = [
  'Product / Archive / Course summary',
  'Product / Roadmap',
  'Brand / Logos / Old / Mark',
  'Loose'
]
const design: PickerWorkspace = {
  key: 'official/design',
  label: 'Design team',
  listing: ready(designNames)
}
const personal: PickerWorkspace = {
  key: 'official/personal',
  label: 'Personal',
  listing: ready([])
}

/** The tree as indented names, so a failing diff stays readable. */
function outline(nodes: readonly PickerNode[], depth = 0): string[] {
  return nodes.flatMap((node) => {
    const name =
      node.kind === 'workspace' || node.kind === 'folder'
        ? `${node.name}${node.kind === 'folder' && node.empty ? ' (empty)' : ''}`
        : node.kind
    const children = 'children' in node ? outline(node.children ?? [], depth + 1) : []
    return [`${'  '.repeat(depth)}${name}`, ...children]
  })
}

describe('the picker tree', () => {
  test('roots are workspaces and folders nest to any depth below them', () => {
    expect(outline(pickerTree([design, personal], {}, 'en'))).toEqual([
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
      {},
      'en'
    )
    expect(outline(tree)).toEqual(['A', '  loading', 'B', '  failed'])
  })

  test('folders made in the dialog and remembered empty folders join the real ones', () => {
    const tree = pickerTree(
      [{ ...design, listing: ready(designNames, [['Remembered']]) }],
      { [design.key]: [['Product', 'Archive', 'Fresh']] },
      'en'
    )
    expect(outline(tree)).toEqual([
      'Design team',
      '  Brand',
      '    Logos',
      '      Old',
      '  Product',
      '    Archive',
      '      Fresh (empty)',
      '  Remembered (empty)'
    ])
  })

  test('an empty folder a document is in is not marked empty', () => {
    const tree = pickerTree([{ ...design, listing: ready(['A / File'], [['A']]) }], {}, 'en')
    expect(outline(tree)).toEqual(['Design team', '  A'])
  })

  test('rows have stable IDs and the location they stand for', () => {
    const [workspace] = pickerTree([design], {}, 'en')
    const places = pickerPlaces(workspace ? [workspace] : [])
    const archive = places.find((place) => place.name === 'Archive')
    expect(archive?.id).toBe(folderNodeID('official/design', ['Product', 'Archive']))
    expect(archive?.location).toEqual({ key: 'official/design', path: ['Product', 'Archive'] })
    expect(workspace?.id).toBe(workspaceNodeID('official/design'))
    expect(folderNodeID('official/design', [])).toBe(workspaceNodeID('official/design'))
  })
})

describe('searching the picker', () => {
  const tree = pickerTree([design, personal], {}, 'en')

  test('keeps what matches with the ancestors that lead to it', () => {
    expect(outline(searchPickerTree(tree, 'archive'))).toEqual([
      'Design team',
      '  Product',
      '    Archive'
    ])
  })

  test('keeps the place picked, whatever its name, so a folder just made shows', () => {
    const kept = { key: 'official/design', path: ['Brand'] }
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
      [{ key: 'w', label: 'Équipe Créative', listing: ready(['Café / Menu']) }],
      {},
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
    const loading = pickerTree([{ key: 'a', label: 'A', listing: { state: 'loading' } }], {}, 'en')
    expect(outline(searchPickerTree(loading, 'zzz'))).toEqual(['A', '  loading'])
  })

  test('lists the rows to open to show what matched', () => {
    const found = searchPickerTree(tree, 'old')
    expect(expandableIDs(found)).toEqual([
      workspaceNodeID('official/design'),
      folderNodeID('official/design', ['Brand']),
      folderNodeID('official/design', ['Brand', 'Logos'])
    ])
  })
})

describe('where the picker opens', () => {
  test('on the document’s own workspace and every folder down to it', () => {
    expect(expandedFor({ key: 'w', path: ['A', 'B'] })).toEqual([
      workspaceNodeID('w'),
      folderNodeID('w', ['A']),
      folderNodeID('w', ['A', 'B'])
    ])
    expect(expandedFor({ key: 'w', path: [] })).toEqual([workspaceNodeID('w')])
    expect(expandedFor(null)).toEqual([])
  })

  test('places are compared by workspace and whole folder path', () => {
    expect(sameLocation({ key: 'w', path: ['A'] }, { key: 'w', path: ['A'] })).toBe(true)
    expect(sameLocation({ key: 'w', path: ['A'] }, { key: 'v', path: ['A'] })).toBe(false)
    expect(sameLocation({ key: 'w', path: ['A'] }, { key: 'w', path: ['A', 'B'] })).toBe(false)
    expect(sameLocation(null, null)).toBe(false)
    expect(locationNodeID({ key: 'w', path: ['A'] })).toBe(folderNodeID('w', ['A']))
  })
})

describe('naming a new folder', () => {
  const tree = pickerTree([design], {}, 'en')

  test('puts the naming row first inside the place asked about', () => {
    const withDraft = withDraftRow(tree, { key: 'official/design', path: ['Product'] })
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
    const withDraft = withDraftRow(tree, { key: 'official/design', path: [] })
    expect(outline(withDraft).slice(0, 2)).toEqual(['Design team', '  draft'])
  })

  test('knows a folder that is there already, to pick it instead', () => {
    const parent = { key: 'official/design', path: ['Product'] }
    expect(folderExists(tree, parent, 'Archive')).toBe(true)
    expect(folderExists(tree, parent, 'Fresh')).toBe(false)
    expect(folderExists(tree, { key: 'official/design', path: [] }, 'Product')).toBe(true)
  })

  test('remembers a made folder once, per workspace', () => {
    const place = { key: 'w', path: ['A', 'New'] }
    const once = withMadeFolder({}, place)
    expect(once).toEqual({ w: [['A', 'New']] })
    expect(withMadeFolder(once, place)).toEqual({ w: [['A', 'New']] })
    expect(withMadeFolder(once, { key: 'v', path: ['Z'] })).toEqual({
      w: [['A', 'New']],
      v: [['Z']]
    })
    expect(withMadeFolder(once, { key: 'w', path: [] })).toEqual({ w: [['A', 'New']] })
  })
})

describe('a folder being moved', () => {
  const blocked = { key: 'ws', path: ['A', 'B'] }

  test('blocks itself and the folders inside it, in its own workspace', () => {
    expect(isBlockedLocation({ key: 'ws', path: ['A', 'B'] }, blocked)).toBe(true)
    expect(isBlockedLocation({ key: 'ws', path: ['A', 'B', 'C'] }, blocked)).toBe(true)
  })

  test('blocks no other place', () => {
    expect(isBlockedLocation({ key: 'ws', path: ['A'] }, blocked)).toBe(false)
    expect(isBlockedLocation({ key: 'ws', path: [] }, blocked)).toBe(false)
    expect(isBlockedLocation({ key: 'ws', path: ['A', 'BC'] }, blocked)).toBe(false)
    expect(isBlockedLocation({ key: 'other', path: ['A', 'B'] }, blocked)).toBe(false)
    expect(isBlockedLocation({ key: 'ws', path: ['A', 'B'] }, null)).toBe(false)
  })
})
