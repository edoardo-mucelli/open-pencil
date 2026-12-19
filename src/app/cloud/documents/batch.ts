import { splitFolderName } from '@open-pencil/cloud/contract'

import { movedDocumentName, movedFolderName } from '@/app/home/folders/names'

/** A document a batch works on: what it is called now, as the server has it. */
export interface BatchSubject {
  id: string
  name: string
}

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

/** A document that moves, with the name it takes at its destination. */
export interface PlannedMove extends BatchSubject {
  /** The whole name it has afterwards, its folders included. */
  to: string
}

/**
 * The documents that move into the folder `path` of a workspace, each keeping its own label. Those
 * already there, in the same workspace and folder, are left out as `skipped`, since moving them
 * would change nothing.
 */
export function planDocumentMoves(
  documents: readonly BatchSubject[],
  path: readonly string[],
  sameWorkspace: boolean
): { moves: PlannedMove[]; skipped: BatchSubject[] } {
  const moves: PlannedMove[] = []
  const skipped: BatchSubject[] = []
  for (const document of documents) {
    const to = movedDocumentName(document.name, path)
    if (sameWorkspace && to === document.name) skipped.push(document)
    else moves.push({ ...document, to })
  }
  return { moves, skipped }
}

/**
 * The documents of the folder `folder` that move one by one when the folder goes into the folder
 * `to` of another workspace, each with the name that keeps the structure under the folder.
 * Documents that are not under it are left out.
 */
export function planFolderMoves(
  documents: readonly BatchSubject[],
  folder: readonly string[],
  to: readonly string[]
): PlannedMove[] {
  return documents.flatMap((document) => {
    const name = movedFolderName(document.name, folder, to)
    return name === null ? [] : [{ ...document, to: name }]
  })
}

/** The label of a document as its card shows it. */
export function documentLabel(name: string): string {
  return splitFolderName(name).leaf || name
}
