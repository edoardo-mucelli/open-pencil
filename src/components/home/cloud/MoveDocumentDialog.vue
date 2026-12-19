<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { MOVE_FAILURE_MESSAGES, type MoveState } from '@/app/cloud/documents/move'
import type { FolderListing, MoveLocation } from '@/app/home/folders/picker'
import type { SaveDestination } from '@/components/save-to/types'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import saveToTheme from '@/theme/save-to'

import CloudBatchFailures from './CloudBatchFailures.vue'
import MoveDocumentTree from './MoveDocumentTree.vue'

const saveTo = tv(saveToTheme)

/**
 * Moving Cloud documents, or a folder, into a workspace of their server, or into a folder of one,
 * their own included: the way a file browser moves a file. They keep their history, comments, and
 * shares. The caller reads each workspace when the tree asks, says what is moved in the heading,
 * and closes the dialog once the move is done. Many documents move one after another, which the
 * dialog counts, and the ones that did not move are listed in it with why.
 */
const { heading, description, failedHeading, destinations, listings, current, blocked, state } =
  defineProps<{
    /** What is moved, said for the dialog's heading. */
    heading: string
    /** What moving it keeps; the one for documents when none is given. */
    description?: string
    /** The alert's heading when the move failed; the document's when none is given. */
    failedHeading?: string
    /** The workspaces it may go to. */
    destinations: SaveDestination[]
    /** What each workspace holds, by destination key, as far as it has been read. */
    listings: Readonly<Record<string, FolderListing>>
    /** The workspace and folder it is in now, when it is in one. */
    current: MoveLocation | null
    /** A folder being moved, which it and the folders inside it cannot be moved into. */
    blocked?: MoveLocation | null
    state: MoveState
  }>()

const open = defineModel<boolean>('open', { default: false })
/** The place picked; nothing is picked until the person picks one. */
const selection = defineModel<MoveLocation | null>('selection', { default: null })
const emit = defineEmits<{ move: []; load: [key: string] }>()

const ui = saveTo()
const t = useMessages('cloud/editor')
const moving = computed(() => state.kind === 'moving')
const progress = computed(() => (state.kind === 'moving' ? (state.progress ?? null) : null))
const failures = computed(() =>
  state.kind === 'partial'
    ? state.failed.map((item) => ({
        id: item.id,
        name: item.name,
        reason: t.value[MOVE_FAILURE_MESSAGES[item.failure]]
      }))
    : []
)
// A failure of one move is the dialog's own alert; the list of many comes with an alert before it.
const error = computed(() =>
  state.kind === 'error' ? t.value[MOVE_FAILURE_MESSAGES[state.failure]] : null
)
/** While a new folder is being named, Escape leaves the name rather than the dialog. */
const creating = ref(false)

function keepDialogWhileNaming(event: KeyboardEvent) {
  if (creating.value) event.preventDefault()
}
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    size="md"
    :heading="heading"
    :description="description ?? t.moveDescription"
    :error="error"
    :error-heading="failedHeading ?? t.moveFailedHeading"
    @escape-key-down="keepDialogWhileNaming"
    @submit="emit('move')"
  >
    <fieldset v-if="destinations.length" :class="ui.stack()" :disabled="moving">
      <MoveDocumentTree
        v-model:selection="selection"
        v-model:creating="creating"
        :destinations="destinations"
        :listings="listings"
        :current="current"
        :blocked="blocked ?? null"
        :disabled="moving"
        @load="emit('load', $event)"
      />
    </fieldset>
    <p v-else :class="ui.note()">{{ t.moveNoWorkspaces }}</p>
    <p v-if="progress" role="status" :class="ui.note()">
      {{ t.moveProgress({ current: progress.current, total: progress.total }) }}
    </p>
    <template v-if="state.kind === 'partial'">
      <AppAlert
        tone="error"
        :heading="t.moveManyFailedHeading(state.failed.length)"
        :description="t.batchPartialDescription"
      />
      <CloudBatchFailures :items="failures" />
    </template>
    <template #footer>
      <AppDialogCancel :disabled="moving" />
      <AppButton
        type="submit"
        color="primary"
        variant="solid"
        :loading="moving"
        :disabled="!selection"
      >
        {{ t.moveHere }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
