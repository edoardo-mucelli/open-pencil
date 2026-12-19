<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { FolderNode } from '@/app/home/folders'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import iconButtonTheme from '@/theme/button/icon-button'

import CloudDocumentList from './CloudDocumentList.vue'
import type { CloudDocumentRow } from './types'

const iconButton = tv(iconButtonTheme)

/**
 * A folder of a workspace's files: a collapsible with its subfolders, then its documents. The
 * parent keeps which folders are open, so the choice outlives the list redrawing. Where the person
 * may organize the workspace, a ⋯ button and a right-click open the folder's menu: rename it, make
 * a folder in it, move it to another folder or workspace, or move it to Trash.
 */
const {
  folder,
  view,
  canDelete = false,
  canMove = false,
  canOrganize = false,
  searching = false,
  isOpen
} = defineProps<{
  folder: FolderNode<CloudDocumentRow>
  view: 'grid' | 'list'
  /** Home is searching, so the folder holds only its matches, which its count says. */
  searching?: boolean
  canDelete?: boolean
  canMove?: boolean
  /** The person may rename documents and manage folders here. */
  canOrganize?: boolean
  isOpen: (folderId: string) => boolean
}>()
const emit = defineEmits<{
  open: [document: CloudDocumentRow]
  delete: [document: CloudDocumentRow]
  move: [document: CloudDocumentRow]
  rename: [document: CloudDocumentRow]
  toggle: [folderId: string, open: boolean]
  renameFolder: [folder: FolderNode<CloudDocumentRow>]
  moveFolder: [folder: FolderNode<CloudDocumentRow>]
  newFolder: [folder: FolderNode<CloudDocumentRow>]
  trashFolder: [folder: FolderNode<CloudDocumentRow>]
}>()

const t = useMessages('cloud/editor')
const menuUI = computed(() => {
  const ui = useMenuUI({ content: 'min-w-44', item: 'justify-start gap-2' })
  return { ...ui, destructive: useMenuUI({ item: 'justify-start gap-2 text-error' }).item }
})
const empty = computed(() => folder.count === 0 && folder.folders.length === 0)
const countLabel = computed(() => {
  if (searching) {
    return folder.count > 0 ? t.value.homeFolderMatches(folder.count) : t.value.homeFolderNoMatches
  }
  if (empty.value) return t.value.homeFolderEmpty
  return folder.count > 0 ? t.value.homeFolderCount(folder.count) : null
})
const hasContent = computed(() => folder.folders.length > 0 || folder.documents.length > 0)
</script>

<template>
  <AppCollapsible
    :open="isOpen(folder.id)"
    :ui="{
      header: 'group/row',
      trigger: 'py-1 text-sm font-medium',
      label: 'flex-1',
      content: 'min-w-0'
    }"
    :data-folder="folder.id"
    @update:open="emit('toggle', folder.id, $event)"
  >
    <template #label>
      <AppContextMenuRoot :disabled="!canOrganize">
        <AppContextMenuTrigger as="span" class="flex min-w-0 items-center gap-2">
          <icon-lucide-folder class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
          <span class="truncate">{{ folder.name }}</span>
          <span v-if="countLabel" class="shrink-0 text-xs font-normal text-muted">{{
            countLabel
          }}</span>
        </AppContextMenuTrigger>
        <ContextMenuPortal v-if="canOrganize">
          <ContextMenuContent :class="menuUI.content">
            <MenuScrollArea>
              <ContextMenuItem :class="menuUI.item" @select="emit('renameFolder', folder)">
                <icon-lucide-pencil :class="menuUI.icon" />
                {{ t.homeFolderRename }}
              </ContextMenuItem>
              <ContextMenuItem :class="menuUI.item" @select="emit('newFolder', folder)">
                <icon-lucide-folder-plus :class="menuUI.icon" />
                {{ t.homeNewSubfolder }}
              </ContextMenuItem>
              <ContextMenuItem :class="menuUI.item" @select="emit('moveFolder', folder)">
                <icon-lucide-folder-input :class="menuUI.icon" />
                {{ t.homeMoveTo }}
              </ContextMenuItem>
              <ContextMenuItem :class="menuUI.destructive" @select="emit('trashFolder', folder)">
                <icon-lucide-trash-2 :class="menuUI.icon" />
                {{ t.homeFolderTrash }}
              </ContextMenuItem>
            </MenuScrollArea>
          </ContextMenuContent>
        </ContextMenuPortal>
      </AppContextMenuRoot>
    </template>
    <template v-if="canOrganize" #actions>
      <AppDropdownMenuRoot>
        <DropdownMenuTrigger
          :aria-label="t.homeFolderActions({ name: folder.name })"
          data-test-id="home-folder-actions"
          :class="
            iconButton({
              size: 'xs',
              class:
                'opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none'
            })
          "
        >
          <icon-lucide-ellipsis class="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="end" :side-offset="4" :class="menuUI.content">
            <MenuScrollArea>
              <DropdownMenuItem
                :class="menuUI.item"
                data-test-id="home-folder-rename"
                @select="emit('renameFolder', folder)"
              >
                <icon-lucide-pencil :class="menuUI.icon" />
                {{ t.homeFolderRename }}
              </DropdownMenuItem>
              <DropdownMenuItem
                :class="menuUI.item"
                data-test-id="home-folder-new"
                @select="emit('newFolder', folder)"
              >
                <icon-lucide-folder-plus :class="menuUI.icon" />
                {{ t.homeNewSubfolder }}
              </DropdownMenuItem>
              <DropdownMenuItem
                :class="menuUI.item"
                data-test-id="home-folder-move"
                @select="emit('moveFolder', folder)"
              >
                <icon-lucide-folder-input :class="menuUI.icon" />
                {{ t.homeMoveTo }}
              </DropdownMenuItem>
              <DropdownMenuItem
                :class="menuUI.destructive"
                data-test-id="home-folder-trash"
                @select="emit('trashFolder', folder)"
              >
                <icon-lucide-trash-2 :class="menuUI.icon" />
                {{ t.homeFolderTrash }}
              </DropdownMenuItem>
            </MenuScrollArea>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </AppDropdownMenuRoot>
    </template>
    <!--
      A list's rows sit closer than cards, and draw their focus inside their own box, so they need
      no room below; cards keep some for their focus ring, which the animated content would clip.
    -->
    <div
      v-if="hasContent"
      :data-view="view"
      class="flex min-w-0 flex-col gap-5 ps-5 pt-3 pb-2 data-[view=list]:gap-3 data-[view=list]:pt-2 data-[view=list]:pb-0"
    >
      <CloudFolder
        v-for="subfolder in folder.folders"
        :key="subfolder.id"
        :folder="subfolder"
        :view="view"
        :searching="searching"
        :can-delete="canDelete"
        :can-move="canMove"
        :can-organize="canOrganize"
        :is-open="isOpen"
        @open="emit('open', $event)"
        @delete="emit('delete', $event)"
        @move="emit('move', $event)"
        @rename="emit('rename', $event)"
        @toggle="(folderId, open) => emit('toggle', folderId, open)"
        @rename-folder="emit('renameFolder', $event)"
        @move-folder="emit('moveFolder', $event)"
        @new-folder="emit('newFolder', $event)"
        @trash-folder="emit('trashFolder', $event)"
      />
      <CloudDocumentList
        v-if="folder.documents.length"
        :entries="folder.documents"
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
  </AppCollapsible>
</template>
