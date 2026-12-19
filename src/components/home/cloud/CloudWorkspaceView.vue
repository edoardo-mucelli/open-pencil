<script setup lang="ts">
import { computed, provide, watch } from 'vue'

import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { buildFolderTree, folderChain, type FolderNode, type FolderRow } from '@/app/home/folders'
import { searchFolderTree, searchOpenFolderIDs } from '@/app/home/folders/search'
import { useOpenFolders } from '@/app/home/open-folders'
import { visibleDocumentIDs } from '@/app/home/selection'
import { documentSelectionKey } from '@/app/home/selection/context'
import { useDocumentSelection } from '@/app/home/selection/use'
import { formatStorageBytes } from '@/app/storage/format-bytes'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppProgress from '@/components/ui/feedback/AppProgress.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import CloudDocumentList from './CloudDocumentList.vue'
import CloudFolder from './CloudFolder.vue'
import CloudSelectionBar from './CloudSelectionBar.vue'
import type { CloudDocumentRow } from './types'

/**
 * One Cloud workspace on the home tab: its files with where each stands against the server, how
 * much of the workspace's storage they use, and what needs attention.
 */
const {
  heading,
  subtitle,
  role = null,
  documents,
  usage = null,
  state = 'ready',
  canCreate = false,
  canDelete = false,
  folderScope = null,
  canMove = false,
  canOrganize = false,
  folders = [],
  query = ''
} = defineProps<{
  heading: string
  subtitle?: string
  /** The person's role in the workspace, when it is a workspace rather than a shared list. */
  role?: string | null
  documents: CloudDocumentRow[]
  usage?: { usedBytes: number; totalBytes: number | null } | null
  state?: 'loading' | 'ready' | 'offline' | 'error'
  /** The person may create designs here. */
  canCreate?: boolean
  /** The person may delete the designs listed here. */
  canDelete?: boolean
  /**
   * The workspace whose files are grouped into its folders, under which each folder's open state
   * is kept; none lists the files flat.
   */
  folderScope?: string | null
  /** The person may ask to move the designs and folders listed here to another workspace or folder. */
  canMove?: boolean
  /** The person may rename documents and make, rename, and delete folders in the workspace. */
  canOrganize?: boolean
  /** The workspace's folders on the server, empty ones too, which the documents sit in by `folderId`. */
  folders?: readonly FolderRow[]
  /**
   * Home's search, already folded with `searchFold`. Folders stay listed with only the documents
   * that match, and those holding a match open; `documents` are still all of the workspace's.
   */
  query?: string
}>()

const view = defineModel<'grid' | 'list'>('view', { default: 'grid' })
/** The IDs of the documents selected on the cards, in the order they were picked. */
const selection = defineModel<string[]>('selection', { default: () => [] })
const emit = defineEmits<{
  open: [document: CloudDocumentRow]
  delete: [document: CloudDocumentRow]
  move: [document: CloudDocumentRow]
  rename: [document: CloudDocumentRow]
  renameFolder: [folder: FolderNode<CloudDocumentRow>]
  moveFolder: [folder: FolderNode<CloudDocumentRow>]
  /** The selected documents are to be moved, or moved to Trash. */
  moveSelection: []
  trashSelection: []
  /** A click would select more than a selection may hold. */
  selectionLimit: []
  /** A folder is made inside `parent`, the workspace's top level when it is null. */
  newFolder: [parent: { id: string; name: string } | null]
  trashFolder: [folder: FolderNode<CloudDocumentRow>]
  newDesign: []
  members: []
  refresh: []
  reviewConflicts: []
}>()

const t = useMessages('cloud/editor')
const common = useMessages('common')
const conflicts = computed(() => documents.filter((document) => document.sync === 'conflict'))
const usageLabel = computed(() => {
  if (!usage) return null
  const used = formatStorageBytes(usage.usedBytes)
  return usage.totalBytes === null
    ? t.value.homeUsageUsed({ used })
    : t.value.homeUsageOf({ used, total: formatStorageBytes(usage.totalBytes) })
})
const { locale } = useLocale()
const flat = computed(() => documents.map((item) => ({ item, label: item.name })))
const tree = computed(() =>
  folderScope === null
    ? null
    : buildFolderTree(documents, folders, {
        nameOf: (document) => document.name,
        folderOf: (document) => document.folderId,
        locale: locale.value
      })
)
// The tree as drawn: during a search, every folder with only the documents that match.
const shown = computed(() => (tree.value ? searchFolderTree(tree.value, query) : null))
// A folder's events carry it as the workspace holds it, never as a search shows it, so the count a
// dialog quotes ("moves its 5 documents") is the folder's whole, not its matches.
const wholeFolders = computed(() => {
  const found = new Map<string, FolderNode<CloudDocumentRow>>()
  const visit = (folder: FolderNode<CloudDocumentRow>) => {
    found.set(folder.id, folder)
    folder.folders.forEach(visit)
  }
  tree.value?.folders.forEach(visit)
  return found
})
const whole = (folder: FolderNode<CloudDocumentRow>) => wholeFolders.value.get(folder.id) ?? folder
const search = computed(() =>
  query && shown.value ? { query, open: searchOpenFolderIDs(shown.value) } : null
)
const nothingFound = computed(
  () =>
    shown.value !== null &&
    search.value !== null &&
    shown.value.documents.length === 0 &&
    shown.value.folders.every((folder) => folder.count === 0)
)
// A workspace that is one folder shows it open; with more, or with loose files, all start closed.
const openFolders = useOpenFolders(
  () => folderScope ?? '',
  () => {
    const [only, ...others] = tree.value?.folders ?? []
    return only && !others.length && !tree.value?.documents.length ? [only.id] : []
  },
  () => search.value
)
// Documents are selected where the person may delete them. The range a Shift click takes follows
// the cards as drawn, folders that are closed left out, and a search keeps only its matches. What
// is not drawn is not selected either: closing a folder takes its documents off the selection, so
// an action never reaches a card the person cannot see.
const drawn = () =>
  shown.value
    ? visibleDocumentIDs(shown.value, (document) => document.id, openFolders.isOpen)
    : flat.value.map((entry) => entry.item.id)
const selecting = useDocumentSelection(selection, {
  order: drawn,
  listed: drawn,
  limited: () => emit('selectionLimit')
})
provide(documentSelectionKey, { selected: selecting.selected, select: selecting.select })
// A folder made while its parents are closed would be made out of sight, so they open. The first
// reading of a workspace is no folder made.
watch(
  () => folders,
  (now, before) => {
    if (before.length === 0) return
    const known = new Set(before.map((folder) => folder.id))
    for (const folder of now.filter((candidate) => !known.has(candidate.id))) {
      for (const parent of folderChain(now, folder.parentId)) openFolders.setOpen(parent.id, true)
    }
  }
)
</script>

<template>
  <section class="flex min-w-0 flex-col gap-4">
    <header class="flex flex-wrap items-start gap-x-4 gap-y-2">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <h1 class="truncate text-base font-semibold">{{ heading }}</h1>
          <AppBadge v-if="role">{{ role }}</AppBadge>
        </div>
        <div
          v-if="subtitle || usageLabel"
          class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs whitespace-nowrap text-muted"
        >
          <span v-if="subtitle">{{ subtitle }}</span>
          <span v-if="subtitle && usageLabel" aria-hidden="true">·</span>
          <template v-if="usage && usage.totalBytes !== null && usageLabel">
            <AppProgress
              :amount="{ value: usage.usedBytes, max: usage.totalBytes }"
              :aria-label="t.homeOwnerStorage({ usage: usageLabel })"
              :ui="{ root: 'w-16' }"
            />
            <span>{{ usageLabel }}</span>
          </template>
          <span v-else-if="usageLabel">{{ usageLabel }}</span>
        </div>
      </div>
      <div class="flex items-center gap-1">
        <AppButton
          v-if="canOrganize && folderScope !== null"
          size="sm"
          variant="ghost"
          data-test-id="home-new-folder"
          @click="emit('newFolder', null)"
        >
          <template #leading><icon-lucide-folder-plus class="size-3.5" /></template>
          {{ t.homeNewFolder }}
        </AppButton>
        <AppButton v-if="role" size="sm" variant="ghost" @click="emit('members')">
          <template #leading><icon-lucide-users class="size-3.5" /></template>
          {{ t.homeMembers }}
        </AppButton>
        <IconButton :label="common.refresh" class="size-7" @click="emit('refresh')">
          <icon-lucide-refresh-cw class="size-3.5" />
        </IconButton>
        <SegmentedControl
          v-model="view"
          required
          :label="t.homeView"
          :options="[
            { value: 'grid', label: t.homeGrid },
            { value: 'list', label: t.homeList }
          ]"
        >
          <template #option="{ option }">
            <icon-lucide-layout-grid v-if="option.value === 'grid'" class="size-3.5" />
            <icon-lucide-list v-else class="size-3.5" />
          </template>
        </SegmentedControl>
      </div>
    </header>

    <CloudSelectionBar
      v-if="canDelete"
      :count="selection.length"
      :can-move="canMove"
      :can-trash="canDelete"
      @move="emit('moveSelection')"
      @trash="emit('trashSelection')"
      @clear="selecting.clear"
    />

    <AppAlert
      v-if="state === 'offline'"
      tone="info"
      :heading="t.homeOfflineHeading"
      :description="t.homeOfflineDescription"
    />
    <AppAlert
      v-else-if="state === 'error'"
      tone="error"
      :heading="t.homeLoadFailedHeading"
      :description="t.homeLoadFailedDescription"
    >
      <template #actions>
        <AppButton size="sm" variant="outline" @click="emit('refresh')">{{ t.tryAgain }}</AppButton>
      </template>
    </AppAlert>
    <AppAlert
      v-if="conflicts.length"
      tone="warning"
      :heading="
        conflicts.length === 1
          ? t.changedInTwoPlaces({ name: conflicts[0]?.name ?? '' })
          : t.homeConflicts(conflicts.length)
      "
      :description="t.conflictDescription"
    >
      <template #actions>
        <AppButton size="sm" variant="outline" @click="emit('reviewConflicts')">{{
          t.homeReview
        }}</AppButton>
      </template>
    </AppAlert>

    <div
      v-if="state === 'loading'"
      class="grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))]"
      role="status"
      :aria-label="t.homeLoadingFiles"
    >
      <div v-for="index in 4" :key="index" class="min-w-0 animate-pulse motion-reduce:animate-none">
        <div class="aspect-video rounded-lg border border-border bg-panel-field" />
        <div class="mt-2 h-3 w-2/3 rounded bg-panel-field" />
        <div class="mt-1.5 h-2.5 w-1/3 rounded bg-panel-field" />
      </div>
    </div>

    <AppPlaceholder
      v-else-if="documents.length === 0 && !tree?.folders.length"
      size="page"
      label-as="h2"
      :label="role ? t.homeEmptyWorkspace({ workspace: heading }) : t.homeNothingShared"
      :description="role ? t.homeEmptyWorkspaceDescription : t.homeNothingSharedDescription"
      :ui="{ root: 'rounded-lg border border-dashed border-border py-10' }"
    >
      <template #icon><icon-lucide-layers class="size-5" /></template>
      <template v-if="canCreate" #action>
        <AppButton color="primary" variant="solid" @click="emit('newDesign')">
          <template #leading><icon-lucide-plus class="size-3.5" /></template>
          {{ t.homeNewDesign }}
        </AppButton>
      </template>
    </AppPlaceholder>

    <AppPlaceholder
      v-else-if="nothingFound && !shown?.folders.length"
      size="compact"
      :fill="false"
      :label="common.noResults"
      :ui="{ root: 'rounded-lg border border-dashed border-border py-8' }"
    >
      <template #icon><icon-lucide-search-x class="size-4" /></template>
    </AppPlaceholder>

    <div
      v-else-if="shown"
      :data-view="view"
      class="flex min-w-0 flex-col gap-5 data-[view=list]:gap-3"
    >
      <CloudFolder
        v-for="folder in shown.folders"
        :key="folder.id"
        :folder="folder"
        :view="view"
        :searching="search !== null"
        :can-delete="canDelete"
        :can-move="canMove"
        :can-organize="canOrganize"
        :is-open="openFolders.isOpen"
        @open="emit('open', $event)"
        @delete="emit('delete', $event)"
        @move="emit('move', $event)"
        @rename="emit('rename', $event)"
        @toggle="openFolders.setOpen"
        @rename-folder="emit('renameFolder', whole($event))"
        @move-folder="emit('moveFolder', whole($event))"
        @new-folder="emit('newFolder', { id: $event.id, name: $event.name })"
        @trash-folder="emit('trashFolder', whole($event))"
      />
      <CloudDocumentList
        v-if="shown.documents.length"
        :entries="shown.documents"
        :view="view"
        :can-delete="canDelete"
        :can-move="canMove"
        :can-rename="canOrganize"
        @open="emit('open', $event)"
        @delete="emit('delete', $event)"
        @move="emit('move', $event)"
        @rename="emit('rename', $event)"
      />
    </div>

    <CloudDocumentList
      v-else
      :entries="flat"
      :view="view"
      :can-delete="canDelete"
      :can-move="canMove"
      :can-rename="canOrganize"
      @open="emit('open', $event)"
      @delete="emit('delete', $event)"
      @move="emit('move', $event)"
      @rename="emit('rename', $event)"
    />
  </section>
</template>
