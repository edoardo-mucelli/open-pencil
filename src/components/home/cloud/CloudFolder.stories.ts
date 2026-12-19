import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, fn, userEvent, within } from 'storybook/test'

import { buildFolderTree, type FolderNode } from '@/app/home/folders'
import { searchFolderTree, searchOpenFolderIDs } from '@/app/home/folders/search'

import CloudFolder from './CloudFolder.vue'
import { folderDocuments, previewFolders } from './preview-data'
import type { CloudDocumentRow } from './types'

type Args = {
  folder: FolderNode<CloudDocumentRow>
  view: 'grid' | 'list'
  canOrganize: boolean
  open: boolean
  /** Home is searching, and these folders are open for its matches. */
  searching?: string[]
  onRenameFolder: (folder: FolderNode<CloudDocumentRow>) => void
  onNewFolder: (folder: FolderNode<CloudDocumentRow>) => void
  onTrashFolder: (folder: FolderNode<CloudDocumentRow>) => void
}

const tree = buildFolderTree(folderDocuments, previewFolders, {
  nameOf: (document) => document.name,
  folderOf: (document) => document.folderId,
  locale: 'en'
})
const app = tree.folders.find((folder) => folder.name === 'Mobile app')
const product = tree.folders.find((folder) => folder.name === 'Product')
if (!app || !product) throw new Error('The preview documents lost their folders')

const meta = {
  title: 'App/Home/Cloud Folder',
  tags: ['autodocs'],
  args: {
    folder: app,
    view: 'list',
    canOrganize: true,
    open: true,
    onRenameFolder: fn(),
    onNewFolder: fn(),
    onTrashFolder: fn()
  },
  render: (args) => ({
    components: { CloudFolder },
    setup: () => ({ args }),
    template: `
      <div class="max-w-3xl p-6">
        <CloudFolder
          :folder="args.folder"
          :view="args.view"
          :can-delete="true"
          :can-move="true"
          :can-organize="args.canOrganize"
          :searching="Boolean(args.searching)"
          :is-open="(id) => (args.searching ? args.searching.includes(id) : args.open)"
          @rename-folder="args.onRenameFolder"
          @new-folder="args.onNewFolder"
          @trash-folder="args.onTrashFolder"
        />
      </div>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

/** A folder with its subfolders to any depth, then its documents. */
export const Nested: Story = {}

/** Without the right to organize the workspace a folder has no menu. */
export const ReadOnly: Story = {
  args: { canOrganize: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', { name: /Actions for folder/ })
    ).toBeNull()
  }
}

/** The ⋯ button opens the folder's menu: rename it, make a folder in it, or move it to Trash. */
export const Menu: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Actions for folder Mobile app' }))
    const menu = within(document.body)
    await expect(await menu.findByRole('menuitem', { name: 'Rename…' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'New subfolder…' })).toBeVisible()
    await userEvent.click(menu.getByRole('menuitem', { name: 'Move to Trash…' }))
    await expect(args.onTrashFolder).toHaveBeenCalled()
  }
}

/** A folder with no document in it yet says it is empty. */
export const Empty: Story = {
  args: { folder: product.folders.find((folder) => folder.name === 'Sprint 12') ?? product },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Empty')).toBeVisible()
  }
}

/** A folder holding an empty one, which its parent lists below the documents' folders. */
export const WithEmptySubfolder: Story = { args: { folder: product } }

export const Grid: Story = { args: { view: 'grid' } }

const searched = searchFolderTree(tree, 'interv')
const searchedApp = searched.folders.find((folder) => folder.name === 'Mobile app')
if (!searchedApp) throw new Error('The search lost a folder')

/**
 * During a search the folder keeps its subfolders and shows only its matches, here two levels
 * down, with the open state the search gives; a subfolder with none says so and stays closed.
 */
export const Search: Story = {
  args: { folder: searchedApp, searching: [...searchOpenFolderIDs(searched)] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Interviews')).toBeVisible()
    await expect(canvas.queryByText('Step 1 of 4')).toBeNull()
    await expect(canvas.getByText('No matches')).toBeVisible()
  }
}
