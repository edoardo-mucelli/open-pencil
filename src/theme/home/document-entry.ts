import { focusStyles } from '@open-pencil/theme'

export default {
  slots: {
    root: 'group relative min-w-0',
    // The context menu's trigger: it fills the root, so a right-click anywhere on the entry opens it.
    surface: '',
    trigger: ['min-w-0 w-full text-start disabled:opacity-50', focusStyles.ring],
    // A selected entry keeps the selection's colour on its border, in a grid ring and in a list tint.
    preview:
      'flex aspect-video items-center justify-center overflow-hidden rounded-lg border border-border bg-panel-field transition-colors group-hover:border-panel-focus group-data-selected:border-panel-selected group-data-selected:ring-2 group-data-selected:ring-panel-selected',
    image: 'size-full object-contain transition-transform duration-200 group-hover:scale-[1.015]',
    fallback: 'size-8 text-muted/40',
    icon: 'size-4 shrink-0 text-primary',
    kind: 'size-3.5 shrink-0',
    body: 'min-w-0 flex-1',
    title: 'flex min-w-0 items-center gap-1.5',
    name: 'block min-w-0 truncate text-xs font-medium',
    status: 'flex shrink-0 items-center gap-1 text-muted',
    metadata: 'mt-0.5 block truncate text-3xs text-muted',
    trailingMetadata: 'hidden shrink-0 text-3xs text-muted sm:inline',
    actions: 'flex shrink-0 items-center gap-1',
    // Over an icon button: shown on hover, focus, and while open; always on touch screens.
    menuTrigger:
      'shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100',
    // The selection's checkbox: shown on hover and focus, on every entry once one is selected, on a
    // checked one, and always where any pointer is touch, so a tap never lands on a hidden box. The
    // pseudo-element widens what a press reaches, more so for a finger. The transition wins over
    // the checkbox's own `transition-colors`, so both the fade and its colour change play.
    select:
      'shadow-sm opacity-0 transition-[opacity,color,background-color,border-color]! motion-reduce:transition-none! group-hover:opacity-100 group-focus-within:opacity-100 group-data-selecting:opacity-100 data-[state=checked]:opacity-100 any-pointer-coarse:opacity-100 after:absolute after:-inset-1.5 pointer-coarse:after:-inset-3'
  },
  variants: {
    kind: {
      design: { kind: 'text-primary' },
      board: { kind: 'text-board', icon: 'text-board' },
      slides: { kind: 'text-slides', icon: 'text-slides' }
    },
    view: {
      grid: {
        body: 'mt-2 block',
        trailingMetadata: 'hidden sm:hidden',
        menuTrigger: 'absolute top-2 inset-e-2 bg-panel/90 shadow-sm',
        select: 'absolute top-2 inset-s-2'
      },
      list: {
        surface:
          'flex items-center border-b border-border group-last:border-b-0 hover:bg-hover group-data-selected:bg-panel-selected-muted',
        trigger: 'flex min-h-14 items-center gap-3 px-3 py-2 sm:min-h-0 sm:px-4 sm:py-3',
        metadata: 'sm:hidden',
        menuTrigger: 'me-2 sm:me-3',
        select: 'relative ms-3 sm:ms-4'
      }
    }
  },
  defaultVariants: { view: 'grid' }
} as const
