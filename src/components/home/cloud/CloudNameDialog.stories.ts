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

/** A document is renamed on its own: it stays in its folder. */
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

/** A slash in a name is only a character, so such a name is sent as it is. */
export const NameWithSlash: Story = {
  args: { name: 'Q1 / Q2 plan' },
  play: async ({ args }) => {
    await expect(dialog().getByRole('textbox', { name: 'Name' })).not.toHaveAccessibleDescription()
    await userEvent.click(dialog().getByRole('button', { name: 'Rename' }))
    await expect(args.onSubmit).toHaveBeenCalledWith('Q1 / Q2 plan')
  }
}

export const Working: Story = { args: { state: { kind: 'working' } } }
export const TooLong: Story = { args: { state: { kind: 'error', failure: 'too-long' } } }

/** A folder beside it has that name already, whatever its case; the name stays to be changed. */
export const NameTaken: Story = {
  args: {
    heading: 'New folder in “Prodotto”',
    action: 'Create',
    name: 'archivio',
    state: { kind: 'error', failure: 'name-taken' }
  },
  play: async () => {
    await expect(
      await dialog().findByText('A folder with that name is already here. Use another name.')
    ).toBeVisible()
    await expect(dialog().getByRole('textbox', { name: 'Name' })).toHaveValue('archivio')
  }
}
export const NotAllowed: Story = { args: { state: { kind: 'error', failure: 'forbidden' } } }
export const Unavailable: Story = { args: { state: { kind: 'error', failure: 'unavailable' } } }
