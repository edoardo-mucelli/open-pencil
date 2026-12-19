import {
  sameStorageLocation,
  storageLocationOf,
  type StorageLocation
} from '@/app/integrations/storage'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

/**
 * Gives this device's copies in `location` the names the server now has, so syncing one does not
 * send an old name back, and tells Home the workspace changed. `rename` answers a copy's new name,
 * or null to leave it. A copy that cannot be updated is left as it was: the change itself is done.
 */
export async function followNames(
  location: StorageLocation,
  rename: (copy: { id: string; name: string }) => string | null
): Promise<void> {
  try {
    const store = getLocalCanvasStore()
    for (const meta of await store.listMetas()) {
      if (!sameStorageLocation(storageLocationOf(meta), location)) continue
      const name = rename(meta)
      if (name !== null && name !== meta.name) await store.updateMeta(meta.id, { name })
    }
  } catch (error) {
    console.error('[Storage] Following a rename in this device’s copies failed:', error)
  }
  emitStorageWorkspaceEvent({ ...storageLocationOf(location), kind: 'changed' })
}
