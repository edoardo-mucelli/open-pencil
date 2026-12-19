import type { FolderRow } from '@/app/home/folders'

/** A document of the folder tests: what Home groups into folders. */
export interface Doc {
  id: string
  name: string
  folderId: string | null
}

export const folder = (id: string, name: string, parentId: string | null = null): FolderRow => ({
  id,
  name,
  parentId
})

export const doc = (id: string, name: string, folderId: string | null = null): Doc => ({
  id,
  name,
  folderId
})
