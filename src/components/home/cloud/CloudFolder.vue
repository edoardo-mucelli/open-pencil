<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import type { DocumentFolder } from '@/app/home/folders'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'

import CloudDocumentList from './CloudDocumentList.vue'
import type { CloudDocumentRow } from './types'

/**
 * A folder of a workspace's files: a collapsible with its subfolders, then its documents. The
 * parent keeps which folders are open, so the choice outlives the list redrawing.
 */
const {
  folder,
  view,
  canDelete = false,
  canMove = false,
  isOpen
} = defineProps<{
  folder: DocumentFolder<CloudDocumentRow>
  view: 'grid' | 'list'
  canDelete?: boolean
  canMove?: boolean
  isOpen: (path: string) => boolean
}>()
const emit = defineEmits<{
  open: [document: CloudDocumentRow]
  delete: [document: CloudDocumentRow]
  move: [document: CloudDocumentRow]
  toggle: [path: string, open: boolean]
}>()

const t = useMessages('cloud/editor')
</script>

<template>
  <AppCollapsible
    :open="isOpen(folder.path)"
    :ui="{ trigger: 'py-1 text-sm font-medium', content: 'min-w-0' }"
    @update:open="emit('toggle', folder.path, $event)"
  >
    <template #label>
      <span class="flex min-w-0 items-center gap-2">
        <icon-lucide-folder class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
        <span class="truncate">{{ folder.name }}</span>
        <span class="shrink-0 text-xs font-normal text-muted">{{
          t.homeFolderCount(folder.count)
        }}</span>
      </span>
    </template>
    <div class="flex min-w-0 flex-col gap-5 ps-5 pt-3 pb-2">
      <CloudFolder
        v-for="subfolder in folder.folders"
        :key="subfolder.path"
        :folder="subfolder"
        :view="view"
        :can-delete="canDelete"
        :can-move="canMove"
        :is-open="isOpen"
        @open="emit('open', $event)"
        @delete="emit('delete', $event)"
        @move="emit('move', $event)"
        @toggle="(path, open) => emit('toggle', path, open)"
      />
      <CloudDocumentList
        v-if="folder.documents.length"
        :entries="folder.documents"
        :view="view"
        :can-delete="canDelete"
        :can-move="canMove"
        @open="emit('open', $event)"
        @delete="emit('delete', $event)"
        @move="emit('move', $event)"
      />
    </div>
  </AppCollapsible>
</template>
