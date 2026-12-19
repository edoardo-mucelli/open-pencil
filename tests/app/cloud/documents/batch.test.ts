import { describe, expect, test } from 'bun:test'

import { runBatch, type BatchProgress } from '@/app/cloud/documents/batch'

const subjects = [
  { id: '1', name: 'Roadmap' },
  { id: '2', name: 'Summary' },
  { id: '3', name: 'Loose' },
  { id: '4', name: 'Logo' }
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
      { id: '2', name: 'Summary', failure: 'forbidden' },
      { id: '4', name: 'Logo', failure: 'quota' }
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
    expect(outcome.failed).toEqual([{ id: '1', name: 'Roadmap', failure: 'unavailable' }])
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
