import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { ref } from 'vue'

import type { MoveState } from '@/app/cloud/documents/move'
import type { FolderListing, MoveLocation } from '@/app/home/folders/picker'
import type { SaveDestination } from '@/components/save-to/types'

import MoveDocumentDialog from './MoveDocumentDialog.vue'

type Args = {
  heading: string
  description?: string
  failedHeading?: string
  blocked?: MoveLocation | null
  destinations: SaveDestination[]
  listings: Record<string, FolderListing>
  current: MoveLocation | null
  state: MoveState
  selection: MoveLocation | null
  onMove: () => void
  onLoad: (key: string) => void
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

const designNames = [
  'Prodotto / Archivio / Course summary',
  'Prodotto / Archivio / 2025 / Q4 review',
  'Prodotto / Roadmap',
  'Doop / Flashcards desktop / 1 di 4',
  'Onboarding flow',
  'Loose document'
]
const listings: Record<string, FolderListing> = {
  'official/design': { state: 'ready', names: designNames, empty: [['Prodotto', 'Sprint 12']] },
  'official/personal': { state: 'ready', names: ['Sketches / Logo', 'Notes'], empty: [] },
  'official/brand': { state: 'ready', names: [], empty: [] }
}
/** The document is in Prodotto / Archivio, which opens to show it. */
const current: MoveLocation = { key: 'official/design', path: ['Prodotto', 'Archivio'] }

const meta = {
  title: 'App/Cloud/Move Document Dialog',
  tags: ['autodocs'],
  args: {
    heading: 'Move “Course summary”',
    blocked: null,
    destinations,
    listings,
    current,
    state: { kind: 'ready' },
    selection: null,
    onMove: fn(),
    onLoad: fn()
  },
  render: (args) => ({
    components: { MoveDocumentDialog },
    setup: () => ({ args, selection: ref(args.selection) }),
    template: `
      <div class="h-160">
        <MoveDocumentDialog :open="true" v-model:selection="selection" :heading="args.heading" :description="args.description" :failed-heading="args.failedHeading" :blocked="args.blocked" :destinations="args.destinations" :listings="args.listings" :current="args.current" :state="args.state" @move="args.onMove" @load="args.onLoad" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

const dialog = () => within(document.body).getByRole('dialog')

/**
 * The tree opens on where the document is now, which says so and cannot be picked. Nothing is
 * picked yet, so Move here waits.
 */
export const CurrentLocation: Story = {
  play: async () => {
    const body = within(dialog())
    await waitFor(() => expect(body.getByText('Current location')).toBeVisible())
    await expect(body.getByRole('button', { name: 'Move here' })).toBeDisabled()
    await expect(body.getByRole('treeitem', { name: /Archivio/ })).toHaveAttribute(
      'aria-selected',
      'false'
    )
  }
}

/** With nothing to open on, every workspace starts closed. */
export const Collapsed: Story = {
  args: { current: null },
  play: async () => {
    const body = within(dialog())
    await expect(body.getAllByRole('treeitem')).toHaveLength(3)
    await expect(body.getByRole('treeitem', { name: /Design team/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    )
  }
}

/** Picking a folder says where it goes; Move here is then ready. */
export const PickFolder: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.click(await body.findByRole('treeitem', { name: /Doop/ }))
    await expect(body.getByRole('button', { name: 'Move here' })).toBeEnabled()
  }
}

/** A search shows what matches with the workspaces and folders above it. */
export const SearchResults: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.type(
      body.getByRole('searchbox', { name: 'Search workspaces or folders…' }),
      '2025'
    )
    await waitFor(() =>
      expect(body.queryByRole('treeitem', { name: /Doop/ })).not.toBeInTheDocument()
    )
    await expect(body.getByRole('treeitem', { name: /Design team/ })).toBeVisible()
    await expect(body.getByRole('treeitem', { name: /2025/ })).toBeVisible()
  }
}

export const NoSearchResults: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.type(body.getByRole('searchbox'), 'zzz')
    await expect(await body.findByText('No workspaces or folders match.')).toBeVisible()
  }
}

/** New folder opens a row inside the folder last clicked; Enter makes it and picks it. */
export const NewFolder: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.click(await body.findByRole('treeitem', { name: /Doop/ }))
    await userEvent.click(body.getByRole('button', { name: 'New folder' }))
    const input = await body.findByRole('textbox', { name: 'Folder name' })
    await userEvent.type(input, 'Research{Enter}')
    await expect(await body.findByRole('treeitem', { name: /Research/ })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await expect(body.getByRole('button', { name: 'Move here' })).toBeEnabled()
  }
}

/** A name with the folder separator, or none, is refused where it is typed. */
export const NewFolderRefused: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.click(await body.findByRole('treeitem', { name: /Doop/ }))
    await userEvent.click(body.getByRole('button', { name: 'New folder' }))
    const input = await body.findByRole('textbox', { name: 'Folder name' })
    await userEvent.type(input, '{Enter}')
    await expect(await body.findByRole('alert')).toHaveTextContent('Enter a name.')
    await userEvent.type(input, 'A / B')
    await expect(body.getByRole('alert')).toHaveTextContent('A name can’t contain “ / ”.')
  }
}

/** Escape leaves the new folder's name, not the dialog. */
export const NewFolderCancelled: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.click(await body.findByRole('treeitem', { name: /Doop/ }))
    await userEvent.click(body.getByRole('button', { name: 'New folder' }))
    await userEvent.type(await body.findByRole('textbox', { name: 'Folder name' }), '{Escape}')
    await expect(body.queryByRole('textbox', { name: 'Folder name' })).not.toBeInTheDocument()
    await expect(dialog()).toBeVisible()
  }
}

/** A workspace not read yet shows a loading row when it is opened. */
export const LoadingWorkspace: Story = {
  args: { listings: { 'official/design': { state: 'loading' } } },
  play: async () => {
    await expect(await within(dialog()).findByText('Loading folders…')).toBeVisible()
  }
}

export const WorkspaceFailedToLoad: Story = {
  args: { listings: { 'official/design': { state: 'failed' } } },
  play: async ({ args }) => {
    const body = within(dialog())
    await userEvent.click(await body.findByRole('button', { name: 'Try again' }))
    await expect(args.onLoad).toHaveBeenCalledWith('official/design')
  }
}

export const Moving: Story = {
  args: { state: { kind: 'moving' }, selection: { key: 'official/personal', path: ['Sketches'] } }
}
export const NotMovable: Story = {
  args: { state: { kind: 'error', failure: 'not-movable' } }
}
export const Forbidden: Story = { args: { state: { kind: 'error', failure: 'forbidden' } } }
export const StorageFull: Story = { args: { state: { kind: 'error', failure: 'quota' } } }
export const Unavailable: Story = {
  args: { state: { kind: 'error', failure: 'unavailable' } }
}
export const NoOtherWorkspace: Story = {
  args: { destinations: [], listings: {}, current: null }
}

/** Many files move one after another, and the dialog says which one it is on. */
export const ManyMoving: Story = {
  args: {
    heading: 'Move 8 files',
    current: null,
    state: { kind: 'moving', progress: { current: 3, total: 8 } },
    selection: { key: 'official/personal', path: ['Sketches'] }
  },
  play: async () => {
    await expect(await within(dialog()).findByText('Moving 3 of 8…')).toBeVisible()
  }
}

/** The files that did not move are listed with why; the others went where they were sent. */
export const ManyPartialFailure: Story = {
  args: {
    heading: 'Move 2 files',
    current: null,
    state: {
      kind: 'partial',
      failed: [
        { id: '1', name: 'Prodotto / Roadmap', failure: 'forbidden' },
        { id: '2', name: 'Onboarding flow', failure: 'not-movable' }
      ]
    },
    selection: { key: 'official/personal', path: ['Sketches'] }
  },
  play: async () => {
    const body = within(dialog())
    await expect(await body.findByText('2 files couldn’t be moved')).toBeVisible()
    await expect(body.getByText('Prodotto / Roadmap')).toBeVisible()
    await expect(body.getByText('Onboarding flow')).toBeVisible()
    await expect(body.getAllByRole('listitem')).toHaveLength(2)
  }
}

/**
 * A folder is moved: it and the folders inside it are shown but cannot be picked, and the folder
 * it is in now is marked as the current location.
 */
export const MoveFolder: Story = {
  args: {
    heading: 'Move the folder “Archivio”',
    description:
      'The documents in it keep their version history, comments, and shares. Documents in Trash stay behind if it goes to another workspace.',
    failedHeading: 'Couldn’t move the folder',
    current: { key: 'official/design', path: ['Prodotto'] },
    blocked: { key: 'official/design', path: ['Prodotto', 'Archivio'] }
  },
  play: async () => {
    const body = within(dialog())
    const archive = await body.findByRole('treeitem', { name: /Archivio/ })
    await expect(archive).toHaveTextContent('Not available')
    await expect(body.getByRole('treeitem', { name: /Prodotto/ })).toHaveTextContent(
      'Current location'
    )
    await userEvent.click(archive)
    await expect(body.getByRole('button', { name: 'Move here' })).toBeDisabled()
    await userEvent.click(await body.findByRole('treeitem', { name: /Doop/ }))
    await expect(body.getByRole('button', { name: 'Move here' })).toBeEnabled()
  }
}
