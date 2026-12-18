<script setup lang="ts">
import { groupBy } from 'es-toolkit'
import { RadioGroupItem, RadioGroupRoot, type AcceptableValue } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import saveToTheme from '@/theme/save-to'

import type { SaveDestination } from './types'

const saveTo = tv(saveToTheme)

/**
 * The places a document can go, one choice each: workspaces grouped by the server they are on
 * when there is more than one, and the storage bucket. A place the person only views is shown
 * but cannot be chosen.
 */
const { destinations, labelledby } = defineProps<{
  destinations: SaveDestination[]
  /** The ID of the element that names the choice. */
  labelledby: string
}>()
/** The chosen destination's key. */
const destination = defineModel<string>({ default: '' })

function choose(value: AcceptableValue) {
  if (typeof value === 'string') destination.value = value
}

const ui = saveTo()
const t = useMessages('cloud/editor')
/** Destinations by the server they are on; the bucket is a group of its own. */
const groups = computed(() =>
  Object.values(groupBy(destinations, (entry) => entry.place?.id ?? '')).map((entries) => ({
    id: entries[0]?.place?.id ?? '',
    label: entries[0]?.place?.label ?? t.value.saveStorageGroup,
    entries
  }))
)
const roles = computed(() => ({
  viewer: t.value.viewOnly,
  editor: t.value.roleEditor,
  admin: t.value.roleAdmin
}))
</script>

<template>
  <RadioGroupRoot
    :model-value="destination"
    :aria-labelledby="labelledby"
    :class="ui.choices()"
    @update:model-value="choose"
  >
    <template v-for="group in groups" :key="group.id">
      <span v-if="groups.length > 1" :class="ui.server()">{{ group.label }}</span>
      <RadioGroupItem
        v-for="entry in group.entries"
        :key="entry.key"
        :value="entry.key"
        :disabled="entry.role === 'viewer'"
        :class="ui.choice()"
      >
        <icon-lucide-globe v-if="entry.public" :class="ui.choiceIcon()" />
        <icon-lucide-layers v-else-if="entry.kind === 'workspace'" :class="ui.choiceIcon()" />
        <icon-lucide-database v-else :class="ui.choiceIcon()" />
        <span :class="ui.choiceLabel()">{{ entry.label }}</span>
        <span v-if="entry.public" :class="ui.choiceRole()">{{ t.savePublicLabel }}</span>
        <span v-else-if="entry.role" :class="ui.choiceRole()">
          {{ roles[entry.role] }}
        </span>
        <span :class="ui.choiceMark()" aria-hidden="true" />
      </RadioGroupItem>
    </template>
  </RadioGroupRoot>
</template>
