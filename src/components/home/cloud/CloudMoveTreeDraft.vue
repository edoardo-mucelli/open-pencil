<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, nextTick, onMounted, ref, useId, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { isBlankName } from '@/app/home/folders'
import AppInput from '@/components/ui/input/AppInput.vue'
import moveTreeTheme from '@/theme/home/move-tree'

const moveTree = tv(moveTreeTheme)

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
const ui = moveTree()
const input = useTemplateRef<{ focus: () => void }>('input')
const name = ref('')
const attempted = ref(false)
const errorID = useId()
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
    <div :class="ui.draftRow()">
      <icon-lucide-folder class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
      <AppInput
        ref="input"
        v-model="name"
        size="xs"
        :aria-label="t.moveFolderName"
        :placeholder="t.moveFolderName"
        :disabled="pending"
        :state="message ? 'invalid' : 'idle'"
        :aria-invalid="message ? true : undefined"
        :aria-describedby="message ? errorID : undefined"
        data-test-id="move-new-folder-input"
        class="min-w-0 flex-1"
        @keydown.enter.prevent="submit"
        @keydown.esc.prevent.stop="emit('cancel')"
      />
    </div>
    <p v-if="message" :id="errorID" role="alert" :class="ui.draftError()">{{ message }}</p>
  </div>
</template>
