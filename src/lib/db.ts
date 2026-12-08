import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import {
  CACHE_STORE,
  CREDENTIALS_KEY,
  DB_NAME,
  DB_VERSION,
  PENDING_CHUNKS_STORE,
  UPLOAD_STATE_STORE,
  WORKSPACE_KEY,
} from './constants'
import type {
  CachedMetaEntry,
  FileMeta,
  FolderMeta,
  RootIndex,
  StoredCredentials,
  UploadItem,
} from '../types'

export interface WorkspacePersist {
  scope?: string
  baseSha?: string | null
  uploadedBlobShas?: Record<string, string>
  root: RootIndex
  folders: Record<string, FolderMeta>
  files: Record<string, FileMeta>
  dirtyMetaPaths: string[]
  deletedPaths: string[]
  pendingChunkKeys: string[]
  dirty: boolean
  updated_at: string
}

interface FileShareDB extends DBSchema {
  credentials: {
    key: string
    value: StoredCredentials
  }
  'meta-cache': {
    key: string
    value: CachedMetaEntry<unknown>
  }
  'upload-state': {
    key: string
    value: Omit<UploadItem, 'file'> & { fileName: string; mimeType: string }
  }
  workspace: {
    key: string
    value: WorkspacePersist
  }
  'pending-chunks': {
    key: string
    value: ArrayBuffer
  }
}

let dbPromise: Promise<IDBPDatabase<FileShareDB>> | null = null

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB<FileShareDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('credentials')) {
          db.createObjectStore('credentials')
        }
        if (!db.objectStoreNames.contains(CACHE_STORE)) {
          db.createObjectStore(CACHE_STORE)
        }
        if (!db.objectStoreNames.contains(UPLOAD_STATE_STORE)) {
          db.createObjectStore(UPLOAD_STATE_STORE)
        }
        if (!db.objectStoreNames.contains('workspace')) {
          db.createObjectStore('workspace')
        }
        if (!db.objectStoreNames.contains(PENDING_CHUNKS_STORE)) {
          db.createObjectStore(PENDING_CHUNKS_STORE)
        }
      },
    })
  }
  return dbPromise
}

export async function saveCredentials(data: StoredCredentials): Promise<void> {
  const db = await getDB()
  await db.put('credentials', data, CREDENTIALS_KEY)
}

export async function loadCredentials(): Promise<StoredCredentials | null> {
  const db = await getDB()
  return (await db.get('credentials', CREDENTIALS_KEY)) ?? null
}

export async function clearCredentials(): Promise<void> {
  const db = await getDB()
  await db.delete('credentials', CREDENTIALS_KEY)
}

export async function cacheGet<T>(key: string): Promise<CachedMetaEntry<T> | null> {
  const db = await getDB()
  const entry = await db.get(CACHE_STORE, key)
  return (entry as CachedMetaEntry<T> | undefined) ?? null
}

export async function cacheSet<T>(key: string, data: T): Promise<void> {
  const db = await getDB()
  await db.put(CACHE_STORE, { data, cached_at: Date.now() }, key)
}

export async function cacheDelete(key: string): Promise<void> {
  const db = await getDB()
  await db.delete(CACHE_STORE, key)
}

export async function cacheClear(): Promise<void> {
  const db = await getDB()
  await db.clear(CACHE_STORE)
}

export async function cacheDeletePrefix(prefix: string): Promise<void> {
  const db = await getDB()
  const tx = db.transaction(CACHE_STORE, 'readwrite')
  let cursor = await tx.store.openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
  while (cursor) {
    await cursor.delete()
    cursor = await cursor.continue()
  }
  await tx.done
}

export async function saveUploadState(
  item: Omit<UploadItem, 'file'> & { fileName: string; mimeType: string },
): Promise<void> {
  const db = await getDB()
  await db.put(UPLOAD_STATE_STORE, item, item.localId)
}

export async function loadUploadStates(): Promise<
  Array<Omit<UploadItem, 'file'> & { fileName: string; mimeType: string }>
> {
  const db = await getDB()
  return db.getAll(UPLOAD_STATE_STORE)
}

export async function deleteUploadState(localId: string): Promise<void> {
  const db = await getDB()
  await db.delete(UPLOAD_STATE_STORE, localId)
}

export async function clearUploadStates(): Promise<void> {
  const db = await getDB()
  await db.clear(UPLOAD_STATE_STORE)
}

export async function saveWorkspace(data: WorkspacePersist): Promise<void> {
  const db = await getDB()
  await db.put('workspace', data, WORKSPACE_KEY)
}

export async function loadWorkspace(): Promise<WorkspacePersist | null> {
  const db = await getDB()
  return (await db.get('workspace', WORKSPACE_KEY)) ?? null
}

export async function clearWorkspace(): Promise<void> {
  const db = await getDB()
  await db.delete('workspace', WORKSPACE_KEY)
}

export async function putPendingChunk(key: string, data: ArrayBuffer): Promise<void> {
  const db = await getDB()
  await db.put(PENDING_CHUNKS_STORE, data, key)
}

export async function getPendingChunk(key: string): Promise<ArrayBuffer | undefined> {
  const db = await getDB()
  return db.get(PENDING_CHUNKS_STORE, key)
}

export async function deletePendingChunk(key: string): Promise<void> {
  const db = await getDB()
  await db.delete(PENDING_CHUNKS_STORE, key)
}

export async function clearPendingChunks(): Promise<void> {
  const db = await getDB()
  await db.clear(PENDING_CHUNKS_STORE)
}
