import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, within } from 'storybook/test'

import type { OrganizeState } from '@/app/cloud/documents/organize'

import CloudTrashFolderDialog from './CloudTrashFolderDialog.vue'

type Args = {
  name: string
  count: number
  state: OrganizeState
  onConfirm: () => void
}

const meta = {
  title: 'App/Home/Cloud Trash Folder Dialog',
  tags: ['autodocs'],
  args: { name: 'Archivio', count: 4, state: { kind: 'ready' }, onConfirm: fn() },
  render: (args) => ({
    components: { CloudTrashFolderDialog },
    setup: () => ({ args }),
    template: `
      <div class="h-64">
        <CloudTrashFolderDialog :open="true" :name="args.name" :count="args.count" :state="args.state" @confirm="args.onConfirm" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** It says how many documents go to Trash, and that they can be restored from there. */
export const Standard: Story = {
  play: async () => {
    const dialog = within(within(document.body).getByRole('dialog'))
    await expect(dialog.getByText(/4 documents in this folder move to Trash/)).toBeVisible()
  }
}

export const OneDocument: Story = { args: { count: 1 } }
export const Working: Story = { args: { state: { kind: 'working' } } }

/** A folder holding a document the person cannot delete moves none. */
export const NotTrashable: Story = {
  args: { state: { kind: 'error', failure: 'not-trashable' } }
}
export const Unavailable: Story = {
  args: { state: { kind: 'error', failure: 'unavailable' } }
}
