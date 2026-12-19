import { tv } from 'tailwind-variants'

import cloudFolderTheme from '@/theme/home/cloud-folder'
import moveTreeTheme from '@/theme/home/move-tree'

/** A folder's header in a workspace's file list. */
export const cloudFolder = tv(cloudFolderTheme)
/** The move dialog's tree, its rows, and the row where a folder is named. */
export const cloudMoveTree = tv(moveTreeTheme)
