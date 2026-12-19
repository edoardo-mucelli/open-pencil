import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'

import {
  commitImageUploadsSchema,
  commitUploadSchema,
  createDocumentSchema,
  createFolderSchema,
  createUploadSchema,
  documentAccessSchema,
  documentDownloadSchema,
  documentFolderSchema,
  documentImageLinkSchema,
  documentSummarySchema,
  folderTrashSchema,
  imageUploadOfferSchema,
  moveDocumentSchema,
  moveDocumentsSchema,
  moveFolderSchema,
  objectUploadSchema,
  renameFolderSchema,
  requestImageLinksSchema,
  requestImageUploadsSchema,
  sharedDocumentSchema,
  trashSchema,
  updateDocumentSchema,
  workspaceUsageSchema
} from '../documents'
import { DOCUMENT_ERRORS, FOLDER_ERRORS, MOVE_ERRORS } from './errors'
import {
  documentParamsSchema,
  folderParamsSchema,
  uploadParamsSchema,
  workspaceParamsSchema
} from './params'
import { at } from './route'

const route = oc.errors(DOCUMENT_ERRORS)

const documentResultSchema = v.object({ document: documentSummarySchema })
const folderResultSchema = v.object({ folder: documentFolderSchema })

/** Documents: listing and creating them, folders, Trash, downloads, uploads, and their images. */
export const documentsContract = {
  listShared: route
    .meta(openapi({ method: 'GET', path: '/shared-documents' }))
    .output(v.object({ documents: v.array(sharedDocumentSchema) })),
  listTrash: route.meta(openapi({ method: 'GET', path: '/trash' })).output(trashSchema),
  restore: route
    .meta(at('POST', '/trash/{documentId}/restore', { successStatus: 204 }))
    .input(v.object({ params: documentParamsSchema })),
  purge: route
    .meta(at('DELETE', '/trash/{documentId}', { successStatus: 204 }))
    .input(v.object({ params: documentParamsSchema })),
  list: route
    .meta(at('GET', '/workspaces/{workspaceId}/documents'))
    .input(v.object({ params: workspaceParamsSchema }))
    .output(v.object({ documents: v.array(documentSummarySchema) })),
  usage: route
    .meta(at('GET', '/workspaces/{workspaceId}/usage'))
    .input(v.object({ params: workspaceParamsSchema }))
    .output(v.object({ usage: workspaceUsageSchema })),
  create: route
    .meta(at('POST', '/workspaces/{workspaceId}/documents', { successStatus: 201 }))
    .input(v.object({ params: workspaceParamsSchema, body: createDocumentSchema }))
    .output(documentResultSchema),
  update: route
    .meta(at('PATCH', '/documents/{documentId}', { successStatus: 204 }))
    .input(v.object({ params: documentParamsSchema, body: updateDocumentSchema })),
  move: route
    .errors(MOVE_ERRORS)
    .meta(at('POST', '/documents/{documentId}/move'))
    .input(v.object({ params: documentParamsSchema, body: moveDocumentSchema }))
    .output(documentResultSchema),
  moveMany: route
    .errors(MOVE_ERRORS)
    .meta(at('POST', '/workspaces/{workspaceId}/documents/move'))
    .input(v.object({ params: workspaceParamsSchema, body: moveDocumentsSchema }))
    .output(v.object({ documents: v.array(documentSummarySchema) })),
  listFolders: route
    .meta(at('GET', '/workspaces/{workspaceId}/folders'))
    .input(v.object({ params: workspaceParamsSchema }))
    .output(v.object({ folders: v.array(documentFolderSchema) })),
  createFolder: route
    .errors(FOLDER_ERRORS)
    .meta(at('POST', '/workspaces/{workspaceId}/folders', { successStatus: 201 }))
    .input(v.object({ params: workspaceParamsSchema, body: createFolderSchema }))
    .output(folderResultSchema),
  renameFolder: route
    .errors(FOLDER_ERRORS)
    .meta(at('PATCH', '/folders/{folderId}'))
    .input(v.object({ params: folderParamsSchema, body: renameFolderSchema }))
    .output(folderResultSchema),
  moveFolder: route
    .errors(FOLDER_ERRORS)
    .meta(at('POST', '/folders/{folderId}/move'))
    .input(v.object({ params: folderParamsSchema, body: moveFolderSchema }))
    .output(folderResultSchema),
  trashFolder: route
    .errors(FOLDER_ERRORS)
    .meta(at('POST', '/folders/{folderId}/trash'))
    .input(v.object({ params: folderParamsSchema }))
    .output(folderTrashSchema),
  remove: route
    .meta(at('DELETE', '/documents/{documentId}', { successStatus: 204 }))
    .input(v.object({ params: documentParamsSchema })),
  access: route
    .meta(at('GET', '/documents/{documentId}/access'))
    .input(v.object({ params: documentParamsSchema }))
    .output(v.object({ access: documentAccessSchema })),
  summary: route
    .meta(at('GET', '/documents/{documentId}/summary'))
    .input(v.object({ params: documentParamsSchema }))
    .output(documentResultSchema),
  download: route
    .meta(at('GET', '/documents/{documentId}'))
    .input(v.object({ params: documentParamsSchema }))
    .output(v.object({ document: documentDownloadSchema })),
  createUpload: route
    .meta(at('POST', '/documents/{documentId}/uploads', { successStatus: 201 }))
    .input(v.object({ params: documentParamsSchema, body: createUploadSchema }))
    .output(v.object({ id: v.pipe(v.string(), v.uuid()), upload: objectUploadSchema })),
  commitUpload: route
    .meta(at('POST', '/uploads/{uploadId}/commit'))
    .input(v.object({ params: uploadParamsSchema, body: commitUploadSchema }))
    .output(documentResultSchema),
  requestImageUploads: route
    .meta(at('POST', '/documents/{documentId}/images', { successStatus: 201 }))
    .input(v.object({ params: documentParamsSchema, body: requestImageUploadsSchema }))
    .output(v.object({ uploads: v.array(imageUploadOfferSchema) })),
  commitImageUploads: route
    .meta(at('POST', '/documents/{documentId}/images/commit', { successStatus: 204 }))
    .input(v.object({ params: documentParamsSchema, body: commitImageUploadsSchema })),
  imageLinks: route
    .meta(at('POST', '/documents/{documentId}/images/links'))
    .input(v.object({ params: documentParamsSchema, body: requestImageLinksSchema }))
    .output(v.object({ images: v.array(documentImageLinkSchema) }))
}
