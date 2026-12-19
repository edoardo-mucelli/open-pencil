import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import type { OrganizeState } from '@/app/cloud/documents/organize'

import CloudNameDialog from './CloudNameDialog.vue'

type Args = {
  heading: string
  action: string
  name: string
  attempted: boolean
  state: OrganizeState
  onSubmit: (name: string) => void
}

const meta = {
  title: 'App/Home/Cloud Name Dialog',
  tags: ['autodocs'],
  args: {
    heading: 'Rename “Course summary”',
    action: 'Rename',
    name: 'Course summary',
    attempted: false,
    state: { kind: 'ready' },
    onSubmit: fn()
  },
  render: (args) => ({
    components: { CloudNameDialog },
    setup: () => ({ args, name: ref(args.name), attempted: ref(args.attempted) }),
    template: `
      <div class="h-80">
        <CloudNameDialog :open="true" v-model:name="name" v-model:attempted="attempted" :heading="args.heading" :action="args.action" :state="args.state" @submit="args.onSubmit" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

const dialog = () => within(within(document.body).getByRole('dialog'))

/** A document's label is renamed on its own: the folders it is in stay. */
export const RenameDocument: Story = {
  play: async ({ args }) => {
    const field = dialog().getByRole('textbox', { name: 'Name' })
    await userEvent.clear(field)
    await userEvent.type(field, 'Final summary')
    await userEvent.click(dialog().getByRole('button', { name: 'Rename' }))
    await expect(args.onSubmit).toHaveBeenCalledWith('Final summary')
  }
}

export const RenameFolder: Story = {
  args: { heading: 'Rename folder “Archivio”', name: 'Archivio' }
}

export const NewFolder: Story = {
  args: { heading: 'New folder in “Prodotto”', action: 'Create', name: '' }
}

/** A blank name is explained once a try was made. */
export const BlankName: Story = {
  args: { heading: 'New folder', action: 'Create', name: '' },
  play: async ({ args }) => {
    await userEvent.click(dialog().getByRole('button', { name: 'Create' }))
    await expect(dialog().getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription(
      'Enter a name.'
    )
    await expect(args.onSubmit).not.toHaveBeenCalled()
  }
}

/** A name that holds the folder separator would be several folders, so it is refused. */
export const NameWithSeparator: Story = {
  args: { name: 'Archive / Old' },
  play: async ({ args }) => {
    await expect(dialog().getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription(
      'A name can’t contain “ / ”.'
    )
    await userEvent.click(dialog().getByRole('button', { name: 'Rename' }))
    await expect(args.onSubmit).not.toHaveBeenCalled()
  }
}

export const Working: Story = { args: { state: { kind: 'working' } } }
export const TooLong: Story = { args: { state: { kind: 'error', failure: 'too-long' } } }
export const NotAllowed: Story = { args: { state: { kind: 'error', failure: 'forbidden' } } }
export const Unavailable: Story = { args: { state: { kind: 'error', failure: 'unavailable' } } }
