import { svgDataURL } from '@open-pencil/scene-graph/images'

import type { FolderRow } from '@/app/home/folders'

import type { CloudDocumentRow } from './types'

/** A stand-in canvas preview: a few frames on a page in one hue. */
function preview(hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
<rect width="320" height="180" fill="hsl(${hue} 18% 14%)"/>
<rect x="24" y="28" width="132" height="124" rx="6" fill="hsl(${hue} 30% 92%)"/>
<rect x="36" y="42" width="64" height="8" rx="2" fill="hsl(${hue} 60% 45%)"/>
<rect x="36" y="58" width="104" height="5" rx="2" fill="hsl(${hue} 10% 70%)"/>
<rect x="36" y="68" width="88" height="5" rx="2" fill="hsl(${hue} 10% 70%)"/>
<rect x="36" y="118" width="48" height="18" rx="4" fill="hsl(${hue} 60% 50%)"/>
<rect x="172" y="28" width="124" height="58" rx="6" fill="hsl(${hue} 55% 55%)"/>
<rect x="172" y="94" width="58" height="58" rx="6" fill="hsl(${(hue + 40) % 360} 45% 60%)"/>
<rect x="238" y="94" width="58" height="58" rx="6" fill="hsl(${hue} 25% 85%)"/>
</svg>`
  return svgDataURL(svg)
}

export const previewDocuments: CloudDocumentRow[] = [
  {
    id: '1',
    name: 'Homepage redesign',
    previewURL: preview(220),
    editedAt: 'Edited 4 min ago',
    editedBy: 'Ana',
    sync: 'synced',
    shared: true,
    permission: 'edit'
  },
  {
    id: '2',
    name: 'Mobile onboarding',
    previewURL: preview(150),
    editedAt: 'Edited 1 hour ago',
    editedBy: 'You',
    sync: 'uploading',
    permission: 'edit'
  },
  {
    id: '3',
    name: 'Pricing page',
    previewURL: preview(30),
    editedAt: 'Edited yesterday',
    editedBy: 'Ben',
    sync: 'conflict',
    permission: 'edit'
  },
  {
    id: '4',
    name: 'Design system — tokens',
    previewURL: preview(280),
    editedAt: 'Edited 3 days ago',
    editedBy: 'Ana',
    sync: 'synced',
    permission: 'view',
    libraryName: 'Acme UI'
  },
  {
    id: '5',
    name: 'Checkout flow',
    previewURL: preview(340),
    editedAt: 'Edited last week',
    editedBy: 'You',
    sync: 'pending',
    permission: 'edit'
  },
  {
    id: '6',
    name: 'Brand moodboard',
    previewURL: preview(190),
    editedAt: 'Edited Sep 28',
    editedBy: 'Chloe',
    sync: 'synced',
    shared: true,
    permission: 'edit'
  }
]

/** Folders a workspace with a few projects keeps on the server; the last two hold nothing yet. */
export const previewFolders: FolderRow[] = [
  { id: 'f-app', parentId: null, name: 'Mobile app' },
  { id: 'f-onboarding', parentId: 'f-app', name: 'Onboarding' },
  { id: 'f-archive', parentId: 'f-app', name: 'Archive' },
  { id: 'f-2025', parentId: 'f-archive', name: '2025' },
  { id: 'f-research', parentId: 'f-2025', name: 'Research' },
  { id: 'f-product', parentId: null, name: 'Product' },
  { id: 'f-sprint', parentId: 'f-product', name: 'Sprint 12' },
  { id: 'f-ideas', parentId: null, name: 'Ideas' }
]

/** The folders of `previewFolders` that hold a document, which a workspace lists without the empty ones. */
export const occupiedPreviewFolders = previewFolders.filter(
  (folder) => folder.id !== 'f-sprint' && folder.id !== 'f-ideas'
)

/** Files sitting in the folders above, by `folderId`, and one at the top. */
export const folderDocuments: CloudDocumentRow[] = [
  ['f-onboarding', 'Step 1 of 4', 220, 'Edited 2 hours ago', 'Ana'],
  ['f-onboarding', 'Step 2 of 4', 200, 'Edited 2 hours ago', 'Ana'],
  ['f-onboarding', 'Step 3 of 4', 180, 'Edited yesterday', 'You'],
  ['f-onboarding', 'Step 4 of 4', 160, 'Edited yesterday', 'You'],
  ['f-archive', 'Old onboarding', 30, 'Edited last month', 'Ben'],
  ['f-research', 'Interviews', 250, 'Edited last year', 'Chloe'],
  ['f-product', 'Roadmap', 280, 'Edited 3 days ago', 'Chloe'],
  [null, 'Loose document', 340, 'Edited last week', 'You']
].map(([folderId, name, hue, editedAt, editedBy], index) => ({
  id: `folder-${index}`,
  name: String(name),
  folderId: folderId === null ? null : String(folderId),
  previewURL: preview(Number(hue)),
  editedAt: String(editedAt),
  editedBy: String(editedBy),
  sync: 'synced' as const,
  permission: 'edit' as const
}))
