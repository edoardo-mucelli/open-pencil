import { compareCodeUnits } from '@open-pencil/std/strings'

import type {
  LocalCanvasIndexInput,
  LocalCanvasMeta,
  LocalCanvasState,
  LocalCanvasWriteInput
} from '@/app/storage/local-store/types'

/** Newest-first, tombstones hidden unless asked for. */
export function sortAndFilterMetas(
  all: LocalCanvasMeta[],
  includeTombstones: boolean
): LocalCanvasMeta[] {
  const filtered = includeTombstones ? all : all.filter((m) => !m.tombstoned)
  return filtered.sort((a, b) => compareCodeUnits(b.updatedAt, a.updatedAt))
}

/**
 * Local edits keep the revision they build on and any unresolved conflict; bytes written straight
 * from the provider replace the base revision and leave nothing to resolve.
 */
function writtenRevisions(
  input: LocalCanvasWriteInput,
  existing: LocalCanvasMeta | null
): Pick<LocalCanvasMeta, 'remoteRevision' | 'conflictRevision'> {
  if (input.remoteRevision !== undefined) {
    return { remoteRevision: input.remoteRevision, conflictRevision: null }
  }
  return {
    remoteRevision: existing?.remoteRevision ?? null,
    conflictRevision: existing?.conflictRevision ?? null
  }
}

type CanvasIdentity = Pick<
  LocalCanvasMeta,
  'id' | 'providerId' | 'profileId' | 'containerId' | 'name'
>

/**
 * A write may omit where the canvas lives; it stays where it was. `placed` says the input names
 * the workspace the provider has it in, which then wins; otherwise the workspace the copy is
 * recorded in does, since only a move changes it and a tab that was open on the document may still
 * save to the one it had before the move.
 */
function canvasIdentity(
  input: CanvasIdentity,
  existing: LocalCanvasMeta | null,
  placed: boolean
): CanvasIdentity {
  return {
    id: input.id,
    providerId: input.providerId,
    profileId: input.profileId ?? existing?.profileId,
    containerId: placed
      ? (input.containerId ?? existing?.containerId)
      : (existing?.containerId ?? input.containerId),
    name: input.name
  }
}

/**
 * Whether the copy still asks the provider for its name. A rename waits for the upload that sends
 * it, so a save that is no rename itself, such as one after renaming back or after reopening the
 * document, keeps it; only that upload clears it, and so does bytes taken from the provider.
 */
function renamedByWrite(
  input: LocalCanvasWriteInput,
  existing: LocalCanvasMeta | null
): boolean | undefined {
  const waiting =
    existing?.renamed === true &&
    existing.syncStatus !== 'synced' &&
    (input.syncStatus ?? 'pending') !== 'synced'
  return waiting ? true : input.renamed
}

/** Meta row for a full canvas write (fig bytes present). */
export function buildWriteMeta(
  input: LocalCanvasWriteInput,
  existing: LocalCanvasMeta | null,
  hasThumb: boolean
): LocalCanvasMeta {
  return {
    // Bytes straight from the provider come from the workspace it lists them in.
    ...canvasIdentity(input, existing, input.remoteRevision !== undefined),
    updatedAt: input.updatedAt ?? new Date().toISOString(),
    revision: input.revision ?? (existing ? existing.revision + 1 : 1),
    syncStatus: input.syncStatus ?? 'pending',
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    lastSyncError: input.syncStatus === 'synced' ? null : (existing?.lastSyncError ?? null),
    // A deleted canvas stays deleted — an in-flight autosave must not resurrect it
    tombstoned: existing?.tombstoned ?? false,
    hasFig: true,
    hasThumb,
    figSize: input.figBytes instanceof Blob ? input.figBytes.size : input.figBytes.byteLength,
    lastOpenedAt: existing?.lastOpenedAt,
    renamed: renamedByWrite(input, existing),
    ...writtenRevisions(input, existing)
  }
}

/** Meta row for an index-only upsert (remote canvas, no local fig). */
export function buildIndexMeta(
  input: LocalCanvasIndexInput,
  existing: LocalCanvasMeta | null
): LocalCanvasMeta {
  return {
    // An index row is the provider's own listing.
    ...canvasIdentity(input, existing, true),
    updatedAt: input.updatedAt,
    revision: input.revision ?? existing?.revision ?? 1,
    syncStatus: input.syncStatus,
    lastSyncedAt: input.lastSyncedAt,
    lastSyncError: input.lastSyncError,
    tombstoned: false,
    hasFig: input.hasFig ?? existing?.hasFig ?? false,
    hasThumb: input.hasThumb ?? existing?.hasThumb ?? false,
    remoteRevision: input.remoteRevision ?? existing?.remoteRevision ?? null,
    conflictRevision: existing?.conflictRevision ?? null,
    renamed: existing?.renamed
  }
}

/** Whether a row is still in the state a caller read it in. */
export function sameLocalCanvasState(row: LocalCanvasMeta, state: LocalCanvasState): boolean {
  return (
    row.revision === state.revision &&
    row.syncStatus === state.syncStatus &&
    row.tombstoned === state.tombstoned
  )
}
