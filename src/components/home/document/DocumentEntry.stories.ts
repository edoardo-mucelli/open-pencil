import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, within } from 'storybook/test'
import { ref, type Directive } from 'vue'

import DocumentEntry from './DocumentEntry.vue'

const meta = {
  title: 'App/Home/Document Entry',
  component: DocumentEntry,
  args: { name: 'Design system', metadata: 'Sep 7, 2026', view: 'grid' },
  render: (args) => ({
    components: { DocumentEntry },
    setup: () => ({ args }),
    template:
      '<div class="max-w-sm bg-panel p-4 text-surface"><DocumentEntry v-bind="args" /></div>'
  })
} satisfies Meta<{
  name: string
  metadata: string
  view: 'grid' | 'list'
  disabled?: boolean
  selectable?: boolean
  selected?: boolean
  previewURL?: string
  menu?: { actions: string; delete: string; rename?: string; move?: string }
}>

export default meta
type Story = StoryObj<typeof meta>
export const Default: Story = {}
export const List: Story = { args: { view: 'list' } }
export const LongName: Story = {
  args: { name: 'A deliberately long document name that must stay inside the document card' }
}
export const Disabled: Story = { args: { disabled: true } }
const menu = { actions: 'Actions for Design system', delete: 'Delete' }
export const WithMenu: Story = { args: { menu } }
export const ListWithMenu: Story = { args: { view: 'list', menu } }
/** A Cloud document's menu offers moving it above Delete. */
export const WithMove: Story = { args: { menu: { ...menu, move: 'Move to…' } } }
/** A Cloud document's menu also offers renaming it, which keeps it in its folder. */
export const WithRename: Story = {
  args: { menu: { ...menu, rename: 'Rename…', move: 'Move to…' } }
}

/**
 * A selected card shows it, and says so to a screen reader in the name of its button, which reads
 * "Selected, Design system", the same in a grid and in a list.
 */
async function expectSelected({ canvasElement }: { canvasElement: HTMLElement }) {
  const canvas = within(canvasElement)
  await expect(canvas.getByRole('button', { name: /^Selected,\s*Design system/ })).toBeVisible()
  await expect(canvasElement.querySelector('[data-slot="document-entry"]')).toHaveAttribute(
    'data-selected',
    'true'
  )
}
export const Selected: Story = { args: { selectable: true, selected: true }, play: expectSelected }
export const SelectedList: Story = {
  args: { selectable: true, selected: true, view: 'list' },
  play: expectSelected
}

/** A card that is not selected reads as its name alone. */
export const SelectableNotSelected: Story = {
  args: { selectable: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: /^Design system/ })).toBeVisible()
    await expect(canvas.queryByText(/^Selected,/)).toBeNull()
  }
}

/** A 16×9 indigo PNG, so a story shows a preview without a server. */
const PREVIEW_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAFElEQVR4nGNITvtIEmIY1TAoNAAA5CT4oTrOkfMAAAAASUVORK5CYII='

/** A parent's directive reaches the entry's element, as Home's preview directives must. */
const markLoaded: Directive<HTMLElement> = {
  mounted(element) {
    element.dataset.previewRequested = 'true'
  }
}
export const WithMenuAndDirective: Story = {
  args: { menu, previewURL: PREVIEW_URL },
  render: (args) => ({
    components: { DocumentEntry },
    directives: { markLoaded },
    setup: () => ({ args, deleted: ref(false) }),
    template:
      '<div class="max-w-sm bg-panel p-4 text-surface" :data-deleted="deleted"><DocumentEntry v-mark-loaded v-bind="args" @delete="deleted = true" /></div>'
  })
}
