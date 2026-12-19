import { describe, expect, test } from 'bun:test'

import { isFolderNameViolation } from '#cloud/server/documents/folders/tree'

describe('a folder name violation', () => {
  test('is a unique violation of the index on live siblings names, and no other', () => {
    const name = 'document_folder_workspace_id_parent_id_name_key'
    expect(isFolderNameViolation({ code: '23505', constraint: name })).toBe(true)
    // Another unique index or key is not a name taken, whatever its code says.
    expect(isFolderNameViolation({ code: '23505', constraint: 'document_folder_pkey' })).toBe(false)
    expect(isFolderNameViolation({ code: '23505' })).toBe(false)
    // The right index under another code is not a unique violation.
    expect(isFolderNameViolation({ code: '23503', constraint: name })).toBe(false)
    expect(isFolderNameViolation(new Error('Unexpected'))).toBe(false)
  })
})
