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
    const bar = within(within(canvasElement).getByRole('toolbar', { name: 'Selected files' }))
    await expect(bar.getByText('3 selected')).toBeVisible()
    await userEvent.click(bar.getByRole('button', { name: 'Move to…' }))
    await expect(args.onMove).toHaveBeenCalledOnce()
    await userEvent.click(bar.getByRole('button', { name: 'Move to Trash…' }))
    await expect(args.onTrash).toHaveBeenCalledOnce()
    await userEvent.click(bar.getByRole('button', { name: 'Deselect' }))
    await expect(args.onClear).toHaveBeenCalledOnce()
  }
}

export const OneFile: Story = { args: { count: 1 } }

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
