export const METADATA_VERSION = 1

export const CHUNK_SIZE = 16 * 1024 * 1024 // 16 MB

/** File name of a small preview image stored next to a file's chunks. */
export const THUMBNAIL_NAME = 'thumb.jpg'

export interface RootIndex {
  version: number
  folder_ids: string[]
  file_ids: string[]
  updated_at: string
}

export interface FolderMeta {
  id: string
  name: string
  parent_id: string | null
  folder_ids: string[]
  file_ids: string[]
  created_at: string
  updated_at: string
}

export interface FileMeta {
  id: string
  name: string
  original_name: string
  mime_type: string
  size: number
  folder_id: string | null
  total_chunks: number
  chunk_size: number
  chunks: string[]
  /** Small preview image saved with the file (images and videos). Absent on older uploads. */
  thumbnail?: string
  checksum: string
  created_at: string
  updated_at: string
}

export interface RepoConfig {
  owner: string
  repo: string
  branch: string
}

export interface EncryptedCredentialRecord {
  salt: string
  iv: string
  ciphertext: string
  iterations: number
  algo: 'AES-GCM'
  kdf: 'PBKDF2'
  hash: 'SHA-256'
}

export interface StoredCredentials {
  encrypted: EncryptedCredentialRecord
  config: RepoConfig
  created_at: string
  updated_at: string
}

export interface SessionState {
  token: string
  config: RepoConfig
}

export type ViewMode = 'grid' | 'list'
export type SortField = 'name' | 'size' | 'created_at'
export type SortDirection = 'asc' | 'desc'

export type UploadStatus =
  | 'pending'
  | 'hashing'
  | 'chunking'
  | 'uploading'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'cancelled'

export interface UploadItem {
  localId: string
  file: File
  fileId: string
  name: string
  size: number
  mimeType: string
  folderId: string | null
  status: UploadStatus
  progress: number
  totalChunks: number
  completedChunks: number
  uploadedChunkShas: Record<string, string>
  error?: string
  checksum?: string
}

export type DownloadStatus =
  | 'pending'
  | 'fetching'
  | 'reconstructing'
  | 'verifying'
  | 'saving'
  | 'completed'
  | 'failed'
  | 'cancelled'

export interface DownloadItem {
  fileId: string
  name: string
  size: number
  status: DownloadStatus
  progress: number
  loadedBytes: number
  completedChunks: number
  totalChunks: number
  error?: string
}

export interface DriveItemFolder {
  kind: 'folder'
  meta: FolderMeta
}

export interface DriveItemFile {
  kind: 'file'
  meta: FileMeta
}

export type DriveItem = DriveItemFolder | DriveItemFile

export interface BreadcrumbItem {
  id: string | null
  name: string
}

export interface ConnectionTestResult {
  ok: boolean
  message: string
  details?: {
    owner?: string
    repo?: string
    private?: boolean
    branch?: string
    permissions?: string
  }
}

export interface CachedMetaEntry<T> {
  data: T
  cached_at: number
}
