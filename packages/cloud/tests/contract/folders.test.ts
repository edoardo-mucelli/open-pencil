import { describe, expect, test } from 'bun:test'

import { isUnder, joinFolderName, splitFolderName } from '#cloud/contract'

describe('folder names', () => {
  test('split into the folders above a document and its label', () => {
    expect(splitFolderName('Prodotto / Archivio / Course summary')).toEqual({
      path: ['Prodotto', 'Archivio'],
      leaf: 'Course summary'
    })
    expect(splitFolderName('Poster')).toEqual({ path: [], leaf: 'Poster' })
    // Only a slash with a space on each side separates, and empty parts are dropped.
    expect(splitFolderName('A/B /  / C ')).toEqual({ path: ['A/B'], leaf: 'C' })
  })

  test('join back, and tell which folders a path is under', () => {
    expect(joinFolderName(['A', 'B'], 'C')).toBe('A / B / C')
    expect(joinFolderName([], 'C')).toBe('C')
    expect(isUnder(['Prodotto', 'Archivio'], ['Prodotto'])).toBe(true)
    expect(isUnder(['Prodotto'], ['Prodotto'])).toBe(true)
    expect(isUnder(['Prodotto'], ['Pro'])).toBe(false)
    expect(isUnder(['Prodotto'], ['Prodotto', 'Archivio'])).toBe(false)
  })
})
