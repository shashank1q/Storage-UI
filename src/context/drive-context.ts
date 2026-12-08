import { createContext, useContext } from 'react'
import type { ReadChunk } from '../services/preview'
import type {
  BreadcrumbItem,
  DownloadItem,
  DriveItem,
  FileMeta,
  FolderMeta,
  SortDirection,
  SortField,
  UploadItem,
  ViewMode,
} from '../types'

export interface DriveContextValue {
  loading: boolean
  error: string | null
  currentFolderId: string | null
  breadcrumbs: BreadcrumbItem[]
  items: DriveItem[]
  viewMode: ViewMode
  sortField: SortField
  sortDirection: SortDirection
  searchQuery: string
  uploads: UploadItem[]
  downloads: DownloadItem[]
  dirty: boolean
  changeCount: number
  saving: boolean
  saveProgress: string | null
  setViewMode: (mode: ViewMode) => void
  setSort: (field: SortField, direction?: SortDirection) => void
  setSearchQuery: (q: string) => void
  navigateTo: (folderId: string | null) => Promise<void>
  refresh: () => Promise<void>
  createNewFolder: (name: string) => Promise<void>
  renameItem: (kind: 'file' | 'folder', id: string, name: string) => Promise<void>
  /** Moves every item; items that fail are reported together after the rest are done. */
  moveItems: (items: DriveItem[], newParentId: string | null) => Promise<void>
  /** Deletes every item; items that fail are reported together after the rest are done. */
  removeItems: (items: DriveItem[]) => Promise<void>
  startUploads: (files: FileList | File[]) => void
  retryUpload: (localId: string) => void
  cancelUpload: (localId: string) => void
  cancelDownload: (fileId: string) => void
  clearFinishedUploads: () => void
  startDownload: (fileId: string, suggestedName?: string) => Promise<void>
  retryDownload: (fileId: string) => void
  getFileDetails: (fileId: string) => Promise<FileMeta>
  readChunk: ReadChunk
  listAllFolders: () => Promise<FolderMeta[]>
  saveChanges: () => Promise<void>
  discardChanges: () => Promise<void>
}

export const DriveContext = createContext<DriveContextValue | null>(null)

export function useDrive(): DriveContextValue {
  const ctx = useContext(DriveContext)
  if (!ctx) throw new Error('useDrive must be used within DriveProvider')
  return ctx
}
