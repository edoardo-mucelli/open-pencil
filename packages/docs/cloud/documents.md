---
pageClass: guide
title: Cloud Documents
description: Save documents to OpenPencil Cloud, find them on Home, see when one needs you, browse its version history, move it to another workspace, and restore it from Trash.
---

# Documents

A document on Cloud saves as you work, opens on every device you sign in on, and keeps its version history. Home lists them by workspace.

<GuideImage name="cloud/documents/home" alt="Home showing a team workspace's four documents with their thumbnails" />

## Make a Document on Cloud

On Home, open a workspace and click **New design**. The document is made in that workspace, and the button says which.

In **Shared with you**, New design makes the document in your own workspace. In Recent, or in a workspace where you can only view, it makes a file on your device.

## Save a Document to Cloud

1. Open the document, or make a new one.
2. Choose **File → Save to…**.
3. Pick a workspace, if you have more than one place to save to. The last place you used is chosen first, and workspaces where you can only view can't be chosen.

The Cloud copy opens in the same tab and saves as you work. A file you had open on your device keeps its last saved contents.

Saving can fail when the file is over the size the workspace allows, when the workspace is out of space, or when you're offline. Nothing changes on your device then.

## Find Documents on Home

Home's sidebar lists **Recent**, the workspaces of the server Home shows, **Shared with you**, **Trash**, and your storage bucket. On a phone, the same places are in a menu above the documents.

- A workspace shows its documents, how much of its storage they use, and your role in it. Every account starts with a workspace of its own.
- **Shared with you** lists documents people invited you to in workspaces you're not a member of.
- With more than one server connected, choose which one Home shows with **Show on Home** in **Settings → Cloud**.

At the server's own editor address, OpenPencil opens on Home, in your first workspace until you pick another place.

## When a Document Needs You

The tab's dot shows edits that haven't reached the server yet, as it does for any file. When something needs you, a status appears beside the document's name. Click it to see the workspace and server, and what you can do.

| Status                    | What it means                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Saved on this device**  | You're offline. Your changes are kept here and upload once you're back online.                                                |
| **Changed in two places** | Someone saved a newer version while you had changes the server didn't have.                                                  |
| **Couldn't save**         | The server refused the upload. Your changes are safe on this device; **Try again**, or sign in again if your sign-in expired. |
| **View only**             | You can look, select, copy, and follow others. Only Move and Hand are in the toolbar.                                         |

### Choose a Version After Changes in Two Places

This happens when you edited a document offline, or before you joined a session, while someone else saved a newer version. Nothing is lost until you choose. Click the status beside the name, then **Choose a version**:

- **Keep both** leaves the newer version as it is and saves yours next to it as "(your copy)". The tab moves to your copy.
- **Use the Cloud version** discards the changes on this device and shows the newer version.
- **Replace it with your version** uploads yours over the newer one for everyone.

**Decide later** keeps both versions until you come back to it.

## Go Back to an Earlier Version

Choose **File → Show version history** to list the document's versions in the right sidebar, newest first. While the list is open, the document is read-only.

<GuideImage name="cloud/documents/version-history" alt="A document with Version history open, listing the current version and two named versions" />

- **Current version** is the document as it is now. Named versions show their title, description, who saved them, and when. Autosaves, which the server keeps as you work, are titled by their time.
- Click a version to look at it, read-only. Click **Current version** or close the list to go back.
- **Restore this version**, in the version's **⋯** menu, brings it back for everyone. The state it replaces stays in the history.
- **Duplicate**, in the same menu, makes a new document from the version. **Copy link** copies a link that opens the document with the version shown.

The filter at the top shows everyone's versions or only yours, and hides or shows autosaves. People who can only view see the history and can copy links, but can't change it.

## Name a Version

Choose **File → Save to version history…** (<Keys mac="⌥ ⌘ S" other="Ctrl Alt S" />), or click **+** in the version list. Give the document as it is now a title and say what changed.

A version's **⋯** menu edits its title and description, or deletes it.

## Share a Document's Address

In the web app, the address bar shows the Cloud document you're looking at, and the version you have open in its history, so you can reload or pass the address on. Opening the address signs you in to the document's server if needed, then opens the document for anyone with access to it.

A link to a server you've never used only names the server. Connect to it in **Settings → Cloud** first. To give people access, [share the document](./sharing).

## Move a Document to Another Workspace

1. On Home, open the workspace that holds the document.
2. Click the document's **⋯** button, or right-click it, and choose **Move to…**.
3. Search or open the tree, pick the workspace or folder to move it to, then click **Move here**. **New folder** makes a folder inside the one you last clicked, on the server at once, and picks it; a name a folder beside it already has is told in its row, which stays open for another name.

The document leaves the workspace's list and shows in the new one. It keeps its address, version history, comments, and the people and links it's shared with, and its files count toward the new workspace's storage instead.

The document's owner and the admins of the workspace it's in can move it, to any other workspace of the same server where you're an editor or admin. The list leaves out workspaces you can only view and the community gallery.

The tree also lists the workspace the document is in, with the folder it sits in marked **Current location**, so the same dialog moves it between folders. Moving it between folders of its own workspace changes only where it sits: editors can do that for any document, and nobody's open tab notices.

Folders belong to their workspace and are kept on the server, so everyone in the workspace sees the same ones, nested to any depth. A folder's name is just its name, a slash included, and two folders side by side can't share a name, whatever the case of its letters. Editors and admins make, rename, and move folders; viewers see them.

To rename a document, choose **Rename…** in its menu. Only its own name changes; it stays in its folder, and the editor's title shows the folders muted before it. A folder's **⋯** button or right-click offers **Rename…**, **New subfolder…**, **Move to…**, and **Move to Trash…**. **Move to…** opens the same tree to pick another folder or workspace for the folder, and **Move to Trash…** asks first and says how many documents go to Trash, where they can be restored. It counts every document in the folder, not only those a search is showing. Trash takes the whole folder or nothing: if it holds a document you aren't allowed to delete, nothing moves.

Restoring a document whose folder went to Trash brings that folder back too, with the folders above it. If a folder with the same name has taken its place meanwhile, the document goes into that one.

A folder can also move to another workspace, with its subfolders and every document in it, in one step. That takes the same rights as moving each of those documents, so it doesn't happen if any of them can't move; documents already in Trash stay behind and are restored at the top of the old workspace. Anyone who has one of the moved documents open is reconnected to it.

A document can't be moved while it's published as a library, listed in the community gallery, or still uploading. It also can't move if the destination's owner has no storage left. The dialog says which, and nothing changes.

## Move or Delete Several Documents at Once

Where you can delete a workspace's documents, a card can be selected instead of opened:

- Click the checkbox on a card, in its top-left corner in the grid or at the start of its row in the list, to select it or to take it off the selection. It shows when you point at or focus the card, on every card once one is selected, and always on a touch screen. Tab reaches it and Space toggles it.
- Hold <Keys mac="⌘" other="Ctrl" /> and click a card to select it, or to take it off the selection.
- Hold <Keys mac="⇧" other="Shift" /> and click a card, or its checkbox, to select every card from the last one you picked to it, in the order they're shown, folders you've closed left out.

A bar above the files says how many are selected, up to 100 at a time, and offers **Move to…**, **Move to Trash…**, and **Deselect**. A selected card's **⋯** menu offers the same two actions for the whole selection. Screen readers read each checkbox as "Select" and the document's name, say whether it is checked, and announce the count as it changes.

Escape, or a click outside the cards, clears the selection. Closing a folder takes the documents inside it off the selection, so an action never reaches a card you can't see, and so does a document leaving the list.

**Move to…** asks for the destination once, and the documents move together or not at all, as one does. **Move to Trash…** asks first and sends them one after another, saying how far it has got. If some can't go, the dialog lists them with why, the others stay in Trash, and **Move to Trash** tries the listed ones again.

## Restore a Deleted Document

Deleting a document in a workspace moves it to **Trash** for everyone who can open it.

1. Click **Trash** in Home's sidebar. It lists the documents deleted from your workspaces, with the workspace each came from, who deleted it and when, and how many days it has left.
2. Click **Restore** beside the document.

<GuideImage name="cloud/documents/trash" alt="Trash listing two deleted documents, each with days left, Restore, and Delete forever" />

The document goes back to its workspace with its version history. Anyone who could delete it can restore it.

The server deletes a document for good once its time runs out: 30 days, unless its administrators set another period. Until then it still counts toward the workspace's storage.

The document's owner and the workspace's admins can also click **Delete forever**. The document leaves Trash and stops counting toward storage at once, and this can't be undone. The server removes it within a few days, 7 unless its administrators set another period, and until then only a server administrator can bring it back.
