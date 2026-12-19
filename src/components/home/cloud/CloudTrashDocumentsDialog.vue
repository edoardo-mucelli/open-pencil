<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { TrashManyState } from '@/app/cloud/documents/trash'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

import CloudBatchFailures from './CloudBatchFailures.vue'

/**
 * Asking before several selected documents go to Trash, and how many do. They go one after
 * another, which the dialog counts, and can be restored from Trash for a while. The ones that did
 * not go are listed in it, and Move to Trash tries those again; the caller closes the dialog once
 * every one is in Trash.
 */
const { count, state = { kind: 'ready' } } = defineProps<{
  /** The documents asked about. */
  count: number
  state?: TrashManyState
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ confirm: [] }>()

const t = useMessages('cloud/editor')
const working = computed(() => state.kind === 'working')
const progress = computed(() => (state.kind === 'working' ? (state.progress ?? null) : null))
const failures = computed(() =>
  state.kind === 'partial'
    ? state.failed.map((item) => ({
        id: item.id,
        name: item.name,
        reason: t.value.batchTrashFailed
      }))
    : []
)
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    :heading="t.trashManyHeading(count)"
    :description="t.trashManyDescription"
    @submit="emit('confirm')"
  >
    <!-- Only progress or what failed fills the body; before that the dialog just asks. -->
    <template v-if="progress || state.kind === 'partial'" #default>
      <p v-if="progress" role="status" class="text-xs text-muted">
        {{ t.trashProgress({ current: progress.current, total: progress.total }) }}
      </p>
      <template v-if="state.kind === 'partial'">
        <AppAlert
          tone="error"
          :heading="t.trashManyFailedHeading(state.failed.length)"
          :description="t.batchPartialDescription"
        />
        <CloudBatchFailures :items="failures" />
      </template>
    </template>
    <template #footer>
      <AppDialogCancel :disabled="working" />
      <AppButton type="submit" color="error" variant="solid" :loading="working">
        {{ t.trashFolderConfirm }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
