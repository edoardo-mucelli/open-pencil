<script setup lang="ts">
import { computed, inject } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { FolderEntry } from '@/app/home/folders'
import { documentSelectionKey } from '@/app/home/selection/context'
import DocumentEntry from '@/components/home/document/DocumentEntry.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import CloudSyncIcon from './CloudSyncIcon.vue'
import type { CloudDocumentRow } from './types'

/** Cloud documents laid out as a grid of cards or a list, each under its name. */
const {
  entries,
  view,
  canDelete = false,
  canMove = false,
  canRename = false
} = defineProps<{
  entries: readonly FolderEntry<CloudDocumentRow>[]
  view: 'grid' | 'list'
  /** The person may delete the documents listed here. */
  canDelete?: boolean
  /** The person may ask to move the documents listed here to another workspace or folder. */
  canMove?: boolean
  /** The person may rename the documents listed here, which keeps them in their folder. */
  canRename?: boolean
}>()
const emit = defineEmits<{
  open: [document: CloudDocumentRow]
  delete: [document: CloudDocumentRow]
  move: [document: CloudDocumentRow]
  rename: [document: CloudDocumentRow]
}>()

const t = useMessages('cloud/editor')
const files = useMessages('files')
// Where the workspace view lets documents be selected, only for those who may delete them.
const selection = inject(documentSelectionKey, null)
const selecting = computed(() => (canDelete ? selection : null))
// With a card selected, every card shows its checkbox, not only the one under the pointer.
const picking = computed(() => (selecting.value?.selected.value.size ?? 0) > 0)
// The menu button goes by the name the card shows, as a screen reader reads the card; the delete
// confirmation names the whole document. On a selected card the items are about the whole
// selection, which has no one name to rename.
const menu = (document: CloudDocumentRow, label: string) => {
  if (!canDelete) return undefined
  const count = selection?.selected.value.size ?? 0
  if (selection?.selected.value.has(document.id)) {
    return {
      actions: files.value.documentActions({ name: label }),
      delete: t.value.selectionTrashItem(count),
      move: canMove ? t.value.selectionMoveItem(count) : undefined
    }
  }
  return {
    actions: files.value.documentActions({ name: label }),
    delete: files.value.deleteDocument,
    rename: canRename ? files.value.renameDocument : undefined,
    move: canMove ? files.value.moveDocument : undefined
  }
}
const metadata = (document: CloudDocumentRow) =>
  document.editedBy ? `${document.editedAt} · ${document.editedBy}` : document.editedAt
</script>

<template>
  <div
    :class="
      view === 'grid'
        ? 'grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))]'
        : 'overflow-hidden rounded-lg border border-border'
    "
  >
    <DocumentEntry
      v-for="{ item: document, label } in entries"
      :key="document.id"
      :view="view"
      :name="label"
      :kind="document.kind"
      :metadata="metadata(document)"
      :previewURL="document.previewURL"
      :menu="menu(document, label)"
      :selectable="selecting !== null"
      :selecting="picking"
      :selected="selecting?.selected.value.has(document.id) ?? false"
      @select="selecting?.select(document.id, $event)"
      @open="emit('open', document)"
      @delete="emit('delete', document)"
      @move="emit('move', document)"
      @rename="emit('rename', document)"
    >
      <template #status>
        <Tip v-if="document.permission === 'view'" :label="t.homeViewOnlyTip">
          <icon-lucide-eye class="size-3" role="img" :aria-label="t.viewOnly" />
        </Tip>
        <Tip v-if="document.libraryName" :label="t.homeLibraryTip({ name: document.libraryName })">
          <icon-lucide-library
            class="size-3 text-component"
            role="img"
            :aria-label="t.homeLibraryTip({ name: document.libraryName })"
          />
        </Tip>
        <Tip v-if="document.shared" :label="t.homeSharedTip">
          <icon-lucide-users class="size-3" role="img" :aria-label="t.homeShared" />
        </Tip>
        <CloudSyncIcon :state="document.sync" />
      </template>
    </DocumentEntry>
  </div>
</template>
