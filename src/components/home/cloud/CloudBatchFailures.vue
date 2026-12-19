<script setup lang="ts">
/**
 * The documents a move or a move to Trash of many could not do, each with why, for the dialog to
 * list under its alert so the person knows which ones to try again.
 */
defineProps<{
  items: readonly { id: string; name: string; reason: string }[]
}>()
</script>

<template>
  <ul
    data-test-id="batch-failures"
    class="flex max-h-40 min-w-0 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border bg-panel-field p-2"
  >
    <li v-for="item in items" :key="item.id" class="flex min-w-0 flex-col">
      <span class="truncate text-xs font-medium">{{ item.name }}</span>
      <span class="text-2xs text-muted">{{ item.reason }}</span>
    </li>
  </ul>
</template>
