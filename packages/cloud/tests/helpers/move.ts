import { contractClient } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import type { WorkspaceRole } from '#cloud/contract'
import {
  CLOUD_FEATURE_KEYS,
  createBetterAuthAdapter,
  createCloudApp,
  createDefaultCloudPolicy,
  createStorageReconciliationService,
  EntitlementOpenFeatureProvider,
  parseCloudServerConfig,
  StaticEntitlementSource,
  staticEntitlementValues,
  type CloudActor
} from '#cloud/server'

export const baseConfig = {
  deployment: 'self-hosted',
  publicURL: 'http://localhost:8787',
  databaseURL: 'postgresql://test:test@localhost/test',
  authSecret: 'integration-test-secret-at-least-32-characters',
  s3Endpoint: 'http://localhost:9000',
  s3Region: 'us-east-1',
  s3Bucket: 'openpencil',
  s3AccessKeyId: 'openpencil',
  s3SecretAccessKey: 'openpencil-secret'
} as const

export const people = {
  alice: { userId: crypto.randomUUID(), email: 'alice@example.com', name: 'Alice' },
  bob: { userId: crypto.randomUUID(), email: 'bob@example.com', name: 'Bob' },
  carol: { userId: crypto.randomUUID(), email: 'carol@example.com', name: 'Carol' }
} satisfies Record<string, CloudActor>
export type Person = keyof typeof people

export const DAY_MS = 24 * 60 * 60_000
export const FIGURE_BYTES = 100
export const OCTETS = 'application/octet-stream'
export const MAXIMUM_BYTES = 1000

export type Image = { name: string; checksum: string; bytes: Uint8Array }

/** An image of `size` bytes, named and checksummed by its letter, as a save would name it. */
export function image(letter: string, size: number): Image {
  return {
    name: `image-${letter}`,
    checksum: `${letter.repeat(43)}=`,
    bytes: new Uint8Array(size).fill(letter.charCodeAt(0))
  }
}

export const photo = image('P', 300)
export const logo = image('L', 200)

export const pin = {
  pageId: '0:1',
  pageName: 'Page 1',
  nodeId: null,
  nodeName: null,
  offsetX: null,
  offsetY: null,
  x: 10,
  y: 20
}

/**
 * Alice administers two workspaces, Studio and Archive, which she owns; Bob and Carol join them
 * with the roles a test gives them. Each call acts as whoever `as` picked, Alice first.
 */
export async function moveApp(
  options: { maximumBytes?: number; communityWorkspaceId?: string } = {}
) {
  let actor: CloudActor = people.alice
  const runtime = await createCloudTestDatabase()
  const objects = createMemoryObjectStore()
  const writes: string[] = []
  const write = objects.store.write.bind(objects.store)
  objects.store.write = async (input) => {
    writes.push(input.key)
    await write(input)
  }
  const policy = createDefaultCloudPolicy(
    new EntitlementOpenFeatureProvider(
      new StaticEntitlementSource({
        ...staticEntitlementValues({
          collaboration: { enabled: true },
          ...(options.maximumBytes === undefined
            ? {}
            : { storage: { maximumBytes: options.maximumBytes } })
        }),
        [CLOUD_FEATURE_KEYS.links]: true,
        [CLOUD_FEATURE_KEYS.guestView]: true
      })
    )
  )
  const config = parseCloudServerConfig({
    ...baseConfig,
    ...(options.communityWorkspaceId
      ? { community: { workspaceId: options.communityWorkspaceId } }
      : {})
  })
  const app = createCloudApp({
    config,
    database: runtime.database,
    auth: createBetterAuthAdapter(config, runtime.database),
    objects: objects.store,
    policy,
    resolveSession: async () => actor
  })
  const api = contractClient(app)
  await runtime.database
    .insertInto('user')
    .values(
      Object.values(people).map((person) => ({
        id: person.userId,
        name: person.name,
        email: person.email,
        emailVerified: true
      }))
    )
    .execute()
  const studio = (await api.workspaces.create({ body: { name: 'Studio', slug: 'studio' } }))
    .workspace.id
  const archive = (await api.workspaces.create({ body: { name: 'Archive', slug: 'archive' } }))
    .workspace.id
  const saver = { api, database: runtime.database, objects: objects.store }
  let figures = 0

  async function join(person: Person, workspaceId: string, role: WorkspaceRole) {
    await runtime.database
      .insertInto('workspaceMember')
      .values({ workspaceId, userId: people[person].userId, role })
      .execute()
  }

  async function create(name: string, workspaceId = studio): Promise<string> {
    return (await api.documents.create({ params: { workspaceId }, body: { name } })).document.id
  }

  /** Uploads the images the workspace lacks, with the bytes the store keeps for them. */
  async function uploadImages(documentId: string, images: Image[]) {
    if (images.length === 0) return
    const offers = await api.documents.requestImageUploads({
      params: { documentId },
      body: {
        images: images.map(({ checksum, bytes }) => ({ checksum, byteSize: bytes.byteLength }))
      }
    })
    const uploads = []
    for (const offer of offers.uploads) {
      const row = await runtime.database
        .selectFrom('upload')
        .select('objectKey')
        .where('id', '=', offer.uploadId)
        .executeTakeFirstOrThrow()
      const held = images.find((candidate) => candidate.checksum === offer.checksum)
      if (!held) throw new Error('An offer for an image nobody asked for')
      await objects.store.write({
        key: row.objectKey,
        bytes: held.bytes,
        checksum: held.checksum,
        contentType: OCTETS
      })
      uploads.push({ uploadId: offer.uploadId, checksum: offer.checksum })
    }
    if (uploads.length > 0) {
      await api.documents.commitImageUploads({ params: { documentId }, body: { uploads } })
    }
  }

  /** Saves the document with `images`, as the editor does: its images first, then its file. */
  async function save(documentId: string, images: Image[] = []): Promise<string> {
    await uploadImages(documentId, images)
    figures++
    const checksum = `${String.fromCharCode(96 + figures).repeat(43)}=`
    const base = (await api.documents.summary({ params: { documentId } })).document
      .currentRevisionId
    const upload = await api.documents.createUpload({
      params: { documentId },
      body: { baseRevisionId: base, byteSize: FIGURE_BYTES, checksum, contentType: OCTETS }
    })
    const row = await runtime.database
      .selectFrom('upload')
      .select('objectKey')
      .where('id', '=', upload.id)
      .executeTakeFirstOrThrow()
    await objects.store.write({
      key: row.objectKey,
      bytes: new Uint8Array(FIGURE_BYTES),
      checksum,
      contentType: OCTETS
    })
    const committed = await api.documents.commitUpload({
      params: { uploadId: upload.id },
      body: { checksum, images: images.map(({ name, checksum }) => ({ name, checksum })) }
    })
    if (!committed.document.currentRevisionId) throw new Error('The save left no revision')
    return committed.document.currentRevisionId
  }

  function move(documentId: string, workspaceId: string, folderId: string | null = null) {
    return api.documents.move({ params: { documentId }, body: { workspaceId, folderId } })
  }

  /** Makes a folder of the workspace, inside `parentId` or at its top. */
  async function folder(
    name: string,
    parentId: string | null = null,
    workspaceId = studio
  ): Promise<string> {
    return (await api.documents.createFolder({ params: { workspaceId }, body: { name, parentId } }))
      .folder.id
  }

  /** Where a document is: its workspace, its folder, and whether it is in Trash. */
  async function place(documentId: string) {
    const row = await runtime.database
      .selectFrom('document')
      .select(['workspaceId', 'folderId', 'deletedAt', 'collaborationEpoch'])
      .where('id', '=', documentId)
      .executeTakeFirstOrThrow()
    return {
      workspaceId: row.workspaceId,
      folderId: row.folderId,
      trashed: row.deletedAt !== null,
      epoch: row.collaborationEpoch
    }
  }

  /** The workspace's folders as rows, those in Trash too, by ID. */
  async function folderRows(workspaceId: string) {
    return Object.fromEntries(
      (
        await runtime.database
          .selectFrom('documentFolder')
          .select(['id', 'parentId', 'name', 'deletedAt'])
          .where('workspaceId', '=', workspaceId)
          .execute()
      ).map((row) => [row.id, { ...row, trashed: row.deletedAt !== null }])
    )
  }

  async function home(documentId: string): Promise<string> {
    return (
      await runtime.database
        .selectFrom('document')
        .select('workspaceId')
        .where('id', '=', documentId)
        .executeTakeFirstOrThrow()
    ).workspaceId
  }

  /** The workspace's image rows by checksum, with the file each names. */
  async function imageRows(workspaceId: string) {
    return Object.fromEntries(
      (
        await runtime.database
          .selectFrom('workspaceImage')
          .innerJoin('storageObject', 'storageObject.id', 'workspaceImage.storageObjectId')
          .select([
            'workspaceImage.checksum',
            'workspaceImage.storageObjectId',
            'storageObject.objectKey'
          ])
          .where('workspaceImage.workspaceId', '=', workspaceId)
          .execute()
      ).map((row) => [row.checksum, row])
    )
  }

  /** What each workspace's usage records, and what reconciling would correct. */
  async function usage() {
    const recorded = Object.fromEntries(
      (
        await runtime.database
          .selectFrom('workspaceStorageUsage')
          .select(['workspaceId', 'committedBytes'])
          .execute()
      ).map((row) => [row.workspaceId, Number(row.committedBytes)])
    )
    const corrections = (
      await createStorageReconciliationService(runtime.database).reconcile({ dryRun: true })
    ).filter((result) => result.corrected)
    return { studio: recorded[studio] ?? 0, archive: recorded[archive] ?? 0, corrections }
  }

  /** The URLs the document's download gives for its images, by checksum. */
  async function imageURLs(documentId: string) {
    const { document } = await api.documents.download({ params: { documentId } })
    return Object.fromEntries(document.images.map((entry) => [entry.checksum, entry.download.url]))
  }

  return {
    runtime,
    objects,
    writes,
    config,
    api,
    studio,
    archive,
    saver,
    as(person: Person) {
      actor = people[person]
    },
    join,
    create,
    save,
    move,
    folder,
    place,
    folderRows,
    home,
    imageRows,
    usage,
    imageURLs,
    uploadImages,
    app
  }
}
