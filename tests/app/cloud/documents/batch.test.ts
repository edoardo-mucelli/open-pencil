import { describe, expect, test } from 'bun:test'

import {
  documentLabel,
  planDocumentMoves,
  planFolderMoves,
  runBatch,
  type BatchProgress
} from '@/app/cloud/documents/batch'

const subjects = [
  { id: '1', name: 'Product / Roadmap' },
  { id: '2', name: 'Product / Archive / Summary' },
  { id: '3', name: 'Loose' },
  { id: '4', name: 'Brand / Logo' }
]

describe('running a batch one document at a time', () => {
  test('works through the documents in order and reports where it is', async () => {
    const order: string[] = []
    const seen: BatchProgress[] = []
    const outcome = await runBatch<'failed'>(
      subjects,
      async (subject) => {
        order.push(subject.id)
        return null
      },
      { unexpected: 'failed', progress: (progress) => seen.push(progress) }
    )
    expect(order).toEqual(['1', '2', '3', '4'])
    expect(seen).toEqual([
      { current: 1, total: 4 },
      { current: 2, total: 4 },
      { current: 3, total: 4 },
      { current: 4, total: 4 }
    ])
    expect(outcome.done).toEqual(subjects)
    expect(outcome.failed).toEqual([])
  })

  test('never has two documents in flight at once', async () => {
    let running = 0
    let most = 0
    await runBatch<'failed'>(
      subjects,
      async () => {
        running += 1
        most = Math.max(most, running)
        await Promise.resolve()
        running -= 1
        return null
      },
      { unexpected: 'failed' }
    )
    expect(most).toBe(1)
  })

  test('a failure is kept with its reason and the rest go on', async () => {
    const outcome = await runBatch<'forbidden' | 'quota'>(
      subjects,
      async (subject) => {
        if (subject.id === '2') return 'forbidden'
        if (subject.id === '4') return 'quota'
        return null
      },
      { unexpected: 'quota' }
    )
    expect(outcome.done.map((subject) => subject.id)).toEqual(['1', '3'])
    expect(outcome.failed).toEqual([
      { id: '2', name: 'Product / Archive / Summary', failure: 'forbidden' },
      { id: '4', name: 'Brand / Logo', failure: 'quota' }
    ])
  })

  test('a document that throws counts as the unexpected failure, and stops nothing', async () => {
    const outcome = await runBatch<'forbidden' | 'unavailable'>(
      subjects,
      async (subject) => {
        if (subject.id === '1') throw new TypeError('Failed to fetch')
        return null
      },
      { unexpected: 'unavailable' }
    )
    expect(outcome.failed).toEqual([{ id: '1', name: 'Product / Roadmap', failure: 'unavailable' }])
    expect(outcome.done.map((subject) => subject.id)).toEqual(['2', '3', '4'])
  })

  test('with nothing to do it asks for nothing', async () => {
    const outcome = await runBatch<'failed'>(
      [],
      async () => {
        throw new Error('not called')
      },
      { unexpected: 'failed' }
    )
    expect(outcome).toEqual({ done: [], failed: [] })
  })
})

describe('moving documents into a folder', () => {
  test('each keeps its own label in the folder', () => {
    const { moves, skipped } = planDocumentMoves(subjects, ['Work', '2025'], true)
    expect(skipped).toEqual([])
    expect(moves.map((move) => move.to)).toEqual([
      'Work / 2025 / Roadmap',
      'Work / 2025 / Summary',
      'Work / 2025 / Loose',
      'Work / 2025 / Logo'
    ])
  })

  test('the top level takes the label alone, and a document that sits there is skipped', () => {
    const { moves, skipped } = planDocumentMoves(subjects, [], true)
    expect(moves.map((move) => move.to)).toEqual(['Roadmap', 'Summary', 'Logo'])
    expect(skipped.map((subject) => subject.id)).toEqual(['3'])
  })

  test('a document already there is skipped in its own workspace', () => {
    const { moves, skipped } = planDocumentMoves(subjects, ['Product'], true)
    expect(skipped.map((subject) => subject.id)).toEqual(['1'])
    expect(moves.map((move) => move.id)).toEqual(['2', '3', '4'])
  })

  test('another workspace moves a document even when its name stays', () => {
    const { moves, skipped } = planDocumentMoves(subjects, ['Product'], false)
    expect(skipped).toEqual([])
    expect(moves.map((move) => move.id)).toEqual(['1', '2', '3', '4'])
    expect(moves[0]?.to).toBe('Product / Roadmap')
  })

  test('a name keeps what reads as a label when it has no folders', () => {
    expect(documentLabel('Product / Roadmap')).toBe('Roadmap')
    expect(documentLabel('Loose')).toBe('Loose')
  })
})

describe('moving a folder to another workspace', () => {
  test('the documents under it keep their structure below the folder', () => {
    const moves = planFolderMoves(subjects, ['Product'], ['Design', 'Docs'])
    expect(moves).toEqual([
      { id: '1', name: 'Product / Roadmap', to: 'Design / Docs / Product / Roadmap' },
      {
        id: '2',
        name: 'Product / Archive / Summary',
        to: 'Design / Docs / Product / Archive / Summary'
      }
    ])
  })

  test('a subfolder lands at the top with its own name', () => {
    expect(planFolderMoves(subjects, ['Product', 'Archive'], []).map((move) => move.to)).toEqual([
      'Archive / Summary'
    ])
  })

  test('documents outside the folder, or only named like it, stay out', () => {
    expect(
      planFolderMoves(
        [{ id: '9', name: 'Production / Plan' }, ...subjects],
        ['Product'],
        ['X']
      ).map((move) => move.id)
    ).toEqual(['1', '2'])
  })
})
