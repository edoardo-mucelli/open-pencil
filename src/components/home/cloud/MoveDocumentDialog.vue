<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { MOVE_FAILURE_MESSAGES, type MoveState } from '@/app/cloud/documents/move'
import DestinationChoices from '@/components/save-to/DestinationChoices.vue'
import type { SaveDestination } from '@/components/save-to/types'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import saveToTheme from '@/theme/save-to'

const saveTo = tv(saveToTheme)

/**
 * Moving a Cloud document to another workspace of its server. It keeps its history, comments, and
 * shares, and leaves the list it was on. The caller closes the dialog once the move is done.
 */
const { name, destinations, state } = defineProps<{
  /** The document's name. */
  name: string
  /** The workspaces it may go to. */
  destinations: SaveDestination[]
  state: MoveState
}>()

const open = defineModel<boolean>('open', { default: false })
/** The chosen destination's key. */
const destination = defineModel<string>('destination', { default: '' })
const emit = defineEmits<{ move: [] }>()

const ui = saveTo()
const t = useMessages('cloud/editor')
const moving = computed(() => state.kind === 'moving')
const error = computed(() =>
  state.kind === 'error' ? t.value[MOVE_FAILURE_MESSAGES[state.failure]] : null
)
const chosen = computed(() => destinations.some((entry) => entry.key === destination.value))
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    :heading="t.moveHeading({ name })"
    :description="t.moveDescription"
    :error="error"
    :error-heading="t.moveFailedHeading"
    @submit="emit('move')"
  >
    <fieldset :class="ui.stack()" :disabled="moving">
      <AppFormField v-if="destinations.length" :label="t.moveWhere" :label-for="false">
        <template #default="{ labelId }">
          <DestinationChoices
            v-model="destination"
            :destinations="destinations"
            :labelledby="labelId"
          />
        </template>
      </AppFormField>
      <p v-else :class="ui.note()">{{ t.moveNoWorkspaces }}</p>
    </fieldset>
    <template #footer>
      <AppDialogCancel :disabled="moving" />
      <AppButton
        type="submit"
        color="primary"
        variant="solid"
        :loading="moving"
        :disabled="!chosen"
      >
        {{ t.moveAction }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
