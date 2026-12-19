<script setup lang="ts">
import { templateRef } from '@vueuse/core'
import { MenubarContent, MenubarMenu, MenubarPortal, MenubarTrigger } from 'reka-ui'
import { computed, useTemplateRef, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import { vTestId } from '@open-pencil/vue/testing'

import { useCloudFolderTrail } from '@/app/cloud/integration'
import { useEditorStore } from '@/app/editor/active-store'
import { openSettingsDialog } from '@/app/settings/dialog'
import { useAppMenu } from '@/app/shell/menu/app-menu'
import { folderTrailLabel, useDocumentNameRename } from '@/app/shell/menu/document-name'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { animationsEnabled } from '@/app/shell/motion'
import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import { CloudDocumentStatusHost, CloudReportButton } from '@/components/cloud/integration'
import AppMenuItems from '@/components/shell/AppMenuItems.vue'
import { useChosenMenuAction } from '@/components/shell/useChosenMenuAction'
import IconButton from '@/components/ui/button/IconButton.vue'
import { useScrollOverflow } from '@/components/ui/list/useScrollOverflow'
import AppMenubarRoot from '@/components/ui/menu/AppMenubarRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import { IS_TAURI } from '@/constants'

const store = useEditorStore()

const { rename, editingName, startRename, commitRename } = useDocumentNameRename(store)
const folderTrail = useCloudFolderTrail(() => store.getStorageBinding())
const folders = computed(() => folderTrailLabel(folderTrail.value))
const nameInput = templateRef<HTMLInputElement>('nameInput')

watch(nameInput, (input) => {
  if (input) void rename.focusInput(input)
})

const t = useMessages('menu')
const settings = useMessages('settings')

const { topMenus } = useAppMenu()
const mainMenuCls = useMenuUI({ content: 'min-w-52' })

// A narrow panel clips the menubar; fade the clipped side and offer a chevron so it reads as scrollable.
const menubar = useTemplateRef<HTMLElement>('menubar')
const { overflowStart, overflowEnd, scrollTowardHidden } = useScrollOverflow(menubar, {
  smooth: animationsEnabled
})

const { choose: chooseMenuAction, run: runChosenAction } = useChosenMenuAction()
</script>

<template>
  <div class="shrink-0 border-b border-border">
    <div class="flex items-center gap-2 px-2 py-1.5">
      <BrandMark
        data-test-id="app-logo"
        variant="app-icon"
        :appearance="resolvedAppTheme"
        class="size-6"
      />
      <!-- The folders the document is in are shown beside its name; only the name is renamed. When
        the row is short the folders give up their room first, so the name stays readable. -->
      <div class="flex min-w-0 flex-1 items-center">
        <span
          v-if="folders"
          data-test-id="app-document-folders"
          class="min-w-0 truncate ps-1 text-xs text-muted"
          >{{ folders }}</span
        >
        <input
          v-if="editingName"
          ref="nameInput"
          data-test-id="app-document-name-input"
          class="max-w-full min-w-0 shrink-0 grow rounded border border-accent bg-input px-1 py-0.5 text-xs text-surface outline-none"
          :value="store.state.documentName"
          @blur="commitRename($event)"
          @keydown="rename.onKeydown"
        />
        <span
          v-else
          data-test-id="app-document-name"
          class="max-w-full min-w-0 shrink-0 grow cursor-default truncate rounded px-1 py-0.5 text-xs text-surface hover:bg-hover"
          @dblclick="startRename"
          >{{ store.state.documentName }}</span
        >
      </div>
      <CloudDocumentStatusHost />
      <CloudReportButton />
      <IconButton
        :label="settings.title"
        data-test-id="app-settings-trigger"
        @click="openSettingsDialog()"
      >
        <icon-lucide-settings class="size-3.5" />
      </IconButton>
      <IconButton
        :label="`${t.toggleUI} (${appMenuShortcutLabel('toggle-ui')})`"
        data-test-id="app-toggle-ui"
        @click="store.state.showUI = !store.state.showUI"
      >
        <icon-lucide-sidebar class="size-3.5" />
      </IconButton>
    </div>
    <div v-if="!IS_TAURI" class="flex items-center px-1 pb-1">
      <div
        ref="menubar"
        class="scrollbar-none min-w-0 flex-1 overflow-x-auto ltr:data-overflow-end:mask-r-from-[calc(100%-2rem)] ltr:data-overflow-start:mask-l-from-[calc(100%-2rem)] rtl:data-overflow-end:mask-l-from-[calc(100%-2rem)] rtl:data-overflow-start:mask-r-from-[calc(100%-2rem)]"
        :data-overflow-start="overflowStart || undefined"
        :data-overflow-end="overflowEnd || undefined"
      >
        <AppMenubarRoot class="flex w-max items-center gap-0.5">
          <MenubarMenu v-for="menu in topMenus" :key="menu.label">
            <MenubarTrigger
              v-test-id="`menubar-${menu.label.toLowerCase()}`"
              class="flex cursor-pointer items-center rounded px-2 py-1 text-2xs text-surface/80 transition-colors select-none hover:bg-hover hover:text-surface data-[state=open]:bg-hover data-[state=open]:text-surface"
            >
              {{ menu.label }}
            </MenubarTrigger>

            <MenubarPortal>
              <MenubarContent
                :side-offset="4"
                align="start"
                :class="mainMenuCls.content"
                @close-auto-focus="runChosenAction"
              >
                <MenuScrollArea>
                  <AppMenuItems :items="menu.items" @choose="chooseMenuAction" />
                </MenuScrollArea>
              </MenubarContent>
            </MenubarPortal>
          </MenubarMenu>
        </AppMenubarRoot>
      </div>
      <!-- Sits beside the hidden menus; it keeps its width when it switches sides, so the bar's overflow never flips back.
           Pointer affordance only: arrow keys already move through the menus and scroll them into view. -->
      <button
        v-if="overflowStart || overflowEnd"
        type="button"
        tabindex="-1"
        aria-hidden="true"
        data-test-id="app-menubar-scroll"
        class="flex h-6 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-hover hover:text-surface data-start:order-first"
        :data-start="!overflowEnd || undefined"
        @click="scrollTowardHidden"
      >
        <icon-lucide-chevron-right data-direction="reading" v-if="overflowEnd" class="size-3.5" />
        <icon-lucide-chevron-left data-direction="reading" v-else class="size-3.5" />
      </button>
    </div>
  </div>
</template>
