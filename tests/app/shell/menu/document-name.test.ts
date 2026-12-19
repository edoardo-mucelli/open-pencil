import { describe, expect, test } from 'bun:test'

import { folderTrailLabel } from '@/app/shell/menu/document-name'

describe('the folders above a document’s title', () => {
  test('are shown muted, from the top down, each followed by a slash', () => {
    expect(folderTrailLabel(['Product', 'Archive'])).toBe('Product / Archive /')
    expect(folderTrailLabel(['Product'])).toBe('Product /')
  })

  test('are none for a document at the top of its workspace', () => {
    expect(folderTrailLabel([])).toBe('')
  })

  test('name a folder as it is, a slash in its name included', () => {
    expect(folderTrailLabel(['Q1/Q2'])).toBe('Q1/Q2 /')
  })
})
