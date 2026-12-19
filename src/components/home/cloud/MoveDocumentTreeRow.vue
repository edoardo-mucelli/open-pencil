<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { PickerNode } from '@/app/home/folders/picker'
import AppButton from '@/components/ui/button/AppButton.vue'
import moveTreeTheme from '@/theme/home/move-tree'

import MoveDocumentTreeDraft from './MoveDocumentTreeDraft.vue'

const moveTree = tv(moveTreeTheme)

/**
 * One row of the move dialog's tree: a workspace or a folder with its chevron, name, and a note
 * when it is where the document is now or no place for the folder being moved; or the row that
 * says a workspace is loading or failed; or the row where a new folder is named. The tree puts its own attributes
 * (role, level, selected, expanded) on the row.
 */
const {
  node,
  level,
  expanded = false,
  hasChildren = false,
  current = false,
  blocked = false,
  draftError = null,
  draftPending = false
} = defineProps<{
  node: PickerNode
  /** How deep the row is, from 1 for a workspace. */
  level: number
  expanded?: boolean
  hasChildren?: boolean
  /** The document is here now, which is no place to move it to. */
  current?: boolean
  /** The folder being moved is here or above, which is no place to move it to. */
  blocked?: boolean
  /** Why the folder named in the draft row was not made, when it was not. */
  draftError?: string | null
  /** The server is making the folder named in the draft row. */
  draftPending?: boolean
}>()
const emit = defineEmits<{
  toggle: []
  retry: [key: string]
  create: [name: string]
  edit: []
  cancel: []
}>()

const t = useMessages('cloud/editor')
const ui = moveTree()
const indent = computed(() => ({ paddingInlineStart: `${(level - 1) * 1 + 0.25}rem` }))
</script>

<template>
  <div
    v-if="node.kind === 'workspace' || node.kind === 'folder'"
    :class="ui.row()"
    :style="indent"
    :data-current="current || undefined"
    :data-blocked="blocked || undefined"
    :aria-disabled="blocked || undefined"
  >
    <span :class="ui.chevron()" aria-hidden="true" @click.stop="hasChildren && emit('toggle')">
      <icon-lucide-chevron-right
        v-if="hasChildren"
        data-direction="reading"
        :data-expanded="expanded || undefined"
        :class="ui.chevronIcon()"
      />
    </span>
    <icon-lucide-layers v-if="node.kind === 'workspace'" :class="ui.icon()" aria-hidden="true" />
    <icon-lucide-folder v-else :class="ui.icon()" aria-hidden="true" />
    <span :class="ui.name()">{{ node.name }}</span>
    <span v-if="current" :class="ui.hint()">{{ t.moveCurrent }}</span>
    <span v-else-if="blocked" :class="ui.hint()">{{ t.moveBlocked }}</span>
  </div>
  <div v-else-if="node.kind === 'loading'" :class="ui.status()" :style="indent">
    <icon-lucide-loader-circle :class="ui.statusIcon()" aria-hidden="true" />
    {{ t.moveLoadingFolders }}
  </div>
  <div v-else-if="node.kind === 'failed'" :class="ui.status()" :style="indent">
    <span>{{ t.moveFoldersFailed }}</span>
    <AppButton size="xs" variant="ghost" @click.stop="emit('retry', node.key)">{{
      t.tryAgain
    }}</AppButton>
  </div>
  <div v-else :style="indent">
    <MoveDocumentTreeDraft
      :error="draftError"
      :pending="draftPending"
      @create="emit('create', $event)"
      @edit="emit('edit')"
      @cancel="emit('cancel')"
    />
  </div>
</template>
