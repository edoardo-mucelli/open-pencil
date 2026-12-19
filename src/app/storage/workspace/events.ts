import type { StorageLocation } from '@/app/integrations/storage/types'

export type StorageWorkspaceEvent = StorageLocation & {
  documentId?: string
  /**
   * `changed`: something stored here changed, as a save does; `synced`: an upload finished;
   * `organized`: documents or folders were moved, renamed or put in Trash, so where a document sits
   * and what its folders are called may differ. A save never says `organized`.
   */
  kind: 'changed' | 'synced' | 'organized'
}

type StorageWorkspaceListener = (event: StorageWorkspaceEvent) => void

const listeners = new Set<StorageWorkspaceListener>()

export function emitStorageWorkspaceEvent(event: StorageWorkspaceEvent): void {
  for (const listener of listeners) {
    try {
      listener(event)
    } catch (error) {
      console.error('[Storage] Workspace event listener failed:', error)
    }
  }
}

export function onStorageWorkspaceEvent(listener: StorageWorkspaceListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
