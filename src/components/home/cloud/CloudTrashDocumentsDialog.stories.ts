import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, within } from 'storybook/test'

import type { TrashManyState } from '@/app/cloud/documents/trash'

import CloudTrashDocumentsDialog from './CloudTrashDocumentsDialog.vue'

type Args = {
  count: number
  state: TrashManyState
  onConfirm: () => void
}

const meta = {
  title: 'App/Home/Cloud Trash Documents Dialog',
  tags: ['autodocs'],
  args: { count: 5, state: { kind: 'ready' }, onConfirm: fn() },
  render: (args) => ({
    components: { CloudTrashDocumentsDialog },
    setup: () => ({ args }),
    template: `
      <div class="h-72">
        <CloudTrashDocumentsDialog :open="true" :count="args.count" :state="args.state" @confirm="args.onConfirm" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** It asks about the whole selection, with how many files go. */
export const Standard: Story = {
  play: async () => {
    await expect(within(document.body).getByRole('dialog')).toHaveTextContent(
      'Move 5 files to Trash?'
    )
  }
}

export const OneFile: Story = { args: { count: 1 } }

/** They go one after another, and the dialog says which one it is on. */
export const Working: Story = {
  args: { state: { kind: 'working', progress: { current: 3, total: 5 } } },
  play: async () => {
    const dialog = within(within(document.body).getByRole('dialog'))
    await expect(await dialog.findByText('Moving 3 of 5 to Trash…')).toBeVisible()
  }
}

/** The files that did not go stay listed, and Move to Trash tries those again. */
export const PartialFailure: Story = {
  args: {
    count: 2,
    state: {
      kind: 'partial',
      failed: [
        { id: '1', name: 'Product / Roadmap', failure: 'failed' },
        { id: '2', name: 'Onboarding flow', failure: 'failed' }
      ]
    }
  },
  play: async () => {
    const dialog = within(within(document.body).getByRole('dialog'))
    await expect(await dialog.findByText('2 files couldn’t be moved to Trash')).toBeVisible()
    await expect(dialog.getAllByRole('listitem')).toHaveLength(2)
    // A long list scrolls, so the keyboard reaches it, and it is named.
    const failures = dialog.getByRole('list', { name: 'Files that failed' })
    failures.focus()
    await expect(failures).toHaveFocus()
  }
}
