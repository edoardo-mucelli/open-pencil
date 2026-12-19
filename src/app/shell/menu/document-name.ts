import { computed } from 'vue'

import { useInlineRename } from '@open-pencil/vue/editor/inline-rename'

import type { EditorStore } from '@/app/editor/active-store'

const DOCUMENT_NAME_ID = 'document-name'

/** What separates the folders of a title; the folders themselves are named as they are. */
const TRAIL_SEPARATOR = ' / '

/**
 * The folders a document is in as its title shows them, muted, above its name: `Product / Archive /`.
 * A document at the top of its workspace has none.
 */
export function folderTrailLabel(folders: readonly string[]): string {
  return folders.length === 0 ? '' : `${folders.join(TRAIL_SEPARATOR)} /`
}

/**
 * Renaming the open document from its title. A document's name is only its name, whatever
 * characters it holds; the folders it is in are shown beside it and are not part of what is edited.
 */
export function useDocumentNameRename(store: EditorStore) {
  const rename = useInlineRename<'document-name'>((_id, label) => {
    store.renameDocument(label)
  })
  const editingName = computed(() => rename.editingId.value === DOCUMENT_NAME_ID)

  function startRename() {
    rename.start(DOCUMENT_NAME_ID, store.state.documentName)
  }

  function commitRename(e: Event) {
    rename.commit(DOCUMENT_NAME_ID, e)
  }

  return { rename, editingName, startRename, commitRename }
}
