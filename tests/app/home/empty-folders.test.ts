import { describe, expect, test } from 'bun:test'

import {
  parseEmptyFolders,
  stillEmptyFolders,
  withEmptyFolder,
  withMovedEmptyFolder,
  withRenamedEmptyFolder,
  withoutEmptyFolder
} from '@/app/home/empty-folders'

describe('empty folders waiting for a document', () => {
  test('a folder with a document in it, or under it, is forgotten', () => {
    const kept = stillEmptyFolders(
      [['A'], ['B'], ['C', 'D'], ['E']],
      ['A / File', 'B / Inside / File', 'C / Other', 'Loose']
    )
    expect(kept).toEqual([['C', 'D'], ['E']])
  })

  test('a folder a document name only resembles is not forgotten', () => {
    expect(stillEmptyFolders([['A']], ['AB / File'])).toEqual([['A']])
  })

  test('adds a folder once', () => {
    const once = withEmptyFolder([['A']], ['A', 'B'])
    expect(once).toEqual([['A'], ['A', 'B']])
    expect(withEmptyFolder(once, ['A', 'B'])).toEqual(once)
    expect(withEmptyFolder(once, [])).toEqual(once)
  })

  test('follows a renamed folder, and the folders inside it', () => {
    expect(withRenamedEmptyFolder([['A'], ['A', 'B'], ['C']], ['A'], 'Z')).toEqual([
      ['Z'],
      ['Z', 'B'],
      ['C']
    ])
  })

  test('a rename onto a folder that is there joins them', () => {
    expect(withRenamedEmptyFolder([['A'], ['Z']], ['A'], 'Z')).toEqual([['Z']])
  })

  test('follows a folder moved into another, and the folders inside it', () => {
    expect(withMovedEmptyFolder([['A', 'B'], ['A', 'B', 'C'], ['D']], ['A', 'B'], ['X'])).toEqual([
      ['X', 'B'],
      ['X', 'B', 'C'],
      ['D']
    ])
    expect(withMovedEmptyFolder([['A', 'B']], ['A', 'B'], [])).toEqual([['B']])
  })

  test('a move onto a folder that is there joins them', () => {
    expect(
      withMovedEmptyFolder(
        [
          ['A', 'B'],
          ['X', 'B']
        ],
        ['A', 'B'],
        ['X']
      )
    ).toEqual([['X', 'B']])
  })

  test('a folder that went to Trash takes the ones inside it along', () => {
    expect(withoutEmptyFolder([['A'], ['A', 'B'], ['AB'], ['C']], ['A'])).toEqual([['AB'], ['C']])
  })
})

describe('reading what this browser remembers', () => {
  test('takes a list of folders', () => {
    expect(parseEmptyFolders([['A'], ['B', 'C']])).toEqual([['A'], ['B', 'C']])
  })

  test('takes nothing from a value that is not a list of folders', () => {
    expect(parseEmptyFolders(null)).toEqual([])
    expect(parseEmptyFolders({ a: 1 })).toEqual([])
    expect(parseEmptyFolders(['A'])).toEqual([])
    expect(parseEmptyFolders([[1]])).toEqual([])
  })
})
