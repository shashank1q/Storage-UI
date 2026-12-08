import { METADATA_ROOT_PATH } from '../lib/constants'
import {
  clearPendingChunks,
  clearWorkspace,
  deletePendingChunk,
  getPendingChunk,
  loadWorkspace,
  putPendingChunk,
  saveWorkspace,
  type WorkspacePersist,
} from '../lib/db'
import { createFileId, createFolderId, chunkFileName } from '../lib/ids'
import { calculateChunkCount, splitFile } from '../lib/chunking'
import { sha256Blob } from '../lib/crypto'
import { emptyRoot, type FileShareStorage } from '../github/storage'
import { GitHubError, sanitizeErrorMessage } from '../github/errors'
import type { MetaStore } from './metaCache'
import { ChunkCache } from './chunkCache'
import type { ChunkReadOptions } from './preview'
import { createUploadThumbnail } from './thumbnails'
import {
  CHUNK_SIZE,
  THUMBNAIL_NAME,
  type FileMeta,
  type FolderMeta,
  type RootIndex,
  type UploadItem,
} from '../types'

const FETCH_CONCURRENCY = 6
/**
 * Blob uploads in flight at once. GitHub prefers serial writes; 4 is enough to
 * cut a large save's wait without flooding the 900-points-per-minute limit
 * (each blob POST costs 5 points). A slow-down response pauses every upload.
 */
export const UPLOAD_CONCURRENCY = 4
const FOLDERS_PREFIX = '.fileshare/folders/'
const FILES_PREFIX = '.fileshare/files/'

function now(): string {
  return new Date().toISOString()
}

function chunkKey(fileId: string, chunkName: string): string {
  return `${fileId}/${chunkName}`
}

function normalizeRoot(root: RootIndex): RootIndex {
  return {
    ...root,
    folder_ids: Array.isArray(root.folder_ids) ? [...root.folder_ids] : [],
    file_ids: Array.isArray(root.file_ids) ? [...root.file_ids] : [],
  }
}

function normalizeFolder(folder: FolderMeta): FolderMeta {
  return {
    ...folder,
    folder_ids: Array.isArray(folder.folder_ids) ? [...folder.folder_ids] : [],
    file_ids: Array.isArray(folder.file_ids) ? [...folder.file_ids] : [],
  }
}

function idFromPath(path: string, prefix: string): string {
  return path.slice(prefix.length, -'.json'.length)
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  let stop = false
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!stop && next < items.length) {
      const index = next++
      try {
        results[index] = await fn(items[index]!)
      } catch (error) {
        stop = true
        throw error
      }
    }
  })
  await Promise.all(workers)
  return results
}

export type SyncResult = 'unchanged' | 'changed'

export class Workspace {
  root: RootIndex
  /** Head commit the local state is based on; the next save is committed on top of it. */
  baseSha: string | null
  folders = new Map<string, FolderMeta>()
  files = new Map<string, FileMeta>()
  dirtyMetaPaths = new Set<string>()
  deletedPaths = new Set<string>()
  pendingChunkKeys = new Set<string>()
  uploadedBlobShas = new Map<string, string>()
  dirty = false
  /** Builds the small preview saved with each uploaded image/video. Replaceable in tests. */
  makeThumbnail: (file: File) => Promise<Blob | null> = createUploadThumbnail

  private storage: FileShareStorage
  private cache: MetaStore
  private loading = new Map<string, Promise<unknown>>()
  private persistTimer: ReturnType<typeof setTimeout> | null = null
  private persistChain: Promise<unknown> = Promise.resolve()
  /** Recently downloaded chunks (16 MiB at most), shared by preview and download. */
  private chunkCache = new ChunkCache()

  private constructor(
    storage: FileShareStorage,
    cache: MetaStore,
    root: RootIndex,
    baseSha: string | null,
  ) {
    this.storage = storage
    this.cache = cache
    this.root = normalizeRoot(root)
    this.baseSha = baseSha
  }

  /** In-memory workspace for unit tests (skips IndexedDB restore and remote sync). */
  static createTest(
    storage: FileShareStorage,
    root: RootIndex,
    cache: MetaStore,
    baseSha: string | null = 'base',
  ): Workspace {
    return new Workspace(storage, cache, root, baseSha)
  }

  static async open(storage: FileShareStorage, cache: MetaStore): Promise<Workspace> {
    const persisted = await loadWorkspace()
    if (persisted?.dirty && persisted.scope === cache.scope) {
      const ws = new Workspace(storage, cache, persisted.root, persisted.baseSha ?? null)
      for (const [id, folder] of Object.entries(persisted.folders)) {
        ws.folders.set(id, folder)
      }
      for (const [id, file] of Object.entries(persisted.files)) {
        ws.files.set(id, file)
      }
      ws.dirtyMetaPaths = new Set(persisted.dirtyMetaPaths)
      ws.deletedPaths = new Set(persisted.deletedPaths)
      ws.pendingChunkKeys = new Set(persisted.pendingChunkKeys)
      ws.uploadedBlobShas = new Map(Object.entries(persisted.uploadedBlobShas ?? {}))
      ws.dirty = true
      if (ws.baseSha) storage.setHeadSha(ws.baseSha)
      return ws
    }

    if (persisted) {
      await clearWorkspace()
      await clearPendingChunks()
    }

    const ws = new Workspace(storage, cache, emptyRoot(), null)
    await ws.syncWithRemote()
    return ws
  }

  /**
   * One ref lookup decides everything: same head as the cache → reuse cached
   * metadata with no further requests; different head → drop the cache and
   * read root.json at the new head.
   */
  async syncWithRemote(force = false): Promise<SyncResult> {
    const head = await this.storage.getHeadSha(force)

    if (head === null) {
      this.root = normalizeRoot(await this.storage.bootstrapEmptyRepo())
      this.baseSha = this.storage.headSha
      this.resetMemory()
      await this.cache.clear()
      if (this.baseSha) await this.cache.setHead(this.baseSha)
      await this.cache.set('root', this.root)
      return 'changed'
    }

    if (head === this.baseSha) return 'unchanged'

    const cachedHead = await this.cache.getHead()
    if (cachedHead === head) {
      const cachedRoot = await this.cache.get<RootIndex>('root')
      if (cachedRoot) {
        this.root = normalizeRoot(cachedRoot)
        this.baseSha = head
        this.resetMemory()
        return 'changed'
      }
    } else {
      await this.cache.clear()
    }

    this.resetMemory()
    let root: RootIndex
    try {
      root = await this.storage.getRoot()
    } catch (error) {
      if (!(error instanceof GitHubError && error.status === 404)) throw error
      root = emptyRoot()
      await this.storage.commit(
        'Initialize FileShare storage',
        { texts: [{ path: METADATA_ROOT_PATH, content: JSON.stringify(root, null, 2) }] },
        head,
      )
    }

    this.root = normalizeRoot(root)
    this.baseSha = this.storage.headSha
    if (this.baseSha) await this.cache.setHead(this.baseSha)
    await this.cache.set('root', this.root)
    return 'changed'
  }

  private resetMemory() {
    this.folders.clear()
    this.files.clear()
    this.loading.clear()
  }

  get changeCount(): number {
    return this.dirtyMetaPaths.size + this.deletedPaths.size + this.pendingChunkKeys.size
  }

  private markDirtyMeta(path: string) {
    this.dirtyMetaPaths.add(path)
    this.deletedPaths.delete(path)
    this.dirty = true
    this.schedulePersist()
  }

  private markDeleted(path: string) {
    this.deletedPaths.add(path)
    this.dirtyMetaPaths.delete(path)
    this.dirty = true
    this.schedulePersist()
  }

  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer)
    this.persistTimer = setTimeout(() => {
      void this.persist()
    }, 200)
  }

  /** One persist at a time, so parallel uploads cannot overwrite each other's saved SHAs. */
  private rememberBlob(key: string, sha: string): Promise<void> {
    this.uploadedBlobShas.set(key, sha)
    const run = this.persistChain.then(() => this.persist())
    this.persistChain = run.catch(() => {})
    return run
  }

  async persist(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer)
      this.persistTimer = null
    }
    const data: WorkspacePersist = {
      scope: this.cache.scope,
      baseSha: this.baseSha,
      uploadedBlobShas: Object.fromEntries(this.uploadedBlobShas),
      root: this.root,
      folders: Object.fromEntries(this.folders),
      files: Object.fromEntries(this.files),
      dirtyMetaPaths: [...this.dirtyMetaPaths],
      deletedPaths: [...this.deletedPaths],
      pendingChunkKeys: [...this.pendingChunkKeys],
      dirty: this.dirty,
      updated_at: now(),
    }
    await saveWorkspace(data)
  }

  /** Memory → IndexedDB cache → GitHub, with concurrent loads of the same key shared. */
  private loadOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.loading.get(key)
    if (existing) return existing as Promise<T>
    const promise = load().finally(() => this.loading.delete(key))
    this.loading.set(key, promise)
    return promise
  }

  async getFolder(id: string): Promise<FolderMeta> {
    const local = this.folders.get(id)
    if (local) return local
    if (this.deletedPaths.has(this.storage.folderPath(id))) {
      throw new Error('Folder was deleted locally')
    }
    return this.loadOnce(`folder:${id}`, async () => {
      const cached = await this.cache.get<FolderMeta>(`folder:${id}`)
      const folder = normalizeFolder(cached ?? (await this.storage.getFolder(id)))
      if (!cached) await this.cache.set(`folder:${id}`, folder)
      if (!this.folders.has(id)) this.folders.set(id, folder)
      return this.folders.get(id)!
    })
  }

  async getFile(id: string): Promise<FileMeta> {
    const local = this.files.get(id)
    if (local) return local
    if (this.deletedPaths.has(this.storage.fileMetaPath(id))) {
      throw new Error('File was deleted locally')
    }
    return this.loadOnce(`file:${id}`, async () => {
      const cached = await this.cache.get<FileMeta>(`file:${id}`)
      const file = cached ?? (await this.storage.getFile(id))
      if (!cached) await this.cache.set(`file:${id}`, file)
      if (!this.files.has(id)) this.files.set(id, file)
      return this.files.get(id)!
    })
  }

  getRoot(): RootIndex {
    return this.root
  }

  async listChildren(folderId: string | null): Promise<{
    folders: FolderMeta[]
    files: FileMeta[]
  }> {
    const parent = folderId === null ? this.root : await this.getFolder(folderId)

    const [folders, files] = await Promise.all([
      mapLimit([...parent.folder_ids], FETCH_CONCURRENCY, (id) =>
        this.getFolder(id).catch(() => null),
      ),
      mapLimit([...parent.file_ids], FETCH_CONCURRENCY, (id) =>
        this.getFile(id).catch(() => null),
      ),
    ])

    return {
      folders: folders.filter((f): f is FolderMeta => f !== null),
      files: files.filter((f): f is FileMeta => f !== null),
    }
  }

  async buildBreadcrumbs(
    folderId: string | null,
  ): Promise<Array<{ id: string | null; name: string }>> {
    const crumbs: Array<{ id: string | null; name: string }> = [
      { id: null, name: 'My Drive' },
    ]
    if (!folderId) return crumbs
    const chain: FolderMeta[] = []
    let cursor: string | null = folderId
    while (cursor) {
      const folder = await this.getFolder(cursor)
      chain.unshift(folder)
      cursor = folder.parent_id
    }
    for (const f of chain) crumbs.push({ id: f.id, name: f.name })
    return crumbs
  }

  async createFolder(name: string, parentId: string | null): Promise<FolderMeta> {
    const id = createFolderId()
    const folder: FolderMeta = {
      id,
      name: name.trim(),
      parent_id: parentId,
      folder_ids: [],
      file_ids: [],
      created_at: now(),
      updated_at: now(),
    }

    if (parentId === null) {
      this.root = {
        ...this.root,
        folder_ids: [...this.root.folder_ids, id],
        updated_at: now(),
      }
      this.markDirtyMeta(METADATA_ROOT_PATH)
    } else {
      const parent = await this.getFolder(parentId)
      this.folders.set(parentId, {
        ...parent,
        folder_ids: [...parent.folder_ids, id],
        updated_at: now(),
      })
      this.markDirtyMeta(this.storage.folderPath(parentId))
    }

    this.folders.set(id, folder)
    this.markDirtyMeta(this.storage.folderPath(id))
    return folder
  }

  async renameFolder(folderId: string, newName: string): Promise<FolderMeta> {
    const folder = await this.getFolder(folderId)
    const updated = { ...folder, name: newName.trim(), updated_at: now() }
    this.folders.set(folderId, updated)
    this.markDirtyMeta(this.storage.folderPath(folderId))
    return updated
  }

  async renameFile(fileId: string, newName: string): Promise<FileMeta> {
    const file = await this.getFile(fileId)
    const updated = {
      ...file,
      name: newName.trim(),
      original_name: newName.trim(),
      updated_at: now(),
    }
    this.files.set(fileId, updated)
    this.markDirtyMeta(this.storage.fileMetaPath(fileId))
    return updated
  }

  async moveFolder(folderId: string, newParentId: string | null): Promise<FolderMeta> {
    const folder = await this.getFolder(folderId)
    if (folder.parent_id === newParentId) return folder
    if (newParentId === folderId) throw new Error('Cannot move a folder into itself.')

    if (newParentId) {
      let cursor: string | null = newParentId
      while (cursor) {
        if (cursor === folderId) {
          throw new Error('Cannot move a folder into its descendant.')
        }
        const f = await this.getFolder(cursor)
        cursor = f.parent_id
      }
    }

    await this.detachFolder(folderId, folder.parent_id)

    if (newParentId === null) {
      this.root = {
        ...this.root,
        folder_ids: [...this.root.folder_ids, folderId],
        updated_at: now(),
      }
      this.markDirtyMeta(METADATA_ROOT_PATH)
    } else {
      const parent = await this.getFolder(newParentId)
      this.folders.set(newParentId, {
        ...parent,
        folder_ids: [...parent.folder_ids, folderId],
        updated_at: now(),
      })
      this.markDirtyMeta(this.storage.folderPath(newParentId))
    }

    const updated = { ...folder, parent_id: newParentId, updated_at: now() }
    this.folders.set(folderId, updated)
    this.markDirtyMeta(this.storage.folderPath(folderId))
    return updated
  }

  async moveFile(fileId: string, newFolderId: string | null): Promise<FileMeta> {
    const file = await this.getFile(fileId)
    if (file.folder_id === newFolderId) return file
    if (newFolderId) await this.getFolder(newFolderId)

    await this.detachFile(fileId, file.folder_id)

    if (newFolderId === null) {
      this.root = {
        ...this.root,
        file_ids: [...this.root.file_ids, fileId],
        updated_at: now(),
      }
      this.markDirtyMeta(METADATA_ROOT_PATH)
    } else {
      const folder = await this.getFolder(newFolderId)
      this.folders.set(newFolderId, {
        ...folder,
        file_ids: [...folder.file_ids, fileId],
        updated_at: now(),
      })
      this.markDirtyMeta(this.storage.folderPath(newFolderId))
    }

    const updated = { ...file, folder_id: newFolderId, updated_at: now() }
    this.files.set(fileId, updated)
    this.markDirtyMeta(this.storage.fileMetaPath(fileId))
    return updated
  }

  private async detachFolder(folderId: string, parentId: string | null) {
    if (parentId === null) {
      this.root = {
        ...this.root,
        folder_ids: this.root.folder_ids.filter((id) => id !== folderId),
        updated_at: now(),
      }
      this.markDirtyMeta(METADATA_ROOT_PATH)
    } else {
      const parent = await this.getFolder(parentId)
      this.folders.set(parentId, {
        ...parent,
        folder_ids: parent.folder_ids.filter((id) => id !== folderId),
        updated_at: now(),
      })
      this.markDirtyMeta(this.storage.folderPath(parentId))
    }
  }

  private async detachFile(fileId: string, folderId: string | null) {
    if (folderId === null) {
      this.root = {
        ...this.root,
        file_ids: this.root.file_ids.filter((id) => id !== fileId),
        updated_at: now(),
      }
      this.markDirtyMeta(METADATA_ROOT_PATH)
    } else {
      const folder = await this.getFolder(folderId)
      this.folders.set(folderId, {
        ...folder,
        file_ids: folder.file_ids.filter((id) => id !== fileId),
        updated_at: now(),
      })
      this.markDirtyMeta(this.storage.folderPath(folderId))
    }
  }

  async deleteFolder(folderId: string): Promise<void> {
    const folder = await this.getFolder(folderId)
    await this.walkDeleteFolder(folderId)
    await this.detachFolder(folderId, folder.parent_id)
  }

  private async walkDeleteFolder(folderId: string): Promise<void> {
    const folder = await this.getFolder(folderId)
    for (const childId of [...folder.folder_ids]) {
      await this.walkDeleteFolder(childId)
    }
    for (const fileId of [...folder.file_ids]) {
      await this.deleteFileData(fileId)
    }
    this.folders.delete(folderId)
    this.markDeleted(this.storage.folderPath(folderId))
  }

  async deleteFile(fileId: string): Promise<void> {
    const file = await this.getFile(fileId)
    await this.deleteFileData(fileId)
    await this.detachFile(fileId, file.folder_id)
  }

  private async deleteFileData(fileId: string): Promise<void> {
    const file = await this.getFile(fileId)
    const isNew = file.chunks.some((chunk) =>
      this.pendingChunkKeys.has(chunkKey(fileId, chunk)),
    )
    this.chunkCache.deletePrefix(`${fileId}/`)
    const stored = file.thumbnail ? [...file.chunks, file.thumbnail] : file.chunks
    for (const chunk of stored) {
      const key = chunkKey(fileId, chunk)
      if (this.pendingChunkKeys.has(key)) {
        this.pendingChunkKeys.delete(key)
        this.uploadedBlobShas.delete(key)
        await deletePendingChunk(key)
      } else {
        this.markDeleted(this.storage.chunkPath(fileId, chunk))
      }
    }
    const metaPath = this.storage.fileMetaPath(fileId)
    if (isNew) {
      // Never reached GitHub: drop it instead of recording a delete.
      this.dirtyMetaPaths.delete(metaPath)
    } else {
      this.markDeleted(metaPath)
    }
    this.files.delete(fileId)
    this.dirty = this.changeCount > 0 || this.dirty
    this.schedulePersist()
  }

  async stageUpload(
    item: UploadItem,
    onProgress: (item: UploadItem) => void,
    signal?: AbortSignal,
  ): Promise<FileMeta> {
    try {
      return await this.stageUploadInner(item, onProgress, signal)
    } catch (error) {
      const staged = item.file ? splitFile(item.file, CHUNK_SIZE).map((c) => c.name) : []
      for (const name of [...staged, THUMBNAIL_NAME]) {
        const key = chunkKey(item.fileId, name)
        if (this.pendingChunkKeys.delete(key)) await deletePendingChunk(key)
      }
      Object.assign(item, {
        status: signal?.aborted ? 'cancelled' : 'failed',
        error: signal?.aborted ? 'Upload cancelled' : sanitizeErrorMessage(error),
      })
      onProgress({ ...item })
      throw error
    }
  }

  private async stageUploadInner(
    item: UploadItem,
    onProgress: (item: UploadItem) => void,
    signal?: AbortSignal,
  ): Promise<FileMeta> {
    const update = (patch: Partial<UploadItem>) => {
      Object.assign(item, patch)
      onProgress({ ...item })
    }

    if (signal?.aborted) throw new Error('Upload cancelled')
    update({ status: 'hashing', progress: 2 })
    const checksum = item.checksum ?? (await sha256Blob(item.file))
    update({ checksum, status: 'chunking', progress: 5 })

    const chunks = splitFile(item.file, CHUNK_SIZE)
    update({ totalChunks: chunks.length, status: 'uploading', progress: 8 })

    for (let i = 0; i < chunks.length; i++) {
      if (signal?.aborted) throw new Error('Upload cancelled')
      const chunk = chunks[i]!
      const key = chunkKey(item.fileId, chunk.name)
      await putPendingChunk(key, await chunk.blob.arrayBuffer())
      this.pendingChunkKeys.add(key)
      update({
        completedChunks: i + 1,
        progress: Math.round(((i + 1) / chunks.length) * 90),
      })
    }

    if (signal?.aborted) throw new Error('Upload cancelled')

    // A ~160 px preview, saved with the file so the list never has to download the original.
    let thumbnail: string | undefined
    const thumb = await this.makeThumbnail(item.file).catch(() => null)
    if (thumb) {
      const key = chunkKey(item.fileId, THUMBNAIL_NAME)
      await putPendingChunk(key, await thumb.arrayBuffer())
      this.pendingChunkKeys.add(key)
      thumbnail = THUMBNAIL_NAME
    }

    if (signal?.aborted) throw new Error('Upload cancelled')
    update({ status: 'finalizing', progress: 94 })

    const fileMeta: FileMeta = {
      id: item.fileId,
      name: item.name,
      original_name: item.name,
      mime_type: item.mimeType,
      size: item.size,
      folder_id: item.folderId,
      total_chunks: chunks.length,
      chunk_size: CHUNK_SIZE,
      chunks: chunks.map((c) => c.name),
      ...(thumbnail ? { thumbnail } : {}),
      checksum,
      created_at: now(),
      updated_at: now(),
    }

    if (item.folderId === null) {
      this.root = {
        ...this.root,
        file_ids: [...this.root.file_ids, item.fileId],
        updated_at: now(),
      }
      this.markDirtyMeta(METADATA_ROOT_PATH)
    } else {
      const folder = await this.getFolder(item.folderId)
      this.folders.set(item.folderId, {
        ...folder,
        file_ids: [...folder.file_ids, item.fileId],
        updated_at: now(),
      })
      this.markDirtyMeta(this.storage.folderPath(item.folderId))
    }

    this.files.set(item.fileId, fileMeta)
    this.markDirtyMeta(this.storage.fileMetaPath(item.fileId))

    update({ status: 'completed', progress: 100, completedChunks: chunks.length })
    await this.persist()
    return fileMeta
  }

  async getChunkData(
    fileId: string,
    chunkName: string,
    options?: ChunkReadOptions,
  ): Promise<ArrayBuffer> {
    const key = chunkKey(fileId, chunkName)
    if (this.pendingChunkKeys.has(key)) {
      const data = await getPendingChunk(key)
      if (!data) throw new Error('Staged chunk missing')
      options?.onProgress?.(data.byteLength)
      return data
    }

    const useCache = !options?.noCache
    if (useCache) {
      const cached = this.chunkCache.get(key)
      if (cached) {
        options?.signal?.throwIfAborted()
        options?.onProgress?.(cached.byteLength)
        return cached
      }
    }
    const data = await this.storage.downloadChunk(fileId, chunkName, options)
    if (useCache) this.chunkCache.set(key, data)
    return data
  }

  async listAllFolders(): Promise<FolderMeta[]> {
    const result: FolderMeta[] = []
    const seen = new Set<string>()
    let level = [...this.root.folder_ids]

    while (level.length) {
      const fresh = level.filter((id) => !seen.has(id))
      fresh.forEach((id) => seen.add(id))
      const folders = await mapLimit(fresh, FETCH_CONCURRENCY, (id) =>
        this.getFolder(id).catch(() => null),
      )
      const next: string[] = []
      for (const folder of folders) {
        if (!folder) continue
        result.push(folder)
        next.push(...folder.folder_ids)
      }
      level = next
    }
    return result
  }

  private metaContent(path: string): string | null {
    if (path === METADATA_ROOT_PATH) return JSON.stringify(this.root, null, 2)
    if (path.startsWith(FOLDERS_PREFIX)) {
      const folder = this.folders.get(idFromPath(path, FOLDERS_PREFIX))
      return folder ? JSON.stringify(folder, null, 2) : null
    }
    if (path.startsWith(FILES_PREFIX)) {
      const file = this.files.get(idFromPath(path, FILES_PREFIX))
      return file ? JSON.stringify(file, null, 2) : null
    }
    return null
  }

  /**
   * Push all local changes as a single GitHub commit. Requests made:
   * one blob per staged chunk (reused on retry), then tree + commit + ref update.
   * Metadata travels inline in the tree request.
   */
  async saveToGitHub(
    onProgress?: (message: string, percent: number) => void,
  ): Promise<void> {
    if (!this.dirty) return

    const pending = [...this.pendingChunkKeys]
    let uploaded = 0
    const report = () =>
      onProgress?.(
        `Uploading file data (${uploaded}/${pending.length})`,
        Math.round((uploaded / Math.max(pending.length, 1)) * 85),
      )
    report()

    const blobs = await mapLimit(pending, UPLOAD_CONCURRENCY, async (key) => {
      let sha = this.uploadedBlobShas.get(key)
      if (!sha) {
        const data = await getPendingChunk(key)
        if (!data) throw new Error('A staged file chunk is missing. Re-upload the file.')
        sha = await this.storage.createBlobFromArrayBuffer(data)
        await this.rememberBlob(key, sha)
      }
      uploaded++
      report()
      const [fileId, chunkName] = key.split('/')
      return { path: this.storage.chunkPath(fileId!, chunkName!), sha }
    })

    const texts: Array<{ path: string; content: string }> = []
    for (const path of this.dirtyMetaPaths) {
      const content = this.metaContent(path)
      if (content) texts.push({ path, content })
    }
    const deletes = [...this.deletedPaths]

    onProgress?.('Creating commit', 92)
    const parts: string[] = []
    if (blobs.length) parts.push(`${blobs.length} chunk${blobs.length === 1 ? '' : 's'}`)
    if (texts.length) parts.push(`${texts.length} metadata`)
    if (deletes.length) parts.push(`${deletes.length} deleted`)
    const newSha = await this.storage.commit(
      `FileShare save: ${parts.join(', ') || 'sync'}`,
      { blobs, texts, deletes },
      this.baseSha,
    )

    this.baseSha = newSha
    await this.cache.setHead(newSha)
    await this.cache.set('root', this.root)
    for (const path of this.dirtyMetaPaths) {
      if (path.startsWith(FOLDERS_PREFIX)) {
        const id = idFromPath(path, FOLDERS_PREFIX)
        const folder = this.folders.get(id)
        if (folder) await this.cache.set(`folder:${id}`, folder)
      } else if (path.startsWith(FILES_PREFIX)) {
        const id = idFromPath(path, FILES_PREFIX)
        const file = this.files.get(id)
        if (file) await this.cache.set(`file:${id}`, file)
      }
    }
    for (const path of deletes) {
      if (path.startsWith(FOLDERS_PREFIX)) {
        await this.cache.delete(`folder:${idFromPath(path, FOLDERS_PREFIX)}`)
      } else if (path.startsWith(FILES_PREFIX)) {
        await this.cache.delete(`file:${idFromPath(path, FILES_PREFIX)}`)
      }
    }

    for (const key of pending) await deletePendingChunk(key)
    this.pendingChunkKeys.clear()
    this.uploadedBlobShas.clear()
    this.dirtyMetaPaths.clear()
    this.deletedPaths.clear()
    this.dirty = false
    if (this.persistTimer) clearTimeout(this.persistTimer)
    await clearWorkspace()
    onProgress?.('Saved', 100)
  }

  /** Revert to the last saved state. Served from the cache, so usually no requests. */
  async discardLocalChanges(): Promise<void> {
    if (this.persistTimer) clearTimeout(this.persistTimer)
    await clearPendingChunks()
    await clearWorkspace()
    this.dirtyMetaPaths.clear()
    this.deletedPaths.clear()
    this.pendingChunkKeys.clear()
    this.uploadedBlobShas.clear()
    this.dirty = false
    this.resetMemory()

    const cachedRoot =
      (await this.cache.getHead()) === this.baseSha
        ? await this.cache.get<RootIndex>('root')
        : null
    if (cachedRoot) {
      this.root = normalizeRoot(cachedRoot)
    } else {
      this.baseSha = null
      await this.syncWithRemote(true)
    }
  }
}

export function createLocalUploadItem(
  file: File,
  folderId: string | null,
): UploadItem {
  return {
    localId: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    file,
    fileId: createFileId(),
    name: file.name,
    size: file.size,
    mimeType: file.type || 'application/octet-stream',
    folderId,
    status: 'pending',
    progress: 0,
    totalChunks: calculateChunkCount(file.size),
    completedChunks: 0,
    uploadedChunkShas: {},
  }
}

export { chunkFileName }
