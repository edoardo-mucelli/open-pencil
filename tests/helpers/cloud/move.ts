import type { DocumentFolder } from '@open-pencil/cloud/contract'

import { saveDestinationKey, type SaveDestination } from '@/app/storage/save-to/model'

export const PROVIDER = 'openpencil-cloud'
export const SERVER = 'official'

/** A folder the server stores, its ID being its name in lower case. */
export function serverFolder(name: string, parentId: string | null = null): DocumentFolder {
  return { id: name.toLowerCase(), parentId, name, createdAt: '', updatedAt: '' }
}

/** A workspace of the server as a place a document can go. */
export function workspace(
  id: string,
  role: SaveDestination['role'],
  extra: Partial<SaveDestination> = {}
): SaveDestination {
  const location = { providerId: PROVIDER, profileId: SERVER, containerId: id }
  return {
    key: saveDestinationKey(location),
    location,
    label: id,
    kind: 'workspace',
    place: { id: SERVER, label: 'cloud.example.com' },
    role,
    ...extra
  }
}
