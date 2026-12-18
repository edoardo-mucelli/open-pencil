import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'
import { computed } from 'vue'

const openPathsSchema = v.array(v.string())

/**
 * Which folders of a workspace's file list are open, remembered per workspace on this device.
 * Until the person opens or closes one, `defaultOpen` says which are; a device that cannot store
 * keeps the choice for the session only.
 */
export function useOpenFolders(workspaceId: () => string, defaultOpen: () => readonly string[]) {
  const stored = useLocalStorage<unknown>(() => `open-pencil:home-folders:${workspaceId()}`, null, {
    serializer: StorageSerializers.object,
    writeDefaults: false
  })
  const open = computed<readonly string[]>(() => {
    const parsed = v.safeParse(openPathsSchema, stored.value)
    return parsed.success ? parsed.output : defaultOpen()
  })

  function isOpen(path: string): boolean {
    return open.value.includes(path)
  }

  function setOpen(path: string, value: boolean): void {
    stored.value = value
      ? uniq([...open.value, path])
      : open.value.filter((candidate) => candidate !== path)
  }

  return { isOpen, setOpen }
}
