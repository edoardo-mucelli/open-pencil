import { useEventListener } from '@vueuse/core'
import { computed, watch, type Ref } from 'vue'

import { useOpenOverlays } from '@open-pencil/vue/lifecycle/overlays'

import { pickCard, pruneSelected } from '.'

/** What a click on a document's card leaves in place: a selection bar and cards cannot be left. */
const KEEPS_SELECTION =
  '[data-slot="document-entry"], [data-selection-bar], [role="dialog"], [role="alertdialog"], [role="menu"]'

/**
 * Selecting documents on a workspace's cards, which `selection` holds (the IDs, in the order they
 * were picked). `order` is the documents as drawn, which a Shift click reads its range from, and
 * `listed` the ones the workspace shows now, so one that goes, or is hidden in a folder that is
 * closed, is dropped from the selection.
 * Escape, or a click outside the cards and the bar, clears it, as long as nothing else holds the
 * keys or the click. `limited` hears of a click the most a selection takes turned away.
 */
export function useDocumentSelection(
  selection: Ref<string[]>,
  options: {
    order: () => readonly string[]
    listed: () => readonly string[]
    limited: () => void
  }
) {
  const overlays = useOpenOverlays()
  let anchor: string | null = null
  const selected = computed(() => new Set(selection.value))

  function apply(change: { selected: string[]; limited: boolean }) {
    selection.value = change.selected
    if (change.limited) options.limited()
  }

  /** A Ctrl or Cmd click toggles one card; a Shift click adds the cards from the last one to it. */
  function select(id: string, extend: boolean) {
    // The anchor comes from the click itself: a selection the parent holds through v-model takes
    // the new value only on its next render, so reading it back here would still find the old one.
    const pick = pickCard(selection.value, options.order(), anchor, id, extend)
    anchor = pick.anchor
    apply(pick)
  }

  function clear() {
    anchor = null
    if (selection.value.length) selection.value = []
  }

  watch(options.listed, (listed) => {
    const kept = pruneSelected(selection.value, listed)
    if (kept.length !== selection.value.length) selection.value = kept
  })
  // Cleared from outside, such as after an action, the anchor goes too.
  watch(
    () => selection.value.length,
    (length) => {
      if (length === 0) anchor = null
    }
  )

  useEventListener(document, 'keydown', (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !selection.value.length || event.defaultPrevented) return
    if (overlays?.holdsKeys()) return
    clear()
  })
  useEventListener(document, 'click', (event: MouseEvent) => {
    if (!selection.value.length) return
    const target = event.target
    if (target instanceof Element && target.closest(KEEPS_SELECTION)) return
    // A click on something else that lives in the page, such as a button, is its own business.
    if (target instanceof Element && target.closest('button, a, input, [role="tab"]')) return
    clear()
  })

  return { selected, select, clear }
}
