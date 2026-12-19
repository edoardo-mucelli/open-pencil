<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'

/**
 * What can be done with the files selected on a workspace's cards, shown in the workspace's header
 * while at least one is: how many are selected, then move them, move them to Trash, or deselect.
 * Each action is offered only where the person may take it. The count is announced from a live
 * region that stays on the page while nothing is selected, since a region added together with its
 * words is not reliably announced.
 */
const {
  count,
  canMove = false,
  canTrash = false
} = defineProps<{
  count: number
  canMove?: boolean
  canTrash?: boolean
}>()
const emit = defineEmits<{ move: []; trash: []; clear: [] }>()

const t = useMessages('cloud/editor')
</script>

<template>
  <span role="status" class="sr-only" data-test-id="home-selection-status">{{
    count > 0 ? t.homeSelectedCount(count) : ''
  }}</span>
  <div
    v-if="count > 0"
    role="group"
    data-selection-bar
    :aria-label="t.homeSelectionBar"
    class="sticky top-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-panel py-1.5 ps-3 pe-2 shadow-sm"
  >
    <span class="me-auto text-xs font-medium" aria-hidden="true">{{
      t.homeSelectedCount(count)
    }}</span>
    <AppButton
      v-if="canMove"
      size="sm"
      variant="ghost"
      data-test-id="home-selection-move"
      @click="emit('move')"
    >
      <template #leading><icon-lucide-folder-input class="size-3.5" /></template>
      {{ t.homeMoveTo }}
    </AppButton>
    <AppButton
      v-if="canTrash"
      size="sm"
      variant="ghost"
      data-test-id="home-selection-trash"
      @click="emit('trash')"
    >
      <template #leading><icon-lucide-trash-2 class="size-3.5" /></template>
      {{ t.homeSelectionTrash }}
    </AppButton>
    <AppButton size="sm" variant="ghost" data-test-id="home-selection-clear" @click="emit('clear')">
      <template #leading><icon-lucide-x class="size-3.5" /></template>
      {{ t.homeSelectionClear }}
    </AppButton>
  </div>
</template>
