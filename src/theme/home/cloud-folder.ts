/** A folder of a Cloud workspace's file list: its header's label and its ⋯ button. */
export default {
  slots: {
    // The label and the context menu on it reach back over the chevron before it, which sits in
    // the same button, so a right-click anywhere on the folder's header opens the menu.
    label: 'flex min-w-0 -ms-5.5 items-center gap-2 ps-5.5',
    name: 'truncate',
    count: 'shrink-0 text-xs font-normal text-muted',
    // Over an icon button: shown on hover of the header, on focus, and while open; always on touch.
    menuTrigger:
      'opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none'
  }
} as const
