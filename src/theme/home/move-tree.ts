import { focusStyles } from '@open-pencil/theme'

/** Picking where a Cloud document goes: a search, then the workspaces and their folders as a tree. */
export default {
  slots: {
    root: 'flex min-h-0 flex-col gap-2',
    tree: 'flex max-h-72 min-h-40 flex-col gap-px overflow-y-auto rounded-lg border border-border bg-panel-field p-1',
    row: [
      'group flex min-h-7 w-full cursor-pointer items-center gap-1.5 rounded-md pe-2 text-xs text-surface select-none hover:bg-hover aria-selected:bg-panel-selected-muted aria-disabled:cursor-default aria-disabled:opacity-60 data-current:cursor-default data-blocked:cursor-default data-blocked:opacity-60 data-blocked:hover:bg-transparent',
      focusStyles.ringInset
    ],
    // Takes a press that opens or closes the row, which a row's own press only selects.
    chevron: 'flex size-5 shrink-0 items-center justify-center text-muted',
    chevronIcon:
      'size-3.5 transition-transform data-expanded:rotate-90 rtl:data-expanded:-rotate-90 motion-reduce:transition-none',
    icon: 'size-3.5 shrink-0 text-muted group-aria-selected:text-primary',
    name: 'min-w-0 flex-1 truncate',
    hint: 'shrink-0 text-2xs text-muted',
    status: 'flex min-h-7 items-center gap-2 pe-2 text-2xs text-muted',
    statusIcon: 'size-3.5 shrink-0 animate-spin motion-reduce:animate-none',
    draft: 'flex min-h-7 flex-col gap-1 py-0.5 pe-1',
    draftRow: 'flex items-center gap-1.5',
    draftError: 'text-2xs text-error',
    footer: 'flex items-center justify-start'
  }
} as const
