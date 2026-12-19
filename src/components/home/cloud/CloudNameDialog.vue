<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { ORGANIZE_FAILURE_MESSAGES, type OrganizeState } from '@/app/cloud/documents/organize'
import { nameProblem } from '@/app/home/folders/names'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

/**
 * Asking for one name in a workspace's file list: a document's new label, a folder's new name, or
 * the name of a folder to make. A name is not blank and does not hold the folder separator, since
 * that would be several folders; the caller closes the dialog once the work is done. The name and
 * whether to say what is wrong with it are the opener's, which starts them as it wants.
 */
const {
  heading,
  action,
  state = { kind: 'ready' }
} = defineProps<{
  heading: string
  /** What the main button says: Rename, Create. */
  action: string
  state?: OrganizeState
}>()
const open = defineModel<boolean>('open', { default: false })
const name = defineModel<string>('name', { default: '' })
/** Whether a try was made, from which a blank or invalid name is explained. */
const attempted = defineModel<boolean>('attempted', { default: false })
const emit = defineEmits<{ submit: [name: string] }>()

const t = useMessages('cloud/editor')
const working = computed(() => state.kind === 'working')
const failure = computed(() =>
  state.kind === 'error' ? t.value[ORGANIZE_FAILURE_MESSAGES[state.failure]] : null
)
const problem = computed(() => {
  const found = nameProblem(name.value)
  if (found === 'separator') return t.value.nameHasSeparator
  return found === 'empty' && attempted.value ? t.value.nameRequired : null
})

function submit() {
  attempted.value = true
  if (nameProblem(name.value) === null) emit('submit', name.value.trim())
}
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    :heading="heading"
    :error="failure"
    :error-heading="t.organizeFailedHeading"
    @submit="submit"
  >
    <AppFormField :label="t.folderNameLabel" :error="problem">
      <template #default="{ id, invalid, describedBy }">
        <AppInput
          :id="id"
          v-model="name"
          autofocus
          :disabled="working"
          :state="invalid ? 'invalid' : 'idle'"
          :aria-invalid="invalid || undefined"
          :aria-describedby="describedBy"
          data-test-id="home-name-input"
        />
      </template>
    </AppFormField>
    <template #footer>
      <AppDialogCancel :disabled="working" />
      <AppButton type="submit" color="primary" variant="solid" :loading="working">
        {{ action }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
