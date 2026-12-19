<script setup lang="ts">
import { uniq } from 'es-toolkit/array'
import { TreeItem, TreeRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import type { CreateFolderOutcome } from '@/app/cloud/documents/move'
import { ORGANIZE_FAILURE_MESSAGES, type OrganizeFailure } from '@/app/cloud/documents/organize'
import {
  expandedFor,
  expandableIDs,
  isPickerPlace,
  locationNodeID,
  pickerPlaces,
  pickerTree,
  sameLocation,
  searchPickerTree,
  withDraftRow,
  workspaceNodeID,
  type FolderListing,
  type MoveLocation,
  type PickerNode,
  type PickerWorkspace
} from '@/app/home/folders/picker'
import type { SaveDestination } from '@/components/save-to/types'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import moveTreeTheme from '@/theme/home/move-tree'

import MoveDocumentTreeRow from './MoveDocumentTreeRow.vue'

const moveTree = tv(moveTreeTheme)

/**
 * Where a Cloud document may go, as a folder manager shows it: a search, then the server's
 * workspaces and, below each, its folders, to any depth. A workspace is read when it is opened,
 * or when a search needs it. The workspace and folder the document is in are open to start with
 * and marked; they are no place to move it to. A click or Enter picks a place, the chevron or the
 * arrow keys open and close it, and New folder names a folder inside the place last clicked: it is
 * made on the server at once and picked, and a name taken beside it is told in its row, which
 * stays open to be corrected.
 */
const {
  destinations,
  listings,
  current = null,
  blocked = null,
  disabled = false,
  createFolder
} = defineProps<{
  /** The workspaces it may go to, in the order shown. */
  destinations: SaveDestination[]
  /** What each workspace holds, by destination key, as far as it has been read. */
  listings: Readonly<Record<string, FolderListing>>
  /** Where the document is now. */
  current?: MoveLocation | null
  /** A folder being moved: it and the folders inside it are shown, but cannot be picked. */
  blocked?: MoveLocation | null
  disabled?: boolean
  /** Makes a folder on the server inside a place; the place it is, or why it was refused. */
  createFolder: (parent: MoveLocation, name: string) => Promise<CreateFolderOutcome>
}>()
/** The place picked, none until the person picks one. */
const selection = defineModel<MoveLocation | null>('selection', { default: null })
/** Whether a new folder is being named, which keeps Escape from closing the dialog. */
const creating = defineModel<boolean>('creating', { default: false })
const emit = defineEmits<{ load: [key: string] }>()

const t = useMessages('cloud/editor')
const { locale } = useLocale()
const ui = moveTree()

const query = ref('')
const expanded = ref<string[]>(expandedFor(current))
/** The place last clicked, the current one too, which New folder adds a folder to. */
const active = shallowRef<MoveLocation | null>(selection.value)
const draft = shallowRef<MoveLocation | null>(null)
/** Why the folder being named was not made, told in its row; it stays until the name changes. */
const draftFailure = ref<OrganizeFailure | null>(null)
const draftPending = ref(false)
const draftError = computed(() =>
  draftFailure.value ? t.value[ORGANIZE_FAILURE_MESSAGES[draftFailure.value]] : null
)

const workspaces = computed<PickerWorkspace[]>(() =>
  destinations.map((destination) => ({
    key: destination.key,
    label: destination.label,
    listing: listings[destination.key] ?? { state: 'loading' }
  }))
)
const tree = computed(() => pickerTree(workspaces.value, blocked, locale.value))
const shown = computed(() => searchPickerTree(tree.value, query.value, selection.value))
const items = computed(() => (draft.value ? withDraftRow(shown.value, draft.value) : shown.value))
const selectedNode = computed(() =>
  pickerPlaces(shown.value).find((place) => sameLocation(place.location, selection.value))
)
const searching = computed(() => query.value.trim() !== '')
const canDraft = computed(() => {
  const place = active.value
  return place !== null && listings[place.key]?.state === 'ready'
})

// The folders above the document's own show once its workspace is read.
watch(
  () => {
    const listing = current ? listings[current.key] : undefined
    return listing?.state === 'ready' ? listing.folders : null
  },
  (folders) => {
    if (folders) expanded.value = uniq([...expanded.value, ...expandedFor(current, folders)])
  },
  { immediate: true }
)
// A workspace is read once it is open: at the start for the one the document is in, then as the
// person opens the others. The server answers a repeated ask without a second read.
const workspaceByNode = computed(
  () => new Map(destinations.map((entry) => [workspaceNodeID(entry.key), entry.key]))
)
watch(
  expanded,
  (now, before = []) => {
    for (const id of now.filter((candidate) => !before.includes(candidate))) {
      const key = workspaceByNode.value.get(id)
      if (key) emit('load', key)
    }
  },
  { immediate: true }
)
// A search looks in every workspace, and opens the way to what it finds.
watch(searching, (now) => {
  if (now) for (const destination of destinations) emit('load', destination.key)
  draft.value = null
})
watch(draft, () => {
  draftFailure.value = null
})
watch(
  () => (searching.value ? expandableIDs(shown.value) : []),
  (ids) => {
    if (ids.length) expanded.value = uniq([...expanded.value, ...ids])
  }
)
watch(draft, (place) => {
  creating.value = place !== null
})
onBeforeUnmount(() => {
  creating.value = false
})

/** A press or Enter on a row picks its place; the tree's own selection stays out of it. */
function choose(event: CustomEvent, node: PickerNode) {
  event.preventDefault()
  if (disabled || !isPickerPlace(node) || (node.kind === 'folder' && node.blocked)) return
  if (draft.value && !sameLocation(draft.value, node.location)) draft.value = null
  // New folder needs the workspace read, even when the person picks it without opening it.
  emit('load', node.location.key)
  active.value = node.location
  if (!sameLocation(node.location, current)) selection.value = node.location
}

/** A press toggles nothing: the chevron, and Left and Right, open and close a row. */
function keepClickFromToggling(event: CustomEvent<{ originalEvent?: Event }>) {
  if (event.detail.originalEvent?.type === 'click') event.preventDefault()
}

function startDraft() {
  const place = active.value
  if (!place || !canDraft.value) return
  draft.value = place
  expanded.value = uniq([...expanded.value, locationNodeID(place)])
}

async function create(name: string) {
  const parent = draft.value
  if (!parent || draftPending.value) return
  draftPending.value = true
  draftFailure.value = null
  const result = await createFolder(parent, name)
  draftPending.value = false
  if (!result.ok) {
    draftFailure.value = result.failure
    return
  }
  // The person may have left the row while the server answered; the folder exists all the same.
  if (sameLocation(draft.value, parent)) draft.value = null
  active.value = result.place
  // The tree draws the new folder first: it takes a selection of a row it has not drawn yet only
  // from the next update on.
  await nextTick()
  selection.value = result.place
}
</script>

<template>
  <div :class="ui.root()">
    <AppInput
      v-model="query"
      type="search"
      :aria-label="t.moveSearch"
      :placeholder="t.moveSearch"
      :disabled="disabled"
      data-test-id="move-search"
      @keydown.enter.prevent
    >
      <template #leading><icon-lucide-search class="size-3.5" aria-hidden="true" /></template>
    </AppInput>
    <div :class="ui.tree()">
      <TreeRoot
        v-if="items.length"
        v-slot="{ flattenItems }"
        v-model:expanded="expanded"
        as="div"
        :model-value="selectedNode"
        :items="items"
        :get-key="(node: PickerNode) => node.id"
        :get-children="(node: PickerNode) => ('children' in node ? node.children : undefined)"
        :disabled="disabled"
        :aria-label="t.moveTree"
        class="flex flex-col gap-px"
      >
        <TreeItem
          v-for="row in flattenItems"
          :key="row._id"
          v-slot="{ isExpanded, handleToggle }"
          as-child
          v-bind="row.bind"
          @select="(event: CustomEvent) => choose(event, row.value)"
          @toggle="keepClickFromToggling"
        >
          <MoveDocumentTreeRow
            :node="row.value"
            :level="row.level"
            :expanded="isExpanded"
            :has-children="row.hasChildren"
            :current="isPickerPlace(row.value) && sameLocation(row.value.location, current)"
            :blocked="row.value.kind === 'folder' && row.value.blocked"
            :draft-error="draftError"
            :draft-pending="draftPending"
            @toggle="handleToggle"
            @retry="emit('load', $event)"
            @create="create"
            @edit="draftFailure = null"
            @cancel="draft = null"
          />
        </TreeItem>
      </TreeRoot>
      <AppPlaceholder v-else size="compact" :fill="false" :label="t.moveNoMatches" />
    </div>
    <div :class="ui.footer()">
      <AppButton
        size="xs"
        variant="ghost"
        :disabled="disabled || !canDraft"
        data-test-id="move-new-folder"
        @click="startDraft"
      >
        <template #leading><icon-lucide-folder-plus class="size-3.5" /></template>
        {{ t.moveNewFolder }}
      </AppButton>
    </div>
  </div>
</template>
