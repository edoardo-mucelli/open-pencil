import { describe, expect, test } from 'bun:test'

import { CLOUD_MOVE_DOCUMENTS_MAX } from '@open-pencil/cloud/contract'

import { buildFolderTree } from '@/app/home/folders'
import {
  pickCard,
  pruneSelected,
  selectRange,
  toggleSelected,
  visibleDocumentIDs
} from '@/app/home/selection'

describe('toggling a card', () => {
  test('adds it, and takes it off when it is in', () => {
    expect(toggleSelected([], 'a')).toEqual({ selected: ['a'], limited: false })
    expect(toggleSelected(['a', 'b'], 'c').selected).toEqual(['a', 'b', 'c'])
    expect(toggleSelected(['a', 'b'], 'a')).toEqual({ selected: ['b'], limited: false })
  })

  test('turns a card away once the most is selected, but lets one off', () => {
    const full = Array.from({ length: CLOUD_MOVE_DOCUMENTS_MAX }, (_, index) => `d${index}`)
    expect(toggleSelected(full, 'extra')).toEqual({ selected: full, limited: true })
    expect(toggleSelected(full, 'd3').selected).toHaveLength(CLOUD_MOVE_DOCUMENTS_MAX - 1)
    expect(toggleSelected(full, 'd3').limited).toBe(false)
  })

  test('does not change the selection it was given', () => {
    const before = ['a']
    toggleSelected(before, 'b')
    expect(before).toEqual(['a'])
  })
})

describe('selecting a range', () => {
  const order = ['a', 'b', 'c', 'd', 'e']

  test('takes the cards from the anchor to the target, both included, in either direction', () => {
    expect(selectRange([], order, 'b', 'd').selected).toEqual(['b', 'c', 'd'])
    expect(selectRange([], order, 'd', 'b').selected).toEqual(['d', 'c', 'b'])
  })

  test('adds to what is selected, once each', () => {
    expect(selectRange(['e', 'c'], order, 'b', 'd').selected).toEqual(['e', 'c', 'b', 'd'])
  })

  test('takes the target alone when there is no anchor, or the anchor is not shown', () => {
    expect(selectRange([], order, null, 'c').selected).toEqual(['c'])
    expect(selectRange([], order, 'gone', 'c').selected).toEqual(['c'])
  })

  test('leaves the selection as it is for a target that is not shown', () => {
    expect(selectRange(['a'], order, 'a', 'gone')).toEqual({ selected: ['a'], limited: false })
  })

  test('stops at the most, taking the cards nearest the anchor first', () => {
    const long = Array.from({ length: 150 }, (_, index) => `d${index}`)
    const range = selectRange([], long, 'd10', 'd149')
    expect(range.limited).toBe(true)
    expect(range.selected).toHaveLength(CLOUD_MOVE_DOCUMENTS_MAX)
    expect(range.selected[0]).toBe('d10')
    expect(range.selected.at(-1)).toBe('d109')
  })

  test('a range that fits is not limited', () => {
    expect(selectRange([], order, 'a', 'e').limited).toBe(false)
  })
})

describe('clicking cards', () => {
  const order = ['a', 'b', 'c', 'd', 'e']

  test('a Shift click ranges from the card a Ctrl click picked, without reading the selection back', () => {
    const first = pickCard([], order, null, 'b', false)
    expect(first).toEqual({ selected: ['b'], limited: false, anchor: 'b' })
    expect(pickCard(first.selected, order, first.anchor, 'd', true).selected).toEqual([
      'b',
      'c',
      'd'
    ])
  })

  test('a Shift click keeps the anchor where the range began', () => {
    expect(pickCard(['b'], order, 'b', 'd', true).anchor).toBe('b')
    expect(pickCard([], order, null, 'c', true)).toEqual({
      selected: ['c'],
      limited: false,
      anchor: 'c'
    })
  })

  test('taking a card off leaves the anchor where it was', () => {
    expect(pickCard(['b', 'd'], order, 'd', 'b', false)).toEqual({
      selected: ['d'],
      limited: false,
      anchor: 'd'
    })
  })
})

describe('what is still listed', () => {
  test('drops the IDs that are gone and keeps the order', () => {
    expect(pruneSelected(['c', 'a', 'x'], ['a', 'b', 'c'])).toEqual(['c', 'a'])
    expect(pruneSelected([], ['a'])).toEqual([])
  })
})

describe('the cards in the order they are drawn', () => {
  const folders = [
    { id: 'product', parentId: null, name: 'Product' },
    { id: 'archive', parentId: 'product', name: 'Archive' },
    { id: 'brand', parentId: null, name: 'Brand' },
    { id: 'empty', parentId: null, name: 'Empty' }
  ]
  const documents = [
    { id: 'loose', name: 'Loose', folderId: null },
    { id: 'roadmap', name: 'Roadmap', folderId: 'product' },
    { id: 'summary', name: 'Summary', folderId: 'archive' },
    { id: 'logo', name: 'Logo', folderId: 'brand' }
  ]
  const tree = buildFolderTree(documents, folders, {
    nameOf: (document) => document.name,
    folderOf: (document) => document.folderId,
    locale: 'en'
  })
  const ids = (open: string[]) =>
    visibleDocumentIDs(
      tree,
      (document) => document.id,
      (folderId) => open.includes(folderId)
    )

  test('lists a folder’s subfolders before its documents, and loose documents last', () => {
    expect(ids(['brand', 'product', 'archive', 'empty'])).toEqual([
      'logo',
      'summary',
      'roadmap',
      'loose'
    ])
  })

  test('leaves out what a closed folder hides', () => {
    expect(ids([])).toEqual(['loose'])
    expect(ids(['product'])).toEqual(['roadmap', 'loose'])
  })

  test('a folder is open by its ID, so renaming it keeps it open', () => {
    const renamed = buildFolderTree(
      documents,
      folders.map((folder) => (folder.id === 'product' ? { ...folder, name: 'Products' } : folder)),
      {
        nameOf: (document) => document.name,
        folderOf: (document) => document.folderId,
        locale: 'en'
      }
    )
    expect(
      visibleDocumentIDs(
        renamed,
        (document) => document.id,
        (folderId) => folderId === 'product'
      )
    ).toEqual(['roadmap', 'loose'])
  })
})
