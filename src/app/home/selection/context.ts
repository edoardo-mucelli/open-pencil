import type { ComputedRef, InjectionKey } from 'vue'

/**
 * The documents selected on a workspace's cards, which the cards below a workspace view read
 * without each being handed it: whether a card is selected, and a click that selects one.
 */
export interface DocumentSelection {
  selected: ComputedRef<ReadonlySet<string>>
  /** Selects or deselects a card; `extend` takes the cards from the last one clicked to it. */
  select: (id: string, extend: boolean) => void
}

export const documentSelectionKey: InjectionKey<DocumentSelection> = Symbol('document-selection')
