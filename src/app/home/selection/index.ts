import type { FolderEntry, FolderTree, DocumentFolder } from '@/app/home/folders'

/** The most documents Home lets a person select at once, as many as a Cloud move or Trash handles. */
export const MAX_SELECTED_DOCUMENTS = 100

/** A selection after a click, and whether it stopped short because it holds the most it may. */
export interface SelectionChange {
  selected: string[]
  limited: boolean
}

/**
 * `selected` with `id` added, or taken off when it is in. A selection that holds the most takes
 * no more, which `limited` says, though one can always be taken off.
 */
export function toggleSelected(
  selected: readonly string[],
  id: string,
  max = MAX_SELECTED_DOCUMENTS
): SelectionChange {
  if (selected.includes(id))
    return { selected: selected.filter((kept) => kept !== id), limited: false }
  if (selected.length >= max) return { selected: [...selected], limited: true }
  return { selected: [...selected, id], limited: false }
}

/** The IDs from index `from` to index `to` of `order`, both included, from `from` on. */
function between(order: readonly string[], from: number, to: number): string[] {
  return from <= to ? order.slice(from, to + 1) : order.slice(to, from + 1).toReversed()
}

/**
 * `selected` with the documents from `anchor` to `target`, both included, in the order `order`
 * lists them as shown. With no anchor in `order` it is `target` alone that is added. The ones
 * nearest the anchor are taken first when the range would pass the most.
 */
export function selectRange(
  selected: readonly string[],
  order: readonly string[],
  anchor: string | null,
  target: string,
  max = MAX_SELECTED_DOCUMENTS
): SelectionChange {
  const from = anchor === null ? -1 : order.indexOf(anchor)
  const to = order.indexOf(target)
  if (to === -1) return { selected: [...selected], limited: false }
  const reach = from === -1 ? [target] : between(order, from, to)
  const result = [...selected]
  let limited = false
  for (const id of reach) {
    if (result.includes(id)) continue
    if (result.length >= max) {
      limited = true
      break
    }
    result.push(id)
  }
  return { selected: result, limited }
}

/** A selection after a click on a card, with the card a later Shift click takes its range from. */
export interface CardPick extends SelectionChange {
  anchor: string | null
}

/**
 * A click on card `id`: a Shift click (`extend`) adds the range from `anchor`, which stays where
 * the range began, as a file browser keeps it; a Ctrl or Cmd click toggles the card, and a card it
 * adds becomes the anchor.
 */
export function pickCard(
  selected: readonly string[],
  order: readonly string[],
  anchor: string | null,
  id: string,
  extend: boolean,
  max = MAX_SELECTED_DOCUMENTS
): CardPick {
  if (extend) return { ...selectRange(selected, order, anchor, id, max), anchor: anchor ?? id }
  const change = toggleSelected(selected, id, max)
  return { ...change, anchor: change.selected.includes(id) ? id : anchor }
}

/** The part of `selected` that is still listed, in the order it was made. */
export function pruneSelected(selected: readonly string[], listed: readonly string[]): string[] {
  const known = new Set(listed)
  return selected.filter((id) => known.has(id))
}

/**
 * The IDs of the documents a workspace shows, from the top down as they are drawn: a folder's
 * subfolders, then its documents, and a folder that is closed hides what is in it. The documents
 * that sit in no folder come last.
 */
export function visibleDocumentIDs<T>(
  tree: FolderTree<T>,
  idOf: (item: T) => string,
  isOpen: (folderPath: string) => boolean
): string[] {
  const entries = (list: readonly FolderEntry<T>[]) => list.map((entry) => idOf(entry.item))
  const inFolder = (folder: DocumentFolder<T>): string[] =>
    isOpen(folder.path) ? [...folder.folders.flatMap(inFolder), ...entries(folder.documents)] : []
  return [...tree.folders.flatMap(inFolder), ...entries(tree.documents)]
}
