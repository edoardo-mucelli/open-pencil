import { describe, expect, test } from 'bun:test'

import { outcome } from '#cloud-tests/helpers/contract'
import { moveApp } from '#cloud-tests/helpers/move'

type Context = Awaited<ReturnType<typeof moveApp>>

/** The names of the workspace's documents, in Trash too, sorted. */
async function names(context: Context, workspaceId: string, trashed?: boolean) {
  let query = context.runtime.database
    .selectFrom('document')
    .select('name')
    .where('workspaceId', '=', workspaceId)
    .orderBy('name')
  if (trashed !== undefined) query = query.where('deletedAt', trashed ? 'is not' : 'is', null)
  return (await query.execute()).map((row) => row.name).toSorted()
}

async function folderApp() {
  const context = await moveApp()
  const live = [
    'Prodotto / Archivio / Course summary',
    'Prodotto / Archivio / Deep / Notes',
    'Prodotto / Roadmap',
    'Prodotto',
    'Pro / Other',
    'Produzione / Plan',
    'Archivio / Loose',
    'Target / Existing'
  ]
  for (const name of live) await context.create(name)
  const trashed = await context.create('Prodotto / Archivio / Old')
  await context.api.documents.remove({ params: { documentId: trashed } })
  await context.create('Prodotto / Elsewhere', context.archive)
  return context
}

describe('moving a folder', () => {
  const move = (context: Context, path: string[], to: string[]) =>
    context.api.documents.moveFolder({
      params: { workspaceId: context.studio },
      body: { path, to }
    })

  test('puts the folder and what is nested in it inside another, in Trash too', async () => {
    const context = await folderApp()
    try {
      const result = await move(context, ['Prodotto', 'Archivio'], ['Target'])

      expect(result).toEqual({ count: 3 })
      expect(await names(context, context.studio)).toEqual(
        [
          'Archivio / Loose',
          'Pro / Other',
          'Produzione / Plan',
          'Prodotto',
          'Prodotto / Roadmap',
          'Target / Archivio / Course summary',
          'Target / Archivio / Deep / Notes',
          'Target / Archivio / Old',
          'Target / Existing'
        ].toSorted()
      )
      expect(await names(context, context.studio, true)).toEqual(['Target / Archivio / Old'])
      // Another workspace keeps its own folders.
      expect(await names(context, context.archive)).toEqual(['Prodotto / Elsewhere'])
    } finally {
      await context.runtime.close()
    }
  })

  test('moves a top-level folder under another, and a nested one to the top', async () => {
    const context = await folderApp()
    try {
      expect(await move(context, ['Prodotto'], ['Target'])).toEqual({ count: 4 })
      const nested = await names(context, context.studio)
      expect(nested).toContain('Target / Prodotto / Archivio / Deep / Notes')
      expect(nested).toContain('Target / Prodotto / Roadmap')
      // A document named like the folder is not in it, so it stays.
      expect(nested).toContain('Prodotto')

      expect(await move(context, ['Target', 'Prodotto', 'Archivio'], [])).toEqual({ count: 3 })
      const flat = await names(context, context.studio)
      expect(flat).toContain('Archivio / Course summary')
      expect(flat).toContain('Archivio / Deep / Notes')
      expect(flat).toContain('Target / Prodotto / Roadmap')
    } finally {
      await context.runtime.close()
    }
  })

  test('does not match a partial segment', async () => {
    const context = await folderApp()
    try {
      expect(await move(context, ['Pro'], ['Target'])).toEqual({ count: 1 })
      const moved = await names(context, context.studio)
      expect(moved).toContain('Target / Pro / Other')
      expect(moved).toContain('Produzione / Plan')
      expect(moved).toContain('Prodotto / Roadmap')
      // A name that is only the last part of a document name is no folder above it.
      expect(await move(context, ['Plan'], ['Target'])).toEqual({ count: 0 })
    } finally {
      await context.runtime.close()
    }
  })

  test('is refused into itself, into a descendant, and where it already is', async () => {
    const context = await folderApp()
    try {
      const before = await names(context, context.studio)
      const attempt = (path: string[], to: string[]) => outcome(move(context, path, to))
      const invalid = { status: 400, code: 'invalid_request' }
      expect(await attempt(['Prodotto'], ['Prodotto'])).toEqual(invalid)
      expect(await attempt(['Prodotto'], ['Prodotto', 'Archivio'])).toEqual(invalid)
      expect(await attempt(['Prodotto', 'Archivio'], ['Prodotto'])).toEqual(invalid)
      expect(await attempt(['Prodotto'], [])).toEqual(invalid)
      expect(await attempt(['Prodotto'], ['A / B'])).toEqual(invalid)
      expect(await attempt([], ['Target'])).toEqual(invalid)
      expect(await names(context, context.studio)).toEqual(before)
    } finally {
      await context.runtime.close()
    }
  })

  test('is refused when a name would be too long, and moves none', async () => {
    const context = await folderApp()
    try {
      const longFolder = 'x'.repeat(240)
      await context.create(`${longFolder} / Holder`)
      const before = await names(context, context.studio)
      expect(await outcome(move(context, ['Prodotto'], [longFolder]))).toEqual({
        status: 400,
        code: 'invalid_request'
      })
      expect(await names(context, context.studio)).toEqual(before)
    } finally {
      await context.runtime.close()
    }
  })

  test('is refused for a viewer and a stranger, whatever it asks', async () => {
    const context = await folderApp()
    try {
      const before = await names(context, context.studio)
      await context.join('carol', context.studio, 'viewer')
      context.as('carol')
      expect(await outcome(move(context, ['Prodotto'], ['Target']))).toEqual({
        status: 403,
        code: 'forbidden'
      })
      expect(await outcome(move(context, ['Prodotto'], ['Prodotto']))).toEqual({
        status: 403,
        code: 'forbidden'
      })
      context.as('bob')
      expect(await outcome(move(context, ['Prodotto'], ['Target']))).toEqual({
        status: 404,
        code: 'not_found'
      })
      expect(await names(context, context.studio)).toEqual(before)

      // An editor may.
      await context.join('bob', context.studio, 'editor')
      expect(await outcome(move(context, ['Prodotto', 'Roadmap'], ['Target']))).toBe('ok')
    } finally {
      await context.runtime.close()
    }
  })
})
