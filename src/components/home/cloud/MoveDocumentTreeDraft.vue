<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, onMounted, ref, useId, useTemplateRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { nameProblem } from '@/app/home/folders/names'
import AppInput from '@/components/ui/input/AppInput.vue'
import moveTreeTheme from '@/theme/home/move-tree'

const moveTree = tv(moveTreeTheme)

/**
 * The row where a new folder is named inside the one picked: Enter makes it, Escape leaves it. A
 * blank name, or one that holds the folder separator, is refused with the reason under the field.
 * It starts empty each time it is shown.
 */
const emit = defineEmits<{ create: [name: string]; cancel: [] }>()

const t = useMessages('cloud/editor')
const ui = moveTree()
const input = useTemplateRef<{ focus: () => void }>('input')
const name = ref('')
const attempted = ref(false)
const errorID = useId()
const message = computed(() => {
  const problem = nameProblem(name.value)
  if (problem === 'separator') return t.value.nameHasSeparator
  return problem === 'empty' && attempted.value ? t.value.nameRequired : null
})

// Late-mounted content does not take the `autofocus` attribute.
onMounted(() => input.value?.focus())

function submit() {
  attempted.value = true
  if (nameProblem(name.value) === null) emit('create', name.value.trim())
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
