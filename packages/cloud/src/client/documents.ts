import type {
  CloudUserProfile,
  CollaborationTicket,
  CommitUploadRequest,
  CreateDocumentRequest,
  CreateUploadInput,
  DocumentAccess,
  DocumentDownload,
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
    /** Renames a document, which may move it to another folder: its name starts with the folders. */
    async renameDocument(documentId: string, name: string): Promise<void> {
      await contract.update({ params: { documentId }, body: { name } })
    },
    /**
     * Moves a document to another workspace the person may create in, keeping its history and
     * shares, and with `name` gives it that name there; with the workspace it is in already, `name`
     * moves it to another folder.
     */
    async moveDocument(
      documentId: string,
      workspaceId: string,
      options: { name?: string } = {}
    ): Promise<DocumentSummary> {
      return (
        await contract.move({ params: { documentId }, body: { workspaceId, name: options.name } })
      ).document
    },
    /** Renames the last folder of `path` in every document name under it; answers how many changed. */
    async renameFolder(workspaceId: string, path: string[], name: string): Promise<number> {
      return (await contract.renameFolder({ params: { workspaceId }, body: { path, name } })).count
    },
    /**
     * Moves the folder at `path` into the folder `to` (the top level when empty), in every
     * document name under it; answers how many changed.
     */
    async moveFolder(workspaceId: string, path: string[], to: string[]): Promise<number> {
      return (await contract.moveFolder({ params: { workspaceId }, body: { path, to } })).count
    },
    /** Puts every live document under the folder in Trash, or none; answers how many went. */
    async trashFolder(workspaceId: string, path: string[]): Promise<number> {
      return (await contract.trashFolder({ params: { workspaceId }, body: { path } })).count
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
