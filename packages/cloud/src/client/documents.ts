import type {
  CloudUserProfile,
  CollaborationTicket,
  CommitUploadRequest,
  CreateDocumentRequest,
  CreateUploadInput,
  DocumentAccess,
  DocumentDownload,
  DocumentFolder,
  DocumentSummary,
  SharedDocument,
  TrashedDocument,
  UpdateDocumentInput
} from '#cloud/contract'

import type { CloudContractClient } from './contract'

export type CloudUpload = Awaited<ReturnType<CloudContractClient['documents']['createUpload']>>

/** Documents: listing and creating them, Trash, downloads, uploads, and collaboration tickets. */
export function createDocumentRequests(
  contract: CloudContractClient['documents'],
  sharing: CloudContractClient['sharing']
) {
  return {
    async getUserProfile(documentId: string, userId: string): Promise<CloudUserProfile | null> {
      return (await sharing.userProfile({ params: { documentId, userId } })).user
    },
    /** Documents shared with the person directly, outside their workspaces. */
    async listSharedDocuments(): Promise<SharedDocument[]> {
      return (await contract.listShared()).documents
    },
    async listDocuments(workspaceId: string): Promise<DocumentSummary[]> {
      return (await contract.list({ params: { workspaceId } })).documents
    },
    async createDocument(
      workspaceId: string,
      input: CreateDocumentRequest
    ): Promise<DocumentSummary> {
      return (await contract.create({ params: { workspaceId }, body: input })).document
    },
    /** Documents in Trash the person may restore, across their workspaces, newest first. */
    async listTrash(): Promise<TrashedDocument[]> {
      return (await contract.listTrash()).documents
    },
    async restoreDocument(documentId: string): Promise<void> {
      await contract.restore({ params: { documentId } })
    },
    /** Deletes a document in Trash for good. */
    async purgeDocument(documentId: string): Promise<void> {
      await contract.purge({ params: { documentId } })
    },
    /** Sets what an editor may change besides the file: its name, description, license, and credits. */
    async updateDocument(documentId: string, input: UpdateDocumentInput): Promise<void> {
      await contract.update({ params: { documentId }, body: input })
    },
    async renameDocument(documentId: string, name: string): Promise<void> {
      await contract.update({ params: { documentId }, body: { name } })
    },
    /**
     * Puts a document in a folder of a workspace, or at its top with `folderId` null. Another
     * workspace the person may create in takes it with its history and shares.
     */
    async moveDocument(
      documentId: string,
      workspaceId: string,
      folderId: string | null
    ): Promise<DocumentSummary> {
      return (await contract.move({ params: { documentId }, body: { workspaceId, folderId } }))
        .document
    },
    /**
     * Puts documents of the workspace `fromWorkspaceId` in a folder of `workspaceId`, or at its
     * top, all of them or none; at most `CLOUD_MOVE_DOCUMENTS_MAX` at once.
     */
    async moveDocuments(
      fromWorkspaceId: string,
      documentIds: string[],
      workspaceId: string,
      folderId: string | null
    ): Promise<DocumentSummary[]> {
      return (
        await contract.moveMany({
          params: { workspaceId: fromWorkspaceId },
          body: { documentIds, workspaceId, folderId }
        })
      ).documents
    },
    /** The live folders of a workspace, each naming its parent, none at the top. */
    async listFolders(workspaceId: string): Promise<DocumentFolder[]> {
      return (await contract.listFolders({ params: { workspaceId } })).folders
    },
    /** Makes a folder inside `parentId`, or at the workspace's top with null. */
    async createFolder(
      workspaceId: string,
      name: string,
      parentId: string | null
    ): Promise<DocumentFolder> {
      return (await contract.createFolder({ params: { workspaceId }, body: { name, parentId } }))
        .folder
    },
    async renameFolder(folderId: string, name: string): Promise<DocumentFolder> {
      return (await contract.renameFolder({ params: { folderId }, body: { name } })).folder
    },
    /**
     * Moves a folder inside `parentId` of a workspace, or to its top with null; another workspace
     * takes the folders below it and every live document in them too, or nothing moves.
     */
    async moveFolder(
      folderId: string,
      workspaceId: string,
      parentId: string | null
    ): Promise<DocumentFolder> {
      return (await contract.moveFolder({ params: { folderId }, body: { workspaceId, parentId } }))
        .folder
    },
    /** Puts the folder, the folders below it, and their live documents in Trash, or none; answers how many documents went. */
    async trashFolder(folderId: string): Promise<number> {
      return (await contract.trashFolder({ params: { folderId } })).count
    },
    async deleteDocument(documentId: string): Promise<void> {
      await contract.remove({ params: { documentId } })
    },
    async getDocument(documentId: string): Promise<DocumentDownload> {
      return (await contract.download({ params: { documentId } })).document
    },
    /** What a document is, without its file; one nobody has saved yet has no revision. */
    async getDocumentSummary(documentId: string): Promise<DocumentSummary> {
      return (await contract.summary({ params: { documentId } })).document
    },
    async getDocumentAccess(documentId: string): Promise<DocumentAccess> {
      return (await contract.access({ params: { documentId } })).access
    },
    async getCollaborationTicket(documentId: string): Promise<CollaborationTicket> {
      return (await sharing.collaborationTicket({ params: { documentId } })).ticket
    },
    async createUpload(documentId: string, input: CreateUploadInput): Promise<CloudUpload> {
      return contract.createUpload({ params: { documentId }, body: input })
    },
    async commitUpload(uploadId: string, input: CommitUploadRequest): Promise<DocumentSummary> {
      return (await contract.commitUpload({ params: { uploadId }, body: input })).document
    }
  }
}
