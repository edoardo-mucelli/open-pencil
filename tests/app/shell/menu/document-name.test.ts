import { describe, expect, test } from 'bun:test'

import { documentNameParts } from '@/app/shell/menu/document-name'

describe('a document’s title', () => {
  test('shows the folders muted and the label after them', () => {
    expect(documentNameParts('Product / Archive / Course summary')).toEqual({
      folders: 'Product / Archive /',
      leaf: 'Course summary'
    })
    expect(documentNameParts('Product / Roadmap')).toEqual({
      folders: 'Product /',
      leaf: 'Roadmap'
    })
  })

  test('a name without folders is all label', () => {
    expect(documentNameParts('Loose')).toEqual({ folders: '', leaf: 'Loose' })
    expect(documentNameParts('Q1/Q2 plan')).toEqual({ folders: '', leaf: 'Q1/Q2 plan' })
  })

  test('a name of only separators is shown as it is', () => {
    expect(documentNameParts(' / ')).toEqual({ folders: '', leaf: ' / ' })
  })
})
