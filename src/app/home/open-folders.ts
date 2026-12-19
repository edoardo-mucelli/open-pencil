import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'
import { computed, shallowRef, watch } from 'vue'

const openFolderIDsSchema = v.array(v.string())

/** A search Home is showing: its folded query, and the folders it opens for its matches. */
export interface FolderSearch {
  query: string
  open: ReadonlySet<string>
}

/**
 * Which folders of a workspace's file list are open, by folder ID, remembered per workspace on
 * this device. Until the person opens or closes one, `defaultOpen` says which are; a device that
 * cannot store keeps the choice for the session only. While `search` gives a search, its folders
 * are open instead, and opening or closing one lasts until the query changes, so clearing the
 * search brings back the folders as the person left them.
 */
export function useOpenFolders(
  workspaceId: () => string,
  defaultOpen: () => readonly string[],
  search: () => FolderSearch | null = () => null
) {
  const stored = useLocalStorage<unknown>(() => `open-pencil:home-folders:${workspaceId()}`, null, {
    serializer: StorageSerializers.object,
    writeDefaults: false
  })
  const open = computed<readonly string[]>(() => {
    const parsed = v.safeParse(openFolderIDsSchema, stored.value)
    return parsed.success ? parsed.output : defaultOpen()
  })
  // Folders opened or closed by hand during the current search.
  const searchToggles = shallowRef<ReadonlyMap<string, boolean>>(new Map())
  watch([workspaceId, () => search()?.query ?? ''], () => {
    if (searchToggles.value.size) searchToggles.value = new Map()
  })

  function isOpen(folderId: string): boolean {
    const searching = search()
    if (searching) return searchToggles.value.get(folderId) ?? searching.open.has(folderId)
    return open.value.includes(folderId)
  }

  function setOpen(folderId: string, value: boolean): void {
    if (search()) {
      searchToggles.value = new Map(searchToggles.value).set(folderId, value)
      return
    }
    stored.value = value
      ? uniq([...open.value, folderId])
      : open.value.filter((candidate) => candidate !== folderId)
  }

  return { isOpen, setOpen }
}
