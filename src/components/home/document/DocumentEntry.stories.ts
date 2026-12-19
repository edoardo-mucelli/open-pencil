import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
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
  selecting?: boolean
  selected?: boolean
  previewURL?: string
  menu?: { actions: string; delete: string; rename?: string; move?: string }
  onSelect?: (extend: boolean) => void
  onOpen?: () => void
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
 * A selected card shows it, in its checked checkbox, which tells a screen reader, and in its
 * border; its button keeps reading as the name alone. The same in a grid and in a list.
 */
async function expectSelected({ canvasElement }: { canvasElement: HTMLElement }) {
  const canvas = within(canvasElement)
  const checkbox = canvas.getByRole('checkbox', { name: 'Select Design system' })
  await expect(checkbox).toBeChecked()
  await expect(checkbox).toBeVisible()
  await expect(canvas.getByRole('button', { name: /^Design system/ })).toBeVisible()
  await expect(canvas.queryByText(/^Selected,/)).toBeNull()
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

/**
 * Where other cards are selected, a card that is not shows its empty checkbox too, in a grid and in
 * a list, so the next card can be picked without hovering it.
 */
async function expectCheckboxShown({ canvasElement }: { canvasElement: HTMLElement }) {
  const checkbox = within(canvasElement).getByRole('checkbox', { name: 'Select Design system' })
  await expect(checkbox).not.toBeChecked()
  await expect(checkbox).toBeVisible()
}
export const OthersSelected: Story = {
  args: { selectable: true, selecting: true },
  play: expectCheckboxShown
}
export const OthersSelectedList: Story = {
  args: { selectable: true, selecting: true, view: 'list' },
  play: expectCheckboxShown
}

/**
 * A card that is not selected reads as its name alone, and keeps its checkbox out of sight until
 * the keyboard reaches it: the checkbox is the first stop in the card.
 */
export const SelectableNotSelected: Story = {
  args: { selectable: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: /^Design system/ })).toBeVisible()
    await expect(canvas.queryByText(/^Selected,/)).toBeNull()
    const checkbox = canvas.getByRole('checkbox', { name: 'Select Design system' })
    await expect(checkbox).not.toBeChecked()
    await expect(checkbox).not.toBeVisible()
    await userEvent.tab()
    await expect(checkbox).toHaveFocus()
    await waitFor(() => expect(checkbox).toBeVisible())
  }
}

/**
 * The checkbox selects the card without opening it: a click, or Space, toggles it, and a Shift
 * click asks for the range from the last card picked.
 */
export const CheckboxSelects: Story = {
  args: { selectable: true, onSelect: fn(), onOpen: fn() },
  play: async ({ canvasElement, args }) => {
    const checkbox = within(canvasElement).getByRole('checkbox', { name: 'Select Design system' })
    const user = userEvent.setup()
    await user.click(checkbox)
    await expect(args.onSelect).toHaveBeenLastCalledWith(false)
    await user.keyboard('{Shift>}')
    await user.click(checkbox)
    await user.keyboard('{/Shift}')
    await expect(args.onSelect).toHaveBeenLastCalledWith(true)
    checkbox.focus()
    await user.keyboard(' ')
    await expect(args.onSelect).toHaveBeenLastCalledWith(false)
    await expect(args.onSelect).toHaveBeenCalledTimes(3)
    await expect(args.onOpen).not.toHaveBeenCalled()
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
