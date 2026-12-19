import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import CloudSelectionBar from './CloudSelectionBar.vue'

type Args = {
  count: number
  canMove: boolean
  canTrash: boolean
  onMove: () => void
  onTrash: () => void
  onClear: () => void
}

const meta = {
  title: 'App/Home/Cloud Selection Bar',
  tags: ['autodocs'],
  args: {
    count: 3,
    canMove: true,
    canTrash: true,
    onMove: fn(),
    onTrash: fn(),
    onClear: fn()
  },
  render: (args) => ({
    components: { CloudSelectionBar },
    setup: () => ({ args }),
    template: `
      <CloudSelectionBar :count="args.count" :can-move="args.canMove" :can-trash="args.canTrash" @move="args.onMove" @trash="args.onTrash" @clear="args.onClear" />`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** It says how many files are selected and offers what can be done with them. */
export const Standard: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const bar = within(canvas.getByRole('group', { name: 'Selected files' }))
    await expect(bar.getByText('3 selected')).toBeVisible()
    await expect(canvas.getByRole('status')).toHaveTextContent('3 selected')
    await userEvent.click(bar.getByRole('button', { name: 'Move to…' }))
    await expect(args.onMove).toHaveBeenCalledOnce()
    await userEvent.click(bar.getByRole('button', { name: 'Move to Trash…' }))
    await expect(args.onTrash).toHaveBeenCalledOnce()
    await userEvent.click(bar.getByRole('button', { name: 'Deselect' }))
    await expect(args.onClear).toHaveBeenCalledOnce()
  }
}

export const OneFile: Story = { args: { count: 1 } }

/**
 * With nothing selected there is no bar, but the live region that announces the count is on the
 * page already and empty, so it speaks when the first file is selected.
 */
export const NothingSelected: Story = {
  args: { count: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('group', { name: 'Selected files' })).not.toBeInTheDocument()
    await expect(canvas.getByRole('status')).toBeEmptyDOMElement()
  }
}

/** Only the actions the person may take are offered: a document's menu has the same gate. */
export const TrashOnly: Story = {
  args: { canMove: false },
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement)
    await expect(bar.queryByRole('button', { name: 'Move to…' })).not.toBeInTheDocument()
    await expect(bar.getByRole('button', { name: 'Move to Trash…' })).toBeVisible()
  }
}

export const TheMostSelected: Story = { args: { count: 100 } }
