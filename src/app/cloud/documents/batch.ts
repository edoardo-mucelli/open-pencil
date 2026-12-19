import type { DocumentSummary } from '@open-pencil/cloud/contract'

/** A document a batch works on: what it is called now, as the server has it. */
export type BatchSubject = Pick<DocumentSummary, 'id' | 'name'>

/** A document the batch could not finish with, and why. */
export interface BatchFailed<Failure> extends BatchSubject {
  failure: Failure
}

/** Which of the batch's documents is being worked on, counting from 1. */
export interface BatchProgress {
  current: number
  total: number
}

export interface BatchOutcome<Failure> {
  done: BatchSubject[]
  failed: BatchFailed<Failure>[]
}

/**
 * Works through `subjects` one after another, so the server is never asked for many documents at
 * once and the person sees where it stands. `perform` answers why a document could not be done, or
 * null when it was; one that throws counts as `unexpected`. A failure stops nothing: the rest go on.
 */
export async function runBatch<Failure>(
  subjects: readonly BatchSubject[],
  perform: (subject: BatchSubject) => Promise<Failure | null>,
  options: { unexpected: Failure; progress?: (progress: BatchProgress) => void }
): Promise<BatchOutcome<Failure>> {
  const outcome: BatchOutcome<Failure> = { done: [], failed: [] }
  for (const [index, subject] of subjects.entries()) {
    options.progress?.({ current: index + 1, total: subjects.length })
    let failure: Failure | null
    try {
      failure = await perform(subject)
    } catch {
      failure = options.unexpected
    }
    if (failure === null) outcome.done.push(subject)
    else outcome.failed.push({ ...subject, failure })
  }
  return outcome
}
