import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { fn } from 'storybook/test'
import { ref } from 'vue'

import type { MoveState } from '@/app/cloud/documents/move'
import type { SaveDestination } from '@/components/save-to/types'

import MoveDocumentDialog from './MoveDocumentDialog.vue'

type Args = {
  name: string
  destinations: SaveDestination[]
  state: MoveState
  destination: string
  onMove: () => void
}

const server = { id: 'official', label: 'cloud.openpencil.dev' }

function workspace(id: string, label: string, role: 'editor' | 'admin'): SaveDestination {
  return {
    key: `${server.id}/${id}`,
    location: { providerId: 'openpencil-cloud', profileId: server.id, containerId: id },
    label,
    kind: 'workspace',
    place: server,
    role
  }
}

const destinations = [
  workspace('design', 'Design team', 'editor'),
  workspace('personal', 'Personal', 'admin'),
  workspace('brand', 'Brand archive', 'editor')
]

const meta = {
  title: 'App/Cloud/Move Document Dialog',
  tags: ['autodocs'],
  args: {
    name: 'Onboarding flow',
    destinations,
    state: { kind: 'ready' },
    destination: 'official/design',
    onMove: fn()
  },
  render: (args) => ({
    components: { MoveDocumentDialog },
    setup: () => ({ args, destination: ref(args.destination) }),
    template: `
      <div class="h-120">
        <MoveDocumentDialog :open="true" v-model:destination="destination" :name="args.name" :destinations="args.destinations" :state="args.state" @move="args.onMove" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const ChooseWorkspace: Story = {}
export const Moving: Story = { args: { state: { kind: 'moving' } } }
export const NotMovable: Story = {
  args: { state: { kind: 'error', failure: 'not-movable' } }
}
export const Forbidden: Story = { args: { state: { kind: 'error', failure: 'forbidden' } } }
export const StorageFull: Story = { args: { state: { kind: 'error', failure: 'quota' } } }
export const Unavailable: Story = {
  args: { state: { kind: 'error', failure: 'unavailable' } }
}
export const NoOtherWorkspace: Story = { args: { destinations: [], destination: '' } }
