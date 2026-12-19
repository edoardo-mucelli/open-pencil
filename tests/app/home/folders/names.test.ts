import { describe, expect, test } from 'bun:test'

import {
  folderMoveProblem,
  movedDocumentName,
  movedFolderName,
  movedFolderPath,
  nameProblem,
  nameWithLeaf,
  renamedFolderName,
  renamedFolderPath
} from '@/app/home/folders/names'

describe('a name typed for a folder or a document', () => {
  test('is refused when blank or when it spells folders', () => {
    expect(nameProblem('')).toBe('empty')
    expect(nameProblem('   ')).toBe('empty')
    expect(nameProblem('A / B')).toBe('separator')
    expect(nameProblem(' / ')).toBe('separator')
  })

  test('is fine with a slash that has no spaces around it', () => {
    expect(nameProblem('Q1/Q2')).toBeNull()
    expect(nameProblem('Course summary')).toBeNull()
  })
})

describe('renaming a document keeps its folders', () => {
  test('puts the new label in the folders the name has', () => {
    expect(nameWithLeaf('Product / Archive / Course summary', 'Summary')).toBe(
      'Product / Archive / Summary'
    )
  })

  test('a document at the top is just the label', () => {
    expect(nameWithLeaf('Loose', ' Renamed ')).toBe('Renamed')
  })
})

describe('moving a document keeps its label', () => {
  test('into a folder, to any depth', () => {
    expect(movedDocumentName('Course summary', ['Product', 'Archive'])).toBe(
      'Product / Archive / Course summary'
    )
  })

  test('out of its folders, to the top', () => {
    expect(movedDocumentName('Product / Archive / Course summary', [])).toBe('Course summary')
  })

  test('from one folder to another', () => {
    expect(movedDocumentName('Product / Roadmap', ['Brand'])).toBe('Brand / Roadmap')
  })

  test('a name made only of separators keeps itself as the label', () => {
    expect(movedDocumentName(' / ', ['A'])).toBe('A / /')
  })
})

describe('renaming a folder', () => {
  test('renames its own place in a path, and the ones inside follow', () => {
    expect(renamedFolderPath(['A', 'B', 'C'], ['A', 'B'], 'Z')).toEqual(['A', 'Z', 'C'])
    expect(renamedFolderPath(['A', 'B'], ['A', 'B'], 'Z')).toEqual(['A', 'Z'])
    expect(renamedFolderPath(['A'], ['A'], 'Z')).toEqual(['Z'])
  })

  test('leaves paths outside the folder alone', () => {
    expect(renamedFolderPath(['A', 'C'], ['A', 'B'], 'Z')).toBeNull()
    expect(renamedFolderPath(['A'], ['A', 'B'], 'Z')).toBeNull()
    expect(renamedFolderPath(['AB'], ['A'], 'Z')).toBeNull()
  })

  test('renames the folder in every document name under it', () => {
    expect(renamedFolderName('Product / Archive / Summary', ['Product'], 'Work')).toBe(
      'Work / Archive / Summary'
    )
    expect(renamedFolderName('Product / Archive / Summary', ['Product', 'Archive'], 'Old')).toBe(
      'Product / Old / Summary'
    )
  })

  test('a document outside it keeps its name', () => {
    expect(renamedFolderName('Other / Summary', ['Product'], 'Work')).toBeNull()
    expect(renamedFolderName('Product', ['Product'], 'Work')).toBeNull()
  })
})

describe('where a folder may be moved', () => {
  test('not into itself, nor into what is inside it', () => {
    expect(folderMoveProblem(['A'], ['A'])).toBe('inside')
    expect(folderMoveProblem(['A', 'B'], ['A', 'B', 'C'])).toBe('inside')
    expect(folderMoveProblem(['A', 'B'], ['A', 'B'])).toBe('inside')
  })

  test('not to the folder it is in already, the top level included', () => {
    expect(folderMoveProblem(['A', 'B'], ['A'])).toBe('parent')
    expect(folderMoveProblem(['A'], [])).toBe('parent')
  })

  test('anywhere else, a folder with a similar name too', () => {
    expect(folderMoveProblem(['A'], ['C'])).toBeNull()
    expect(folderMoveProblem(['A', 'B'], [])).toBeNull()
    expect(folderMoveProblem(['A'], ['AB'])).toBeNull()
    expect(folderMoveProblem(['A', 'B'], ['C', 'A'])).toBeNull()
  })
})

describe('moving a folder', () => {
  test('swaps the way to the folder for the target and keeps what is below it', () => {
    expect(movedFolderPath(['A', 'B', 'C'], ['A', 'B'], ['X'])).toEqual(['X', 'B', 'C'])
    expect(movedFolderPath(['A', 'B'], ['A', 'B'], ['X', 'Y'])).toEqual(['X', 'Y', 'B'])
    expect(movedFolderPath(['A'], ['A'], [])).toEqual(['A'])
    expect(movedFolderPath(['A', 'B'], ['A', 'B'], [])).toEqual(['B'])
  })

  test('leaves paths outside the folder alone', () => {
    expect(movedFolderPath(['A', 'C'], ['A', 'B'], ['X'])).toBeNull()
    expect(movedFolderPath(['AB'], ['A'], ['X'])).toBeNull()
    expect(movedFolderPath(['A'], [], ['X'])).toBeNull()
  })

  test('gives each document under it the name that keeps its structure', () => {
    expect(
      movedFolderName('Product / Archive / Deep / Summary', ['Product', 'Archive'], ['Work'])
    ).toBe('Work / Archive / Deep / Summary')
    expect(movedFolderName('Product / Archive / Summary', ['Product', 'Archive'], [])).toBe(
      'Archive / Summary'
    )
    expect(movedFolderName('Product / Summary', ['Product'], ['Work', '2025'])).toBe(
      'Work / 2025 / Product / Summary'
    )
  })

  test('a document outside it, or one named like it, keeps its name', () => {
    expect(movedFolderName('Other / Summary', ['Product'], ['Work'])).toBeNull()
    expect(movedFolderName('Product', ['Product'], ['Work'])).toBeNull()
    expect(movedFolderName('Production / Summary', ['Product'], ['Work'])).toBeNull()
  })
})
