<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { isBlankName } from '@/app/home/folders'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

import { cloudMoveTree } from './ui'

/**
 * The row where a new folder is named inside the one picked: Enter makes it, Escape leaves it. A
 * blank name is refused, and the server's refusal, such as a name a folder beside it has, is told,
 * each with the reason under the field and the name left to correct. It starts empty each time it
 * is shown.
 */
const { error = null, pending = false } = defineProps<{
  /** Why the server refused the name last asked, until the name changes. */
  error?: string | null
  /** The server is making the folder. */
  pending?: boolean
}>()
const emit = defineEmits<{ create: [name: string]; edit: []; cancel: [] }>()

const t = useMessages('cloud/editor')
const ui = cloudMoveTree()
const input = useTemplateRef<{ focus: () => void }>('input')
const name = ref('')
const attempted = ref(false)
const message = computed(() => {
  if (error) return error
  return isBlankName(name.value) && attempted.value ? t.value.nameRequired : null
})

// Late-mounted content does not take the `autofocus` attribute.
onMounted(() => input.value?.focus())
// A refused name is corrected in place, so the field takes the focus back once it is free again.
watch(
  () => pending,
  async (now) => {
    if (now) return
    await nextTick()
    input.value?.focus()
  }
)
// Changing the name takes back what the server said of the last one.
watch(name, () => emit('edit'))

function submit() {
  attempted.value = true
  if (!isBlankName(name.value) && !pending) emit('create', name.value.trim())
}
</script>

<template>
  <div :class="ui.draft()">
    <AppFormField :label="t.moveFolderName" label-hidden :error="message">
      <template #default="{ id, invalid, describedBy }">
        <div :class="ui.draftRow()">
          <icon-lucide-folder class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
          <AppInput
            :id="id"
            ref="input"
            v-model="name"
            size="xs"
            :placeholder="t.moveFolderName"
            :disabled="pending"
            :state="invalid ? 'invalid' : 'idle'"
            :aria-invalid="invalid || undefined"
            :aria-describedby="describedBy"
            data-test-id="move-new-folder-input"
            class="min-w-0 flex-1"
            @keydown.enter.prevent="submit"
            @keydown.esc.prevent.stop="emit('cancel')"
          />
        </div>
      </template>
    </AppFormField>
  </div>
</template>
