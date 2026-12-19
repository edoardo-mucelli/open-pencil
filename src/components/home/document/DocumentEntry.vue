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
import { computed, normalizeClass, type HTMLAttributes } from 'vue'

import type { DocumentKind } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import { DOCUMENT_KIND_ICONS } from '@/components/document/kinds'
import AppContextMenuRoot from '@/components/ui/menu/AppContextMenuRoot.vue'
import AppContextMenuTrigger from '@/components/ui/menu/AppContextMenuTrigger.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import iconButtonTheme from '@/theme/button/icon-button'
import documentEntryTheme from '@/theme/home/document-entry'

const documentEntry = tv(documentEntryTheme)
const iconButton = tv(iconButtonTheme)

const {
  name,
  kind,
  metadata,
  previewURL,
  view = 'grid',
  disabled = false,
  selectable = false,
  selecting = false,
  selected = false,
  menu,
  class: className
} = defineProps<{
  name: string
  /** A design or a board, marked before the name as Figma marks its files; unknown leaves no mark. */
  kind?: DocumentKind
  metadata: string
  previewURL?: string | null
  view?: 'grid' | 'list'
  disabled?: boolean
  /**
   * The entry has a checkbox that selects it, and a Ctrl, Cmd, or Shift click on the entry selects
   * it instead of opening it; a plain click still opens.
   */
  selectable?: boolean
  /** Some entry in the view is selected, so every checkbox shows rather than only on hover. */
  selecting?: boolean
  /** The entry is one of the selected ones, which its checkbox and its card show. */
  selected?: boolean
  /**
   * Labels of the entry's menu, opened from its ⋯ button or by right-clicking; none without them.
   * `destructive: false` marks an item that only takes the entry off a list, such as Recents.
   * `rename` and `move` add items above Delete that ask for a new name and where to move the
   * entry to.
   */
  menu?: {
    actions: string
    delete: string
    rename?: string
    move?: string
    destructive?: boolean
  }
  class?: HTMLAttributes['class']
}>()
const emit = defineEmits<{
  open: []
  delete: []
  move: []
  rename: []
  /**
   * The entry was clicked, or its checkbox, to select it; `extend` for a Shift click, which takes
   * the range.
   */
  select: [extend: boolean]
}>()
const styles = computed(() => documentEntry({ view, kind }))
const files = useMessages('files')

/** Whether a click is a click to select: with Ctrl, Cmd, or Shift held on a selectable entry. */
const selects = (event: MouseEvent) =>
  selectable && (event.ctrlKey || event.metaKey || event.shiftKey)

function press(event: MouseEvent) {
  if (selects(event)) emit('select', event.shiftKey)
  else emit('open')
}

/** The checkbox toggles the entry as a Ctrl click does, and a Shift click on it takes the range. */
function toggle(event: MouseEvent) {
  emit('select', event.shiftKey)
}

/** Shift and a press would select the text between two entries. */
function keepTextUnselected(event: MouseEvent) {
  if (selects(event)) event.preventDefault()
}
const kindLabel = computed(() =>
  kind
    ? {
        design: files.value.createDesign,
        board: files.value.createBoard,
        slides: files.value.createSlides
      }[kind]
    : null
)
const menuUI = computed(() => {
  const ui = useMenuUI({
    content: 'min-w-40',
    item: menu?.destructive === false ? 'justify-start gap-2' : 'justify-start gap-2 text-error'
  })
  // Renaming and moving are not destructive, whatever Delete is.
  return { ...ui, plainItem: useMenuUI({ item: 'justify-start gap-2' }).item }
})
</script>

<template>
  <!--
    The entry's own element is its root, so a parent's directives and attributes reach it, as the
    preview directives of Home do; under the context menu they would land on a fragment.
  -->
  <div
    data-slot="document-entry"
    :data-kind="kind"
    :data-selected="selected || undefined"
    :data-selecting="selecting || undefined"
    :class="styles.root({ class: normalizeClass(className) })"
  >
    <AppContextMenuRoot :disabled="!menu">
      <AppContextMenuTrigger as="div" data-slot="surface" :class="styles.surface()">
        <!-- Beside the card's button rather than in it, since a button cannot hold another. -->
        <AppCheckbox
          v-if="selectable"
          data-slot="select"
          :model-value="selected"
          :disabled="disabled"
          :ariaLabel="files.selectDocument({ name })"
          :class="styles.select()"
          @mousedown="keepTextUnselected"
          @click="toggle"
        />
        <button
          type="button"
          :disabled="disabled"
          data-slot="trigger"
          :class="styles.trigger()"
          @mousedown="keepTextUnselected"
          @click="press"
        >
          <span v-if="view === 'grid'" data-slot="preview" :class="styles.preview()">
            <img v-if="previewURL" :src="previewURL" alt="" :class="styles.image()" />
            <icon-lucide-file-image v-else :class="styles.fallback()" />
          </span>
          <component
            :is="DOCUMENT_KIND_ICONS[kind]"
            v-else-if="kind"
            :class="styles.icon()"
            aria-hidden="true"
          />
          <icon-lucide-file-image v-else :class="styles.icon()" />
          <span data-slot="body" :class="styles.body()">
            <span data-slot="title" :class="styles.title()">
              <component
                :is="DOCUMENT_KIND_ICONS[kind]"
                v-if="kind && view === 'grid'"
                :class="styles.kind()"
                aria-hidden="true"
              />
              <span v-if="kindLabel" class="sr-only">{{ kindLabel }},</span>
              <span data-slot="name" :class="styles.name()">{{ name }}</span>
              <span v-if="$slots.status" data-slot="status" :class="styles.status()">
                <slot name="status" />
              </span>
            </span>
            <span data-slot="metadata" :class="styles.metadata()">{{ metadata }}</span>
          </span>
          <span v-if="view === 'list'" :class="styles.trailingMetadata()">{{ metadata }}</span>
        </button>
        <div v-if="$slots.actions" data-slot="actions" :class="styles.actions()">
          <slot name="actions" />
        </div>
        <AppDropdownMenuRoot v-if="menu">
          <DropdownMenuTrigger
            :aria-label="menu.actions"
            data-test-id="home-document-actions"
            :class="iconButton({ size: 'xs', class: styles.menuTrigger() })"
          >
            <icon-lucide-ellipsis class="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" :class="menuUI.content">
              <MenuScrollArea>
                <DropdownMenuItem
                  v-if="menu.rename"
                  :class="menuUI.plainItem"
                  data-test-id="home-document-rename"
                  @select="emit('rename')"
                >
                  <icon-lucide-pencil :class="menuUI.icon" />
                  {{ menu.rename }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="menu.move"
                  :class="menuUI.plainItem"
                  data-test-id="home-document-move"
                  @select="emit('move')"
                >
                  <icon-lucide-folder-input :class="menuUI.icon" />
                  {{ menu.move }}
                </DropdownMenuItem>
                <DropdownMenuItem
                  :class="menuUI.item"
                  data-test-id="home-document-delete"
                  @select="emit('delete')"
                >
                  <icon-lucide-trash-2 v-if="menu.destructive !== false" :class="menuUI.icon" />
                  <icon-lucide-x v-else :class="menuUI.icon" />
                  {{ menu.delete }}
                </DropdownMenuItem>
              </MenuScrollArea>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </AppDropdownMenuRoot>
      </AppContextMenuTrigger>
      <ContextMenuPortal v-if="menu">
        <ContextMenuContent :class="menuUI.content">
          <MenuScrollArea>
            <ContextMenuItem v-if="menu.rename" :class="menuUI.plainItem" @select="emit('rename')">
              <icon-lucide-pencil :class="menuUI.icon" />
              {{ menu.rename }}
            </ContextMenuItem>
            <ContextMenuItem v-if="menu.move" :class="menuUI.plainItem" @select="emit('move')">
              <icon-lucide-folder-input :class="menuUI.icon" />
              {{ menu.move }}
            </ContextMenuItem>
            <ContextMenuItem :class="menuUI.item" @select="emit('delete')">
              <icon-lucide-trash-2 v-if="menu.destructive !== false" :class="menuUI.icon" />
              <icon-lucide-x v-else :class="menuUI.icon" />
              {{ menu.delete }}
            </ContextMenuItem>
          </MenuScrollArea>
        </ContextMenuContent>
      </ContextMenuPortal>
    </AppContextMenuRoot>
  </div>
</template>
