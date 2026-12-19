<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { ORGANIZE_FAILURE_MESSAGES, type OrganizeState } from '@/app/cloud/documents/organize'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'

/**
 * Asking before a folder's documents go to Trash, and how many do. They can be restored from
 * Trash for a while. A folder holding a document the person cannot delete moves none, which the
 * dialog says; the caller closes it once the documents are in Trash.
 */
const {
  name,
  count,
  state = { kind: 'ready' }
} = defineProps<{
  /** The folder's name. */
  name: string
  /** The documents in it, subfolders included. */
  count: number
  state?: OrganizeState
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ confirm: [] }>()

const t = useMessages('cloud/editor')
const working = computed(() => state.kind === 'working')
const failure = computed(() =>
  state.kind === 'error' ? t.value[ORGANIZE_FAILURE_MESSAGES[state.failure]] : null
)
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    :heading="t.trashFolderHeading({ name })"
    :description="t.trashFolderDescription(count)"
    :error="failure"
    :error-heading="t.organizeFailedHeading"
    @submit="emit('confirm')"
  >
    <template #footer>
      <AppDialogCancel :disabled="working" />
      <AppButton type="submit" color="error" variant="solid" :loading="working">
        {{ t.trashFolderConfirm }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
