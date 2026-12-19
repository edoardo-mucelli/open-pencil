<script setup lang="ts">
import { computedAsync, useLocalStorage, useOnline } from '@vueuse/core'
import { computed, ref, shallowRef, watch } from 'vue'

import { searchFold } from '@open-pencil/std/strings'
import { useDocumentWorkspace } from '@open-pencil/vue/document/workspace'
import { useMessages } from '@open-pencil/vue/i18n'

import { useCloudFolders } from '@/app/cloud/documents/folders'
import { useCloudDocumentMove, type MoveResult } from '@/app/cloud/documents/move'
import { useCloudOrganize } from '@/app/cloud/documents/organize'
import { cloudSyncState } from '@/app/cloud/documents/status'
import { useCloudTrashMany } from '@/app/cloud/documents/trash'
import { refreshHomeCloud } from '@/app/cloud/home'
import { findCloudServer } from '@/app/cloud/servers/store'
import { cloudAPIClient, cloudConnection } from '@/app/cloud/sessions/connection'
import { CLOUD_STORAGE_PROVIDER_ID } from '@/app/cloud/sessions/token'
import { openWorkspaceMembers } from '@/app/cloud/workspaces/manage'
import { folderChain, folderSubtreeIDs, type FolderNode } from '@/app/home/folders'
import { MAX_SELECTED_DOCUMENTS } from '@/app/home/selection'
import { useDateFormat } from '@/app/i18n/date'
import {
  sameStorageLocation,
  storageLocationOf,
  type StorageDocument,
  type StorageLocation
} from '@/app/integrations/storage'
import { toast } from '@/app/shell/ui'
import { getLocalCanvasStore, type LocalCanvasMeta } from '@/app/storage/local-store'
import { pendingSyncCount, syncUIState, uploadProgressByCanvas } from '@/app/storage/sync'
import { createStoredDocument } from '@/app/storage/workspace/create'
import { createStorageWorkspaceSource } from '@/app/storage/workspace/source'
import { openStorageDocumentInNewTab } from '@/app/tabs'
import DocumentDeleteDialog from '@/components/home/document/DocumentDeleteDialog.vue'

import CloudNameDialog from './CloudNameDialog.vue'
import CloudTrashDocumentsDialog from './CloudTrashDocumentsDialog.vue'
import CloudTrashFolderDialog from './CloudTrashFolderDialog.vue'
import CloudWorkspaceView from './CloudWorkspaceView.vue'
import MoveDocumentDialog from './MoveDocumentDialog.vue'
import type { CloudDocumentRow } from './types'

/** One workspace of the server Home shows, listed with this device's copies and their state. */
const {
  serverId,
  workspace,
  query = ''
} = defineProps<{
  serverId: string
  workspace: { id: string; name: string; role: 'viewer' | 'editor' | 'admin' }
  /** Home's search, already folded with `searchFold`. */
  query?: string
}>()

const t = useMessages('cloud/editor')
const dates = useDateFormat()
const online = useOnline()
const view = useLocalStorage<'grid' | 'list'>('open-pencil:home-files-view', 'grid')
const location = computed<StorageLocation>(() => ({
  providerId: CLOUD_STORAGE_PROVIDER_ID,
  profileId: serverId,
  containerId: workspace.id
}))

// What this device holds, shown when the server cannot list the workspace.
const fallback = shallowRef<StorageDocument[]>([])
const files = useDocumentWorkspace<StorageDocument>({
  source: createStorageWorkspaceSource(
    (snapshot) => {
      fallback.value = snapshot.documents
    },
    () => location.value
  ),
  refreshInterval: 60_000,
  previewConcurrency: 6
})
// Both reads re-run when the workspace or its files change; a slower earlier read never
// overwrites a newer one.
const metas = computedAsync<ReadonlyMap<string, LocalCanvasMeta>>(async () => {
  const requested = location.value
  // Read before the await, so the sync engine's progress re-runs this too.
  void [files.documents.value, syncUIState.value, pendingSyncCount.value]
  const all = await getLocalCanvasStore().listMetas(true)
  const here = all.filter((meta) => sameStorageLocation(storageLocationOf(meta), requested))
  return new Map(here.map((meta) => [meta.id, meta]))
}, new Map())

const usage = computedAsync<{ usedBytes: number; totalBytes: number | null } | null>(async () => {
  void files.documents.value
  const workspaceId = workspace.id
  const server = findCloudServer(serverId)
  const discovery = cloudConnection(serverId).discovery
  if (!server || !discovery) return null
  try {
    const { limits, usage: used } = await cloudAPIClient(
      server,
      discovery
    ).getWorkspaceEntitlements(workspaceId)
    return { usedBytes: used.committedStorageBytes, totalBytes: limits.maximumStorageBytes }
  } catch {
    // Usage is a detail; the files still list without it.
    return null
  }
}, null)

watch(location, () => {
  fallback.value = []
  void files.refresh()
})
watch(
  files.documents,
  (documents) => {
    for (const document of documents) void files.loadPreview(document.id)
  },
  { immediate: true }
)

// The server's folders, read beside the documents and again whenever those are.
const folders = useCloudFolders({ serverId: () => serverId, workspaceId: () => workspace.id })
watch(files.documents, () => void folders.refresh())

const listed = computed(() => (files.error.value ? fallback.value : files.documents.value))
const rows = computed<CloudDocumentRow[]>(() =>
  listed.value.map((document) => ({
    id: document.id,
    name: document.name,
    folderId: document.folderId ?? null,
    folderPath: query
      ? folderChain(folders.folders.value, document.folderId ?? null)
          .map((folder) => folder.name)
          .join(' / ')
      : undefined,
    kind: document.kind,
    previewURL: files.previewURL(document.id),
    editedAt: dates.relative(document.updatedAt),
    sync: cloudSyncState(
      metas.value.get(document.id) ?? null,
      uploadProgressByCanvas.value.has(document.id),
      online.value
    ),
    permission: workspace.role === 'viewer' ? 'view' : 'edit',
    libraryName: document.library?.name
  }))
)
const state = computed(() => {
  if (files.error.value) return online.value ? 'error' : 'offline'
  if (!folders.ready.value && !files.documents.value.length) return 'loading'
  return files.loading.value && !files.documents.value.length ? 'loading' : 'ready'
})
const roles = computed(() => ({
  viewer: t.value.roleViewer,
  editor: t.value.roleEditor,
  admin: t.value.roleAdmin
}))

const matching = computed(() =>
  query ? rows.value.filter((row) => searchFold(row.name).includes(query)) : rows.value
)

/** Conflicts are resolved in the document, so Review opens the first one. */
function reviewConflicts() {
  const conflicted = rows.value.find((row) => row.sync === 'conflict')
  if (conflicted) open(conflicted)
}

const deleting = shallowRef<StorageDocument | null>(null)
/**
 * What deleting the asked-about document does, said again for a library, which leaves the
 * workspace with it; kept while the dialog animates closed.
 */
const deletingDescription = shallowRef<string>(t.value.homeTrashMoveDescription)
watch(deleting, (document) => {
  if (!document) return
  deletingDescription.value = document.library
    ? t.value.homeTrashLibraryDescription({ name: document.library.name })
    : t.value.homeTrashMoveDescription
})

// The documents selected on the cards, by ID. They belong to this workspace's view: another
// workspace, a search, or an action that finished clears them.
const selection = ref<string[]>([])
watch(
  () => [serverId, workspace.id, query],
  () => {
    selection.value = []
  }
)
/** A document as a move or Trash request names it; one the server lists without a folder is at the top. */
function subjectOf(document: StorageDocument) {
  return { id: document.id, name: document.name, folderId: document.folderId ?? null }
}
/** The selected documents as the server has them, in the order they were picked. */
const selected = computed(() =>
  selection.value.flatMap((id) => {
    const document = listed.value.find((candidate) => candidate.id === id)
    return document ? [subjectOf(document)] : []
  })
)
/** Takes the documents that went off the selection, the ones that stayed on it. */
function deselect(ids: readonly string[]) {
  const gone = new Set(ids)
  selection.value = selection.value.filter((id) => !gone.has(id))
}

const trashMany = useCloudTrashMany({
  location: () => location.value,
  find: (id) => listed.value.find((candidate) => candidate.id === id),
  trashed: ({ ids }) => {
    deselect(ids)
    toast.info(t.value.folderTrashed(ids.length))
  }
})
function requestDelete(row: CloudDocumentRow) {
  // A card in the selection asks about the whole selection.
  if (selection.value.includes(row.id) && selected.value.length > 0) {
    trashMany.request(selected.value)
    return
  }
  deleting.value = listed.value.find((candidate) => candidate.id === row.id) ?? null
}

/** Says where what was moved went. */
function movedMessage({ subject, workspace: destination, folder }: MoveResult): string {
  const where = folder
    ? t.value.movedWhereFolder({ folder, workspace: destination })
    : t.value.movedWhere({ workspace: destination })
  if (subject.kind === 'folder') return `${t.value.folderMoved({ name: subject.name })} ${where}`
  if (subject.count > 1) return `${t.value.movedMany(subject.count)} ${where}`
  return folder
    ? t.value.movedToFolder({ name: subject.label, folder, workspace: destination })
    : t.value.moved({ name: subject.label, workspace: destination })
}
const move = useCloudDocumentMove({
  serverId: () => serverId,
  workspace: () => location.value,
  // The moved documents may be in another workspace or folder now, so the list is asked again.
  moved: (result) => {
    deselect(result.ids)
    toast.info(movedMessage(result))
    refresh()
  },
  // A folder made in the dialog is on the server, so the list shows it behind the dialog.
  created: () => void folders.refresh()
})
const moveHeading = computed(() => {
  const request = move.target.value
  if (!request) return ''
  if (request.kind === 'folder') return t.value.moveFolderHeading({ name: request.name })
  const [only] = request.documents
  return only && request.documents.length === 1
    ? t.value.moveHeading({ name: only.name })
    : t.value.moveManyHeading(request.documents.length)
})
const movingFolder = computed(() => move.target.value?.kind === 'folder')
function requestMove(row: CloudDocumentRow) {
  if (selection.value.includes(row.id) && selected.value.length > 0) {
    move.requestDocuments(selected.value)
    return
  }
  const document = listed.value.find((candidate) => candidate.id === row.id)
  if (document) move.request(subjectOf(document))
}
/** The folder, with the live documents under it, which this device's copies follow to another workspace. */
function requestMoveFolder(folder: FolderNode<CloudDocumentRow>) {
  const inside = folderSubtreeIDs(folders.folders.value, folder.id)
  move.requestFolder({
    id: folder.id,
    name: folder.name,
    parentId: folders.folders.value.find((entry) => entry.id === folder.id)?.parentId ?? null,
    documentIds: listed.value
      .filter((document) => document.folderId && inside.has(document.folderId))
      .map((document) => document.id)
  })
}
const organize = useCloudOrganize({
  serverId: () => serverId,
  workspace: () => location.value,
  changed: refresh,
  trashed: ({ count }) => toast.info(t.value.folderTrashed(count))
})
const nameHeading = computed(() => {
  const request = organize.nameTarget.value
  if (!request) return ''
  if (request.kind === 'document') return t.value.renameDocumentHeading({ name: request.name })
  if (request.kind === 'folder') return t.value.renameFolderHeading({ name: request.name })
  const parent = request.parent?.name
  return parent ? t.value.newSubfolderHeading({ name: parent }) : t.value.newFolderHeading
})
const nameAction = computed(() =>
  organize.nameTarget.value?.kind === 'new-folder' ? t.value.newFolderAction : t.value.renameAction
)
function requestRename(row: CloudDocumentRow) {
  organize.requestName({ kind: 'document', id: row.id, name: row.name })
}

function open(row: CloudDocumentRow) {
  const document = listed.value.find((candidate) => candidate.id === row.id)
  if (!document) return
  // Opening reports its own failure.
  void openStorageDocumentInNewTab(document, location.value).catch(() => undefined)
}

/** The workspace's files, and the server's workspaces, which may have changed elsewhere too. */
function refresh() {
  void refreshHomeCloud({ fresh: true })
  void files.refresh()
  void folders.refresh()
}
</script>

<template>
  <CloudWorkspaceView
    v-model:view="view"
    v-model:selection="selection"
    :heading="workspace.name"
    :role="roles[workspace.role]"
    :documents="matching"
    :state="state"
    :usage="usage"
    :can-create="workspace.role !== 'viewer'"
    :can-delete="workspace.role !== 'viewer'"
    :folder-scope="query ? null : workspace.id"
    :folders="folders.folders.value"
    :can-move="workspace.role !== 'viewer'"
    :can-organize="workspace.role !== 'viewer'"
    @open="open"
    @delete="requestDelete"
    @move="requestMove"
    @rename="requestRename"
    @rename-folder="
      (folder) => organize.requestName({ kind: 'folder', id: folder.id, name: folder.name })
    "
    @move-folder="requestMoveFolder"
    @move-selection="move.requestDocuments(selected)"
    @trash-selection="trashMany.request(selected)"
    @selection-limit="toast.info(t.homeSelectionLimit(MAX_SELECTED_DOCUMENTS))"
    @new-folder="(parent) => organize.requestName({ kind: 'new-folder', parent })"
    @trash-folder="
      (folder) => organize.requestTrash({ id: folder.id, name: folder.name, count: folder.count })
    "
    @members="openWorkspaceMembers(serverId, workspace.id)"
    @refresh="refresh"
    @new-design="createStoredDocument(location)"
    @review-conflicts="reviewConflicts"
  />
  <DocumentDeleteDialog
    v-model:document="deleting"
    :location="location"
    :description="deletingDescription"
  />
  <MoveDocumentDialog
    v-model:selection="move.selection.value"
    :open="move.open.value"
    :heading="moveHeading"
    :description="movingFolder ? t.moveFolderDescription : undefined"
    :failed-heading="movingFolder ? t.moveFolderFailedHeading : undefined"
    :destinations="move.destinations.value"
    :listings="move.listings.value"
    :current="move.current.value"
    :blocked="move.blocked.value"
    :state="move.state.value"
    :create-folder="move.createFolder"
    @update:open="move.setOpen"
    @load="move.load"
    @move="move.confirm"
  />
  <CloudTrashDocumentsDialog
    :open="trashMany.open.value"
    :count="trashMany.target.value.length"
    :state="trashMany.state.value"
    @update:open="trashMany.setOpen"
    @confirm="trashMany.confirm"
  />
  <CloudNameDialog
    v-model:name="organize.nameInput.value"
    v-model:attempted="organize.nameAttempted.value"
    :open="organize.nameOpen.value"
    :heading="nameHeading"
    :action="nameAction"
    :state="organize.nameState.value"
    @update:open="organize.setNameOpen"
    @submit="organize.confirmName"
  />
  <CloudTrashFolderDialog
    :open="organize.trashOpen.value"
    :name="organize.trashTarget.value?.name ?? ''"
    :count="organize.trashTarget.value?.count ?? 0"
    :state="organize.trashState.value"
    @update:open="organize.setTrashOpen"
    @confirm="organize.confirmTrash"
  />
</template>
