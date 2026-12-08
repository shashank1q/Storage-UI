import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommitChanges, FileShareStorage } from '../github/storage'
import type { FileMeta, FolderMeta, RootIndex } from '../types'
import { METADATA_ROOT_PATH } from '../lib/constants'

const pendingChunks = new Map<string, ArrayBuffer>()
const workspaceStore: { value: unknown } = { value: null }

vi.mock('../lib/db', () => ({
  loadWorkspace: vi.fn(async () => workspaceStore.value),
  saveWorkspace: vi.fn(async (data: unknown) => {
    workspaceStore.value = structuredClone(data)
  }),
  clearWorkspace: vi.fn(async () => {
    workspaceStore.value = null
  }),
  putPendingChunk: vi.fn(async (key: string, data: ArrayBuffer) => {
    pendingChunks.set(key, data)
  }),
  getPendingChunk: vi.fn(async (key: string) => pendingChunks.get(key)),
  deletePendingChunk: vi.fn(async (key: string) => {
    pendingChunks.delete(key)
  }),
  clearPendingChunks: vi.fn(async () => {
    pendingChunks.clear()
  }),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  cacheDelete: vi.fn(),
  cacheDeletePrefix: vi.fn(),
}))

vi.mock('../lib/crypto', async () => {
  const actual = await vi.importActual<typeof import('../lib/crypto')>('../lib/crypto')
  return {
    ...actual,
    sha256Blob: vi.fn(async () => 'checksum-test'),
  }
})

import { UPLOAD_CONCURRENCY, Workspace } from '../services/workspace'
import { putPendingChunk } from '../lib/db'
import { MemoryMetaStore } from '../services/metaCache'

function emptyRoot(): RootIndex {
  return {
    version: 1,
    folder_ids: [],
    file_ids: [],
    updated_at: '2026-01-01T00:00:00.000Z',
  }
}

function folderMeta(id: string, parent: string | null, children: string[] = []): FolderMeta {
  return {
    id,
    name: id,
    parent_id: parent,
    folder_ids: children,
    file_ids: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  }
}

type CommitCall = { message: string; changes: CommitChanges; parent: string | null }

function createMockStorage(seed?: {
  head?: string | null
  root?: RootIndex
  folders?: Record<string, FolderMeta>
  files?: Record<string, FileMeta>
}) {
  const folders = { ...(seed?.folders ?? {}) }
  const files = { ...(seed?.files ?? {}) }
  const commits: CommitCall[] = []
  let blobCounter = 0
  let head: string | null = seed?.head === undefined ? 'sha-1' : seed.head
  let root = seed?.root ?? emptyRoot()

  const storage = {
    get headSha() {
      return head
    },
    setHeadSha: vi.fn((sha: string | null) => {
      head = sha
    }),
    getHeadSha: vi.fn(async () => head),
    bootstrapEmptyRepo: vi.fn(async () => {
      head = 'sha-boot'
      return emptyRoot()
    }),
    getRoot: vi.fn(async () => structuredClone(root)),
    folderPath: (id: string) => `.fileshare/folders/${id}.json`,
    fileMetaPath: (id: string) => `.fileshare/files/${id}.json`,
    chunkPath: (fileId: string, chunkName: string) => `data/${fileId}/${chunkName}`,
    getFolder: vi.fn(async (id: string) => {
      const folder = folders[id]
      if (!folder) throw Object.assign(new Error('not found'), { status: 404 })
      return structuredClone(folder)
    }),
    getFile: vi.fn(async (id: string) => {
      const file = files[id]
      if (!file) throw Object.assign(new Error('not found'), { status: 404 })
      return structuredClone(file)
    }),
    createBlobFromArrayBuffer: vi.fn(async () => {
      blobCounter += 1
      return `blob-${blobCounter}`
    }),
    commit: vi.fn(async (message: string, changes: CommitChanges, parent: string | null) => {
      commits.push({ message, changes, parent })
      head = `commit-${commits.length}`
      return head
    }),
    downloadChunk: vi.fn(async () => new Uint8Array([1, 2, 3]).buffer),
  }

  return {
    storage: storage as unknown as FileShareStorage,
    mock: storage,
    commits,
    folders,
    files,
    setRemote(next: { head?: string; root?: RootIndex }) {
      if (next.head) head = next.head
      if (next.root) root = next.root
    },
  }
}

function uploadItem(fileId: string, file: File, folderId: string | null) {
  return {
    localId: `local_${fileId}`,
    file,
    fileId,
    name: file.name,
    size: file.size,
    mimeType: file.type || 'application/octet-stream',
    folderId,
    status: 'pending' as const,
    progress: 0,
    totalChunks: 1,
    completedChunks: 0,
    uploadedChunkShas: {},
  }
}

describe('Workspace local-first operations', () => {
  beforeEach(() => {
    pendingChunks.clear()
    workspaceStore.value = null
    vi.clearAllMocks()
  })

  it('starts clean with no dirty changes', () => {
    const { storage } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    expect(ws.dirty).toBe(false)
    expect(ws.changeCount).toBe(0)
  })

  it('creates folders locally without committing to GitHub', async () => {
    const { storage, commits, mock } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())

    const folder = await ws.createFolder('Videos', null)

    expect(folder.name).toBe('Videos')
    expect(ws.root.folder_ids).toContain(folder.id)
    expect(ws.dirty).toBe(true)
    expect(ws.dirtyMetaPaths.has(METADATA_ROOT_PATH)).toBe(true)
    expect(ws.dirtyMetaPaths.has(storage.folderPath(folder.id))).toBe(true)
    expect(commits).toHaveLength(0)
    expect(mock.commit).not.toHaveBeenCalled()
  })

  it('supports nested folders and lists children from local state', async () => {
    const { storage } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())

    const parent = await ws.createFolder('Docs', null)
    const child = await ws.createFolder('Reports', parent.id)

    const rootChildren = await ws.listChildren(null)
    expect(rootChildren.folders.map((f) => f.id)).toEqual([parent.id])

    const nested = await ws.listChildren(parent.id)
    expect(nested.folders.map((f) => f.id)).toEqual([child.id])
  })

  it('renames and moves folders only in local state', async () => {
    const { storage, commits } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const a = await ws.createFolder('A', null)
    const b = await ws.createFolder('B', null)

    await ws.renameFolder(a.id, 'Alpha')
    await ws.moveFolder(a.id, b.id)

    expect((await ws.getFolder(a.id)).name).toBe('Alpha')
    expect((await ws.getFolder(a.id)).parent_id).toBe(b.id)
    expect(ws.root.folder_ids).not.toContain(a.id)
    expect((await ws.getFolder(b.id)).folder_ids).toContain(a.id)
    expect(commits).toHaveLength(0)
  })

  it('rejects moving a folder into its descendant', async () => {
    const { storage } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const parent = await ws.createFolder('Parent', null)
    const child = await ws.createFolder('Child', parent.id)

    await expect(ws.moveFolder(parent.id, child.id)).rejects.toThrow(/descendant/i)
  })

  it('stages uploads locally into pending chunks without GitHub commit', async () => {
    const { storage, commits, mock } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const file = new File([new Uint8Array(100)], 'notes.txt', { type: 'text/plain' })

    const meta = await ws.stageUpload(uploadItem('file_test123', file, null), () => {})

    expect(meta.name).toBe('notes.txt')
    expect(ws.root.file_ids).toContain(meta.id)
    expect(ws.pendingChunkKeys.size).toBe(1)
    expect(pendingChunks.size).toBe(1)
    expect(ws.dirty).toBe(true)
    expect(commits).toHaveLength(0)
    expect(mock.createBlobFromArrayBuffer).not.toHaveBeenCalled()
  })

  it('marks a cancelled upload and removes its staged chunks', async () => {
    const { storage } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const controller = new AbortController()
    controller.abort()
    const item = uploadItem('file_cancel', new File([new Uint8Array(5)], 'c.bin'), null)
    const updates: string[] = []

    await expect(
      ws.stageUpload(item, (u) => updates.push(u.status), controller.signal),
    ).rejects.toThrow()
    expect(updates.at(-1)).toBe('cancelled')
    expect(ws.pendingChunkKeys.size).toBe(0)
  })

  it('deletes files/folders locally and tracks delete paths', async () => {
    const { storage, commits } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const folder = await ws.createFolder('Temp', null)

    const uploaded = await ws.stageUpload(
      uploadItem('file_del', new File([new Uint8Array(10)], 'a.bin'), folder.id),
      () => {},
    )

    await ws.deleteFile(uploaded.id)
    expect(ws.root.file_ids).not.toContain(uploaded.id)
    expect(ws.files.has(uploaded.id)).toBe(false)
    expect(ws.pendingChunkKeys.size).toBe(0)
    expect(ws.dirtyMetaPaths.has(storage.fileMetaPath(uploaded.id))).toBe(false)

    await ws.deleteFolder(folder.id)
    expect(ws.root.folder_ids).not.toContain(folder.id)
    expect(ws.deletedPaths.has(storage.folderPath(folder.id))).toBe(true)
    expect(commits).toHaveLength(0)
  })

  it('saveToGitHub makes one commit: chunks as blobs, metadata inline', async () => {
    const { storage, commits, mock } = createMockStorage()
    const cache = new MemoryMetaStore()
    const ws = Workspace.createTest(storage, emptyRoot(), cache, 'sha-1')

    const folder = await ws.createFolder('Media', null)
    await ws.stageUpload(
      uploadItem('file_save', new File([new Uint8Array(50)], 'clip.bin'), folder.id),
      () => {},
    )

    await ws.saveToGitHub()

    expect(commits).toHaveLength(1)
    const { message, changes, parent } = commits[0]!
    expect(message).toMatch(/^FileShare save:/)
    expect(parent).toBe('sha-1')
    expect(mock.createBlobFromArrayBuffer).toHaveBeenCalledTimes(1)
    expect(changes.blobs!.map((b) => b.path)).toEqual(['data/file_save/chunk_001.part'])

    const textPaths = changes.texts!.map((t) => t.path)
    expect(textPaths).toEqual(
      expect.arrayContaining([
        METADATA_ROOT_PATH,
        storage.folderPath(folder.id),
        storage.fileMetaPath('file_save'),
      ]),
    )
    const rootText = changes.texts!.find((t) => t.path === METADATA_ROOT_PATH)!
    expect(JSON.parse(rootText.content).folder_ids).toEqual([folder.id])

    expect(ws.dirty).toBe(false)
    expect(ws.changeCount).toBe(0)
    expect(pendingChunks.size).toBe(0)
    expect(ws.baseSha).toBe('commit-1')
    expect(await cache.getHead()).toBe('commit-1')
    expect(await cache.get(`folder:${folder.id}`)).toMatchObject({ name: 'Media' })
  })

  it('uploads several chunks at once and keeps every blob in the commit', async () => {
    const { storage, commits, mock } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    let active = 0
    let maxActive = 0
    mock.createBlobFromArrayBuffer.mockImplementation(async () => {
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((r) => setTimeout(r, 20))
      active--
      return `blob-${maxActive}-${active}`
    })

    for (let i = 1; i <= 6; i++) {
      const name = `chunk_${String(i).padStart(3, '0')}.part`
      const key = `file_big/${name}`
      await putPendingChunk(key, new Uint8Array([i]).buffer)
      ws.pendingChunkKeys.add(key)
    }
    ws.dirty = true

    await ws.saveToGitHub()

    expect(mock.createBlobFromArrayBuffer).toHaveBeenCalledTimes(6)
    expect(maxActive).toBeGreaterThan(1)
    expect(maxActive).toBeLessThanOrEqual(UPLOAD_CONCURRENCY)
    expect(commits[0]!.changes.blobs).toHaveLength(6)
  })

  it('reuses already uploaded chunk blobs when a save is retried', async () => {
    const { storage, mock } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    await ws.stageUpload(
      uploadItem('file_retry', new File([new Uint8Array(5)], 'r.bin'), null),
      () => {},
    )
    mock.commit.mockRejectedValueOnce(new Error('network'))

    await expect(ws.saveToGitHub()).rejects.toThrow('network')
    expect(ws.dirty).toBe(true)
    await ws.saveToGitHub()

    expect(mock.createBlobFromArrayBuffer).toHaveBeenCalledTimes(1)
    expect(mock.commit).toHaveBeenCalledTimes(2)
  })

  it('saveToGitHub is a no-op when there are no local changes', async () => {
    const { storage, commits } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    await ws.saveToGitHub()
    expect(commits).toHaveLength(0)
  })

  it('includes remote file chunk deletes when deleting an already-synced file', async () => {
    const remoteFile: FileMeta = {
      id: 'file_remote',
      name: 'remote.bin',
      original_name: 'remote.bin',
      mime_type: 'application/octet-stream',
      size: 10,
      folder_id: null,
      total_chunks: 2,
      chunk_size: 5,
      chunks: ['chunk_001.part', 'chunk_002.part'],
      checksum: 'abc',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    }
    const { storage, commits } = createMockStorage({ files: { file_remote: remoteFile } })
    const cache = new MemoryMetaStore()
    await cache.set('file:file_remote', remoteFile)
    const ws = Workspace.createTest(
      storage,
      { ...emptyRoot(), file_ids: ['file_remote'] },
      cache,
    )

    await ws.deleteFile('file_remote')
    await ws.saveToGitHub()

    expect(commits).toHaveLength(1)
    expect(commits[0]!.changes.deletes).toEqual(
      expect.arrayContaining([
        storage.fileMetaPath('file_remote'),
        storage.chunkPath('file_remote', 'chunk_001.part'),
        storage.chunkPath('file_remote', 'chunk_002.part'),
      ]),
    )
    expect(await cache.get('file:file_remote')).toBeNull()
  })

  it('builds breadcrumbs from local folder chain', async () => {
    const { storage } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const a = await ws.createFolder('A', null)
    const b = await ws.createFolder('B', a.id)

    const crumbs = await ws.buildBreadcrumbs(b.id)
    expect(crumbs.map((c) => c.name)).toEqual(['My Drive', 'A', 'B'])
  })

  it('reads staged chunk data for unsaved uploads', async () => {
    const { storage, mock } = createMockStorage()
    const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
    const bytes = new Uint8Array([9, 8, 7, 6])

    const meta = await ws.stageUpload(
      uploadItem('file_chunk', new File([bytes], 'x.bin'), null),
      () => {},
    )

    const data = await ws.getChunkData(meta.id, meta.chunks[0]!)
    expect(new Uint8Array(data)).toEqual(bytes)
    expect(mock.downloadChunk).not.toHaveBeenCalled()
  })

  describe('chunk cache (preview, then download)', () => {
    const synced: FileMeta = {
      id: 'file_cached',
      name: 'photo.jpg',
      original_name: 'photo.jpg',
      mime_type: 'image/jpeg',
      size: 3,
      folder_id: null,
      total_chunks: 1,
      chunk_size: 16 * 1024 * 1024,
      chunks: ['chunk_001.part'],
      checksum: 'abc',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    }

    async function openSynced() {
      const made = createMockStorage({ files: { file_cached: synced } })
      const cache = new MemoryMetaStore()
      await cache.set('file:file_cached', synced)
      const ws = Workspace.createTest(
        made.storage,
        { ...emptyRoot(), file_ids: ['file_cached'] },
        cache,
      )
      return { ws, mock: made.mock }
    }

    it('fetches a chunk from GitHub once and serves later reads from memory', async () => {
      const { ws, mock } = await openSynced()

      const preview = await ws.getChunkData('file_cached', 'chunk_001.part')
      const progress: number[] = []
      const download = await ws.getChunkData('file_cached', 'chunk_001.part', {
        onProgress: (n) => progress.push(n),
      })

      expect(mock.downloadChunk).toHaveBeenCalledTimes(1)
      expect(new Uint8Array(download)).toEqual(new Uint8Array(preview))
      // Download progress still advances when the data comes from memory.
      expect(progress).toEqual([3])
    })

    it('does not use a cached chunk for an already-cancelled read', async () => {
      const { ws } = await openSynced()
      await ws.getChunkData('file_cached', 'chunk_001.part')
      const controller = new AbortController()
      controller.abort()
      await expect(
        ws.getChunkData('file_cached', 'chunk_001.part', { signal: controller.signal }),
      ).rejects.toThrow()
    })

    it('skips the cache for reads that ask for it', async () => {
      const { ws, mock } = await openSynced()
      await ws.getChunkData('file_cached', 'chunk_001.part', { noCache: true })
      await ws.getChunkData('file_cached', 'chunk_001.part', { noCache: true })
      expect(mock.downloadChunk).toHaveBeenCalledTimes(2)

      // …and does not fill the cache either.
      await ws.getChunkData('file_cached', 'chunk_001.part')
      await ws.getChunkData('file_cached', 'chunk_001.part')
      expect(mock.downloadChunk).toHaveBeenCalledTimes(3)
    })

    it('forgets a file\'s cached chunks when it is deleted', async () => {
      const { ws, mock } = await openSynced()
      await ws.getChunkData('file_cached', 'chunk_001.part')
      await ws.deleteFile('file_cached')
      await ws.getChunkData('file_cached', 'chunk_001.part')
      expect(mock.downloadChunk).toHaveBeenCalledTimes(2)
    })
  })

  describe('thumbnails', () => {
    const jpeg = () => new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7])], { type: 'image/jpeg' })

    it('stages a thumbnail with the upload and saves it in the same commit', async () => {
      const { storage, commits } = createMockStorage()
      const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore(), 'sha-1')
      ws.makeThumbnail = async () => jpeg()

      const meta = await ws.stageUpload(
        uploadItem('file_th', new File([new Uint8Array(50)], 'pic.png', { type: 'image/png' }), null),
        () => {},
      )

      expect(meta.thumbnail).toBe('thumb.jpg')
      expect(meta.chunks).toEqual(['chunk_001.part'])
      expect(ws.pendingChunkKeys.has('file_th/thumb.jpg')).toBe(true)
      expect(new Uint8Array(await ws.getChunkData(meta.id, 'thumb.jpg'))).toEqual(
        new Uint8Array([1, 2, 3, 4, 5, 6, 7]),
      )

      await ws.saveToGitHub()
      expect(commits).toHaveLength(1)
      expect(commits[0]!.changes.blobs!.map((b) => b.path).sort()).toEqual([
        'data/file_th/chunk_001.part',
        'data/file_th/thumb.jpg',
      ])
      const metaText = commits[0]!.changes.texts!.find(
        (t) => t.path === storage.fileMetaPath('file_th'),
      )!
      expect(JSON.parse(metaText.content).thumbnail).toBe('thumb.jpg')
    })

    it('still uploads the file when no thumbnail can be made', async () => {
      const { storage } = createMockStorage()
      const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())

      ws.makeThumbnail = async () => null
      const none = await ws.stageUpload(
        uploadItem('file_none', new File([new Uint8Array(5)], 'a.png'), null),
        () => {},
      )
      expect(none.thumbnail).toBeUndefined()

      ws.makeThumbnail = async () => {
        throw new Error('cannot decode')
      }
      const failed = await ws.stageUpload(
        uploadItem('file_fail', new File([new Uint8Array(5)], 'b.png'), null),
        () => {},
      )
      expect(failed.thumbnail).toBeUndefined()
      expect(ws.pendingChunkKeys.has('file_fail/thumb.jpg')).toBe(false)
      expect(ws.pendingChunkKeys.has('file_fail/chunk_001.part')).toBe(true)
    })

    it('removes the staged thumbnail when an upload is cancelled or the file is deleted', async () => {
      const { storage } = createMockStorage()
      const ws = Workspace.createTest(storage, emptyRoot(), new MemoryMetaStore())
      ws.makeThumbnail = async () => jpeg()

      const meta = await ws.stageUpload(
        uploadItem('file_gone', new File([new Uint8Array(5)], 'c.png'), null),
        () => {},
      )
      await ws.deleteFile(meta.id)
      expect(ws.pendingChunkKeys.size).toBe(0)
      expect(pendingChunks.size).toBe(0)
    })

    it('deletes the saved thumbnail from GitHub with the file', async () => {
      const remoteFile: FileMeta = {
        id: 'file_remote_th',
        name: 'remote.png',
        original_name: 'remote.png',
        mime_type: 'image/png',
        size: 10,
        folder_id: null,
        total_chunks: 1,
        chunk_size: 10,
        chunks: ['chunk_001.part'],
        thumbnail: 'thumb.jpg',
        checksum: 'abc',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      }
      const { storage, commits } = createMockStorage({ files: { file_remote_th: remoteFile } })
      const cache = new MemoryMetaStore()
      await cache.set('file:file_remote_th', remoteFile)
      const ws = Workspace.createTest(
        storage,
        { ...emptyRoot(), file_ids: ['file_remote_th'] },
        cache,
      )

      await ws.deleteFile('file_remote_th')
      await ws.saveToGitHub()

      expect(commits[0]!.changes.deletes).toEqual(
        expect.arrayContaining([
          storage.chunkPath('file_remote_th', 'chunk_001.part'),
          storage.chunkPath('file_remote_th', 'thumb.jpg'),
        ]),
      )
    })
  })
})

describe('Workspace sync and caching (API usage)', () => {
  beforeEach(() => {
    pendingChunks.clear()
    workspaceStore.value = null
    vi.clearAllMocks()
  })

  const remoteRoot: RootIndex = { ...emptyRoot(), folder_ids: ['f1', 'f2'] }
  const remoteFolders = {
    f1: folderMeta('f1', null, ['f3']),
    f2: folderMeta('f2', null),
    f3: folderMeta('f3', 'f1'),
  }

  it('cold open: one head lookup + root.json, then each folder fetched once', async () => {
    const { storage, mock } = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    const ws = await Workspace.open(storage, new MemoryMetaStore())

    expect(mock.getHeadSha).toHaveBeenCalledTimes(1)
    expect(mock.getRoot).toHaveBeenCalledTimes(1)

    await Promise.all([ws.listChildren(null), ws.listChildren(null)])
    await ws.listChildren(null)
    expect(mock.getFolder).toHaveBeenCalledTimes(2)
  })

  it('warm open with unchanged head reads nothing but the head', async () => {
    const cache = new MemoryMetaStore()
    const first = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    const ws1 = await Workspace.open(first.storage, cache)
    await ws1.listAllFolders()
    expect(first.mock.getFolder).toHaveBeenCalledTimes(3)

    const second = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    const ws2 = await Workspace.open(second.storage, cache)
    const children = await ws2.listChildren(null)
    await ws2.listAllFolders()

    expect(children.folders.map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(second.mock.getHeadSha).toHaveBeenCalledTimes(1)
    expect(second.mock.getRoot).not.toHaveBeenCalled()
    expect(second.mock.getFolder).not.toHaveBeenCalled()
  })

  it('a new remote head invalidates the cache', async () => {
    const cache = new MemoryMetaStore()
    const first = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    await (await Workspace.open(first.storage, cache)).listChildren(null)

    const second = createMockStorage({
      head: 'sha-2',
      root: { ...emptyRoot(), folder_ids: ['f2'] },
      folders: { f2: { ...remoteFolders.f2, name: 'Renamed' } },
    })
    const ws = await Workspace.open(second.storage, cache)
    const children = await ws.listChildren(null)

    expect(second.mock.getRoot).toHaveBeenCalledTimes(1)
    expect(children.folders.map((f) => f.name)).toEqual(['Renamed'])
    expect(await cache.getHead()).toBe('sha-2')
  })

  it('refresh with an unchanged head makes no metadata requests', async () => {
    const { storage, mock } = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    const ws = await Workspace.open(storage, new MemoryMetaStore())
    await ws.listChildren(null)
    vi.clearAllMocks()

    expect(await ws.syncWithRemote(true)).toBe('unchanged')
    await ws.listChildren(null)
    expect(mock.getHeadSha).toHaveBeenCalledTimes(1)
    expect(mock.getRoot).not.toHaveBeenCalled()
    expect(mock.getFolder).not.toHaveBeenCalled()
  })

  it('refresh picks up remote changes', async () => {
    const remote = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    const ws = await Workspace.open(remote.storage, new MemoryMetaStore())
    remote.setRemote({ head: 'sha-9', root: { ...emptyRoot(), folder_ids: ['f2'] } })

    expect(await ws.syncWithRemote(true)).toBe('changed')
    expect((await ws.listChildren(null)).folders.map((f) => f.id)).toEqual(['f2'])
  })

  it('bootstraps an empty repository', async () => {
    const { storage, mock } = createMockStorage({ head: null })
    const ws = await Workspace.open(storage, new MemoryMetaStore())

    expect(mock.bootstrapEmptyRepo).toHaveBeenCalledTimes(1)
    expect(mock.getRoot).not.toHaveBeenCalled()
    expect(ws.baseSha).toBe('sha-boot')
  })

  it('restores unsaved local changes without touching GitHub', async () => {
    const cache = new MemoryMetaStore()
    const first = createMockStorage()
    const ws1 = await Workspace.open(first.storage, cache)
    await ws1.createFolder('Draft', null)
    await ws1.persist()

    const second = createMockStorage()
    const ws2 = await Workspace.open(second.storage, cache)

    expect(ws2.dirty).toBe(true)
    expect((await ws2.listChildren(null)).folders.map((f) => f.name)).toEqual(['Draft'])
    expect(second.mock.getHeadSha).not.toHaveBeenCalled()
  })

  it('ignores unsaved changes that belong to a different repository', async () => {
    const first = createMockStorage()
    const ws1 = await Workspace.open(first.storage, new MemoryMetaStore('a/one@main'))
    await ws1.createFolder('Draft', null)
    await ws1.persist()

    const ws2 = await Workspace.open(
      createMockStorage().storage,
      new MemoryMetaStore('b/two@main'),
    )
    expect(ws2.dirty).toBe(false)
    expect(ws2.root.folder_ids).toEqual([])
  })

  it('discarding local changes restores the cached state without requests', async () => {
    const { storage, mock } = createMockStorage({ root: remoteRoot, folders: remoteFolders })
    const ws = await Workspace.open(storage, new MemoryMetaStore())
    await ws.listChildren(null)
    await ws.createFolder('Temp', null)
    vi.clearAllMocks()

    await ws.discardLocalChanges()
    const children = await ws.listChildren(null)

    expect(ws.dirty).toBe(false)
    expect(children.folders.map((f) => f.id)).toEqual(['f1', 'f2'])
    expect(mock.getHeadSha).not.toHaveBeenCalled()
    expect(mock.getRoot).not.toHaveBeenCalled()
    expect(mock.getFolder).not.toHaveBeenCalled()
  })
})
