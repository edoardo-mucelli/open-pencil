import { computed } from 'vue'

import {
  FOLDER_SEPARATOR,
  containsFolderSeparator,
  splitFolderName
} from '@open-pencil/cloud/contract'
import { useInlineRename } from '@open-pencil/vue/editor/inline-rename'

import type { EditorStore } from '@/app/editor/active-store'
import { nameWithLeaf } from '@/app/home/folders/names'

const DOCUMENT_NAME_ID = 'document-name'

/**
 * A document's name as its title shows it: the folders it is in as `Product / Archive /`, which
 * stay as they are, and the label after them, which is what a rename changes. A name without
 * folders is all label.
 */
export function documentNameParts(name: string): { folders: string; leaf: string } {
  const { path, leaf } = splitFolderName(name)
  if (path.length === 0 || leaf === '') return { folders: '', leaf: name }
  return { folders: `${path.join(FOLDER_SEPARATOR)} /`, leaf }
}

/**
 * Renaming the open document from its title. Only the label is edited: the folders stay, so a
 * document in a folder is still in it after. A label that holds the folder separator would make
 * more folders, so `refused` hears of it and the name is left as it was.
 */
export function useDocumentNameRename(store: EditorStore, options: { refused: () => void }) {
  const rename = useInlineRename<'document-name'>((_id, label) => {
    if (containsFolderSeparator(label)) {
      options.refused()
      return
    }
    store.renameDocument(nameWithLeaf(store.state.documentName, label))
  })
  const editingName = computed(() => rename.editingId.value === DOCUMENT_NAME_ID)
  const nameParts = computed(() => documentNameParts(store.state.documentName))

  function startRename() {
    rename.start(DOCUMENT_NAME_ID, nameParts.value.leaf)
  }

  function commitRename(e: Event) {
    rename.commit(DOCUMENT_NAME_ID, e)
  }

  return { rename, editingName, nameParts, startRename, commitRename }
}
