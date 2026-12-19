import { describe, expect, test } from 'bun:test'

import {
  movedDocumentName,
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
