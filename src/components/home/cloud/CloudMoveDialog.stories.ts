import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import { ref, type Ref } from 'vue'

import type { CreateFolderOutcome, MoveState } from '@/app/cloud/documents/move'
import type { FolderRow } from '@/app/home/folders'
import type { FolderListing, MoveLocation } from '@/app/home/folders/picker'
import type { SaveDestination } from '@/components/save-to/types'

import CloudMoveDialog from './CloudMoveDialog.vue'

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
  const location = { providerId: 'openpencil-cloud', profileId: server.id, containerId: id }
  return { key: `${server.id}/${id}`, location, label, kind: 'workspace', place: server, role }
}

const destinations = [
  workspace('design', 'Design team', 'editor'),
  workspace('personal', 'Personal', 'admin'),
  workspace('brand', 'Brand archive', 'editor')
]

const designFolders: FolderRow[] = [
  { id: 'f-product', parentId: null, name: 'Product' },
  { id: 'f-archive', parentId: 'f-product', name: 'Archive' },
  { id: 'f-2025', parentId: 'f-archive', name: '2025' },
  { id: 'f-sprint', parentId: 'f-product', name: 'Sprint 12' },
  { id: 'f-app', parentId: null, name: 'Mobile app' },
  { id: 'f-onboarding', parentId: 'f-app', name: 'Onboarding' }
]
const listings: Record<string, FolderListing> = {
  'official/design': { state: 'ready', folders: designFolders },
  'official/personal': {
    state: 'ready',
    folders: [{ id: 'f-sketches', parentId: null, name: 'Sketches' }]
  },
  'official/brand': { state: 'ready', folders: [] }
}
/** The document is in Product / Archive, which opens to show it. */
const current: MoveLocation = { key: 'official/design', folderId: 'f-archive' }

/**
 * What the server does when a folder is made: a name a sibling has is refused, whatever its case,
 * and any other makes the folder, which the dialog then lists.
 */
async function makeFolder(
  shown: Ref<Record<string, FolderListing>>,
  parent: MoveLocation,
  name: string
): Promise<CreateFolderOutcome> {
  const listing = shown.value[parent.key] as FolderListing | undefined
  if (listing?.state !== 'ready') return { ok: false, failure: 'unavailable' }
  const taken = listing.folders.some(
    (folder) =>
      folder.parentId === parent.folderId && folder.name.toLowerCase() === name.toLowerCase()
  )
  if (taken) return { ok: false, failure: 'name-taken' }
  const folder: FolderRow = { id: `new-${name}`, parentId: parent.folderId, name }
  shown.value = {
    ...shown.value,
    [parent.key]: { state: 'ready', folders: [...listing.folders, folder] }
  }
  return { ok: true, place: { key: parent.key, folderId: folder.id } }
}

const meta = {
  title: 'App/Home/Cloud Move Dialog',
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
    components: { CloudMoveDialog },
    setup: () => {
      const shown = ref({ ...args.listings })
      return {
        args,
        shown,
        selection: ref(args.selection),
        createFolder: (parent: MoveLocation, name: string) => makeFolder(shown, parent, name)
      }
    },
    template: `
      <div class="h-160">
        <CloudMoveDialog :open="true" v-model:selection="selection" :heading="args.heading" :description="args.description" :failed-heading="args.failedHeading" :blocked="args.blocked" :destinations="args.destinations" :listings="shown" :current="args.current" :state="args.state" :create-folder="createFolder" @move="args.onMove" @load="args.onLoad" />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

const dialog = () => within(document.body).getByRole('dialog')

/** Clicks the folder `parent`, then New folder, and answers the box for the new name. */
async function openNewFolder(parent: RegExp) {
  const body = within(dialog())
  await userEvent.click(await body.findByRole('treeitem', { name: parent }))
  await userEvent.click(body.getByRole('button', { name: 'New folder' }))
  return body.findByRole('textbox', { name: 'Folder name' })
}

/**
 * The tree opens on where the document is now, which says so and cannot be picked. Nothing is
 * picked yet, so Move here waits.
 */
export const CurrentLocation: Story = {
  play: async () => {
    const body = within(dialog())
    await waitFor(() => expect(body.getByText('Current location')).toBeVisible())
    await expect(body.getByRole('button', { name: 'Move here' })).toBeDisabled()
    await expect(body.getByRole('treeitem', { name: /Archive/ })).toHaveAttribute(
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
    await userEvent.click(await body.findByRole('treeitem', { name: /Mobile app/ }))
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
      expect(body.queryByRole('treeitem', { name: /Mobile app/ })).not.toBeInTheDocument()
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

/** New folder opens a row inside the folder last clicked; Enter makes it on the server and picks it. */
export const NewFolder: Story = {
  play: async () => {
    const body = within(dialog())
    await userEvent.type(await openNewFolder(/Mobile app/), 'Research{Enter}')
    await waitFor(async () =>
      expect(await body.findByRole('treeitem', { name: /Research/ })).toHaveAttribute(
        'aria-selected',
        'true'
      )
    )
    await expect(body.getByRole('button', { name: 'Move here' })).toBeEnabled()
  }
}

/** A blank name is refused where it is typed. */
export const NewFolderBlank: Story = {
  play: async () => {
    const input = await openNewFolder(/Mobile app/)
    await userEvent.type(input, '{Enter}')
    await expect(await within(dialog()).findByText('Enter a name.')).toBeVisible()
    await expect(input).toHaveAccessibleDescription('Enter a name.')
    await expect(input).toBeInvalid()
  }
}

/** A slash in a name is only a character, so it makes a folder like any other. */
export const NewFolderWithSlash: Story = {
  play: async () => {
    await userEvent.type(await openNewFolder(/Mobile app/), 'Q1/Q2{Enter}')
    await expect(await within(dialog()).findByRole('treeitem', { name: /Q1\/Q2/ })).toBeVisible()
  }
}

/** A name a folder beside it has is told in its row, which stays open for another name. */
export const NewFolderNameTaken: Story = {
  play: async () => {
    const body = within(dialog())
    const input = await openNewFolder(/Product/)
    await userEvent.type(input, 'archive{Enter}')
    await expect(
      await body.findByText('A folder with that name is already here. Use another name.')
    ).toBeVisible()
    await expect(input).toHaveAccessibleDescription(
      'A folder with that name is already here. Use another name.'
    )
    await expect(input).toHaveValue('archive')
    await userEvent.type(input, ' 2{Enter}')
    await expect(await body.findByRole('treeitem', { name: /archive 2/ })).toBeVisible()
  }
}

/** Escape leaves the new folder's name, not the dialog. */
export const NewFolderCancelled: Story = {
  play: async () => {
    await userEvent.type(await openNewFolder(/Mobile app/), '{Escape}')
    await expect(
      within(dialog()).queryByRole('textbox', { name: 'Folder name' })
    ).not.toBeInTheDocument()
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
  args: {
    state: { kind: 'moving' },
    selection: { key: 'official/personal', folderId: 'f-sketches' }
  }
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

/** Many files move in one go; the dialog says what moves, and nothing does when one cannot. */
export const ManyMoving: Story = {
  args: {
    heading: 'Move 8 files',
    current: null,
    state: { kind: 'moving' },
    selection: { key: 'official/personal', folderId: 'f-sketches' }
  }
}

/** Nothing moved, because one of the files cannot be: the dialog says so and stays open. */
export const ManyNotMovable: Story = {
  args: {
    heading: 'Move 2 files',
    current: null,
    state: { kind: 'error', failure: 'not-movable' },
    selection: { key: 'official/personal', folderId: 'f-sketches' }
  },
  play: async () => {
    await expect(
      await within(dialog()).findByText(/It can’t be moved while it’s published as a library/)
    ).toBeVisible()
  }
}

const folderMoveArgs = {
  heading: 'Move the folder “Archive”',
  description:
    'The documents in it keep their version history, comments, and shares. Documents in Trash stay behind if it goes to another workspace.',
  failedHeading: 'Couldn’t move the folder',
  current: { key: 'official/design', folderId: 'f-product' },
  blocked: { key: 'official/design', folderId: 'f-archive' }
} satisfies Partial<Args>

/**
 * A folder is moved: it and the folders inside it are shown but cannot be picked, and the folder
 * it is in now is marked as the current location.
 */
export const MoveFolder: Story = {
  args: folderMoveArgs,
  play: async () => {
    const body = within(dialog())
    const archive = await body.findByRole('treeitem', { name: /Archive/ })
    await expect(archive).toHaveTextContent('Not available')
    await expect(body.getByRole('treeitem', { name: /Product/ })).toHaveTextContent(
      'Current location'
    )
    await userEvent.click(archive)
    await expect(body.getByRole('button', { name: 'Move here' })).toBeDisabled()
    await userEvent.click(await body.findByRole('treeitem', { name: /Mobile app/ }))
    await expect(body.getByRole('button', { name: 'Move here' })).toBeEnabled()
  }
}

/** The server refused a folder that has the name of one in the place picked. */
export const MoveFolderNameTaken: Story = {
  args: {
    ...folderMoveArgs,
    state: { kind: 'error', failure: 'name-taken' },
    selection: { key: 'official/design', folderId: 'f-app' }
  },
  play: async () => {
    await expect(
      await within(dialog()).findByText(
        'A folder with the same name is already there. Rename one of them and try again.'
      )
    ).toBeVisible()
  }
}

/** A document in the folder cannot move, so nothing did. */
export const MoveFolderNotMovable: Story = {
  args: {
    ...folderMoveArgs,
    state: { kind: 'error', failure: 'folder-not-movable' },
    selection: { key: 'official/personal', folderId: null }
  }
}
