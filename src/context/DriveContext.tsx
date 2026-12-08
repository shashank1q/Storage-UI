import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from './auth-context'
import { DriveContext, type DriveContextValue } from './drive-context'
import { chooseDownloadSink, downloadFile } from '../services/download'
import {
  createLocalUploadItem,
  Workspace,
} from '../services/workspace'
import { GitHubError, sanitizeErrorMessage } from '../github/errors'
import type { FileShareStorage } from '../github/storage'
import { IdbMetaStore, scopeFor } from '../services/metaCache'
import type { ReadChunk } from '../services/preview'
import { dropFinished } from '../services/transfers'
import { applyToAll } from '../lib/batch'
import type {
  BreadcrumbItem,
  DownloadItem,
  DriveItem,
  SortDirection,
  SortField,
  UploadItem,
  ViewMode,
} from '../types'


const FOLDER_KEY = 'fileshare-folder'

/** One workspace per storage instance, even when effects run twice (StrictMode). */
const workspaces = new WeakMap<FileShareStorage, Promise<Workspace>>()

function openWorkspace(storage: FileShareStorage): Promise<Workspace> {
  let promise = workspaces.get(storage)
  if (!promise) {
    promise = Workspace.open(storage, new IdbMetaStore(scopeFor(storage.getConfig())))
    promise.catch(() => workspaces.delete(storage))
    workspaces.set(storage, promise)
  }
  return promise
}

function loadSavedFolder(): string | null {
  try {
    return sessionStorage.getItem(FOLDER_KEY)
  } catch {
    return null
  }
}

function saveFolder(folderId: string | null) {
  try {
    if (folderId) sessionStorage.setItem(FOLDER_KEY, folderId)
    else sessionStorage.removeItem(FOLDER_KEY)
  } catch {
    // sessionStorage unavailable
  }
}

function sortItems(
  items: DriveItem[],
  field: SortField,
  direction: SortDirection,
): DriveItem[] {
  const dir = direction === 'asc' ? 1 : -1
  return [...items].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
    if (field === 'name') {
      return a.meta.name.localeCompare(b.meta.name) * dir
    }
    if (field === 'created_at') {
      return a.meta.created_at.localeCompare(b.meta.created_at) * dir
    }
    if (field === 'size') {
      const as = a.kind === 'file' ? a.meta.size : 0
      const bs = b.kind === 'file' ? b.meta.size : 0
      return (as - bs) * dir
    }
    return 0
  })
}

export function DriveProvider({ children }: { children: ReactNode }) {
  const { storage, unlocked, logout } = useAuth()
  const workspaceRef = useRef<Workspace | null>(null)
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null)
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([
    { id: null, name: 'My Drive' },
  ])
  const [items, setItems] = useState<DriveItem[]>([])
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [searchQuery, setSearchQuery] = useState('')
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [downloads, setDownloads] = useState<DownloadItem[]>([])
  const downloadsRef = useRef<DownloadItem[]>([])
  useEffect(() => {
    downloadsRef.current = downloads
  }, [downloads])
  const [dirty, setDirty] = useState(false)
  const [changeCount, setChangeCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveProgress, setSaveProgress] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const abortMap = useRef(new Map<string, AbortController>())
  const downloadAbort = useRef(new Map<string, AbortController>())

  const syncDirty = useCallback(() => {
    const ws = workspaceRef.current
    setDirty(!!ws?.dirty)
    setChangeCount(ws?.changeCount ?? 0)
    setRevision((n) => n + 1)
  }, [])

  const loadFolder = useCallback(
    async (folderId: string | null) => {
      const ws = workspaceRef.current
      if (!ws) return
      setLoading(true)
      setError(null)
      try {
        const crumbs = await ws.buildBreadcrumbs(folderId)
        setBreadcrumbs(crumbs)
        const { folders, files } = await ws.listChildren(folderId)
        const driveItems: DriveItem[] = [
          ...folders.map((meta) => ({ kind: 'folder' as const, meta })),
          ...files.map((meta) => ({ kind: 'file' as const, meta })),
        ]
        setItems(driveItems)
        setCurrentFolderId(folderId)
        saveFolder(folderId)
      } catch (err) {
        setError(sanitizeErrorMessage(err))
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!unlocked || !storage) {
        workspaceRef.current = null
        setWorkspaceReady(false)
        setItems([])
        setCurrentFolderId(null)
        setBreadcrumbs([{ id: null, name: 'My Drive' }])
        setUploads([])
        setDownloads([])
        setDirty(false)
        setChangeCount(0)
        return
      }
      setLoading(true)
      try {
        const ws = await openWorkspace(storage)
        if (cancelled) return
        workspaceRef.current = ws
        setWorkspaceReady(true)
        syncDirty()
        const saved = loadSavedFolder()
        if (saved && (ws.folders.has(saved) || (await ws.getFolder(saved).catch(() => null)))) {
          await loadFolder(saved)
        } else {
          await loadFolder(null)
        }
      } catch (err) {
        if (cancelled) return
        if (err instanceof GitHubError && err.status === 401) {
          logout()
          return
        }
        setError(sanitizeErrorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [unlocked, storage, loadFolder, syncDirty, logout])

  const navigateTo = useCallback(
    async (folderId: string | null) => {
      setSearchQuery('')
      await loadFolder(folderId)
    },
    [loadFolder],
  )

  const refresh = useCallback(async () => {
    const ws = workspaceRef.current
    if (!ws) return
    if (ws.dirty) {
      const ok = confirm(
        'You have unsaved changes. Refresh from GitHub and discard local changes?',
      )
      if (!ok) return
      await ws.discardLocalChanges()
      syncDirty()
    }
    setLoading(true)
    try {
      const result = await ws.syncWithRemote(true)
      let target = currentFolderId
      if (result === 'changed' && target) {
        target = (await ws.getFolder(target).catch(() => null)) ? target : null
      }
      await loadFolder(target)
    } catch (err) {
      setError(sanitizeErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [loadFolder, currentFolderId, syncDirty])

  const createNewFolder = useCallback(
    async (name: string) => {
      const ws = workspaceRef.current
      if (!ws) return
      await ws.createFolder(name, currentFolderId)
      syncDirty()
      await loadFolder(currentFolderId)
    },
    [currentFolderId, loadFolder, syncDirty],
  )

  const renameItem = useCallback(
    async (kind: 'file' | 'folder', id: string, name: string) => {
      const ws = workspaceRef.current
      if (!ws) return
      if (kind === 'folder') await ws.renameFolder(id, name)
      else await ws.renameFile(id, name)
      syncDirty()
      await loadFolder(currentFolderId)
    },
    [currentFolderId, loadFolder, syncDirty],
  )

  const moveItems = useCallback(
    async (items: DriveItem[], newParentId: string | null) => {
      const ws = workspaceRef.current
      if (!ws) return
      const failures = await applyToAll(
        items,
        (item) =>
          item.kind === 'folder'
            ? ws.moveFolder(item.meta.id, newParentId)
            : ws.moveFile(item.meta.id, newParentId),
        (item) => item.meta.name,
        sanitizeErrorMessage,
      )
      syncDirty()
      await loadFolder(currentFolderId)
      if (failures.length) {
        throw new Error(`${failures.length} of ${items.length} could not be moved. ${failures.join(' ')}`)
      }
    },
    [currentFolderId, loadFolder, syncDirty],
  )

  const removeItems = useCallback(
    async (items: DriveItem[]) => {
      const ws = workspaceRef.current
      if (!ws) return
      const failures = await applyToAll(
        items,
        (item) =>
          item.kind === 'folder' ? ws.deleteFolder(item.meta.id) : ws.deleteFile(item.meta.id),
        (item) => item.meta.name,
        sanitizeErrorMessage,
      )
      syncDirty()
      await loadFolder(currentFolderId)
      if (failures.length) {
        throw new Error(`${failures.length} of ${items.length} could not be deleted. ${failures.join(' ')}`)
      }
    },
    [currentFolderId, loadFolder, syncDirty],
  )

  const runUpload = useCallback(
    async (item: UploadItem) => {
      const ws = workspaceRef.current
      if (!ws) return
      const controller = new AbortController()
      abortMap.current.set(item.localId, controller)
      try {
        await ws.stageUpload(
          item,
          (updated) => {
            setUploads((prev) =>
              prev.map((u) => (u.localId === updated.localId ? { ...updated } : u)),
            )
          },
          controller.signal,
        )
        syncDirty()
        if (item.folderId === currentFolderId) {
          await loadFolder(currentFolderId)
        }
      } catch {
        // status set in stageUpload / abort
      } finally {
        abortMap.current.delete(item.localId)
      }
    },
    [currentFolderId, loadFolder, syncDirty],
  )

  const startUploads = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files)
      const newItems = list.map((f) => createLocalUploadItem(f, currentFolderId))
      setUploads((prev) => [...prev, ...newItems])
      for (const item of newItems) void runUpload(item)
    },
    [currentFolderId, runUpload],
  )

  const retryUpload = useCallback(
    (localId: string) => {
      setUploads((prev) => {
        const item = prev.find((u) => u.localId === localId)
        if (!item?.file) return prev
        const reset: UploadItem = {
          ...item,
          status: 'pending',
          error: undefined,
          progress: 0,
          completedChunks: 0,
          uploadedChunkShas: {},
        }
        void runUpload(reset)
        return prev.map((u) => (u.localId === localId ? reset : u))
      })
    },
    [runUpload],
  )

  const cancelUpload = useCallback((localId: string) => {
    abortMap.current.get(localId)?.abort()
  }, [])

  const clearFinishedUploads = useCallback(() => {
    setUploads(dropFinished)
    setDownloads(dropFinished)
  }, [])

  const cancelDownload = useCallback((fileId: string) => {
    downloadAbort.current.get(fileId)?.abort()
  }, [])

  const startDownload = useCallback(
    async (fileId: string, suggestedName?: string) => {
      const ws = workspaceRef.current
      if (!ws || !storage) return

      // Must run before any other await so the click can open the save dialog.
      const chosen = suggestedName ? await chooseDownloadSink(suggestedName) : null
      if (chosen === 'cancelled') return
      const writable = chosen
      const controller = new AbortController()
      downloadAbort.current.get(fileId)?.abort()
      downloadAbort.current.set(fileId, controller)

      let handedOff = false
      try {
        const meta = await ws.getFile(fileId)
        handedOff = true

        setDownloads((prev) => [
          ...prev.filter((d) => d.fileId !== fileId),
          {
            fileId,
            name: meta.name,
            size: meta.size,
            status: 'pending',
            progress: 0,
            loadedBytes: 0,
            completedChunks: 0,
            totalChunks: meta.total_chunks,
          },
        ])

        await downloadFile(
          storage,
          meta,
          (updated) => {
            setDownloads((prev) =>
              prev.map((d) => (d.fileId === updated.fileId ? updated : d)),
            )
          },
          { workspace: ws, writable, signal: controller.signal },
        )
      } catch {
        if (writable && !handedOff) await writable.abort().catch(() => {})
      } finally {
        if (downloadAbort.current.get(fileId) === controller) {
          downloadAbort.current.delete(fileId)
        }
      }
    },
    [storage],
  )

  const retryDownload = useCallback(
    (fileId: string) => {
      const existing = downloadsRef.current.find((d) => d.fileId === fileId)
      void startDownload(fileId, existing?.name ?? 'download')
    },
    [startDownload],
  )

  const getFileDetails = useCallback(async (fileId: string) => {
    const ws = workspaceRef.current
    if (!ws) throw new Error('Not connected')
    return ws.getFile(fileId)
  }, [])

  const readChunk = useCallback<ReadChunk>(async (fileId, chunkName, options) => {
    const ws = workspaceRef.current
    if (!ws) throw new Error('Not connected')
    return ws.getChunkData(fileId, chunkName, options)
  }, [])

  const listAllFolders = useCallback(async () => {
    const ws = workspaceRef.current
    if (!ws) return []
    return ws.listAllFolders()
  }, [])

  const saveChanges = useCallback(async () => {
    const ws = workspaceRef.current
    if (!ws || !ws.dirty) return
    setSaving(true)
    setSaveProgress('Starting…')
    setError(null)
    try {
      await ws.saveToGitHub((message, percent) => {
        setSaveProgress(`${message} (${percent}%)`)
      })
      syncDirty()
      setSaveProgress(null)
      await loadFolder(currentFolderId)
    } catch (err) {
      setError(sanitizeErrorMessage(err))
      setSaveProgress(null)
      throw err
    } finally {
      setSaving(false)
    }
  }, [currentFolderId, loadFolder, syncDirty])

  const discardChanges = useCallback(async () => {
    const ws = workspaceRef.current
    if (!ws) return
    if (!ws.dirty) return
    if (!confirm('Discard all unsaved local changes?')) return
    await ws.discardLocalChanges()
    syncDirty()
    await loadFolder(currentFolderId)
  }, [currentFolderId, loadFolder, syncDirty])

  const setSort = useCallback(
    (field: SortField, direction?: SortDirection) => {
      setSortField(field)
      if (direction) setSortDirection(direction)
      else {
        setSortDirection((prev) =>
          field === sortField ? (prev === 'asc' ? 'desc' : 'asc') : 'asc',
        )
      }
    },
    [sortField],
  )

  const filteredItems = useMemo(() => {
    void revision
    const q = searchQuery.trim().toLowerCase()
    const filtered = q
      ? items.filter((item) => item.meta.name.toLowerCase().includes(q))
      : items
    return sortItems(filtered, sortField, sortDirection)
  }, [items, searchQuery, sortField, sortDirection, revision])

  const value = useMemo<DriveContextValue>(
    () => ({
      loading: loading || !workspaceReady,
      error,
      currentFolderId,
      breadcrumbs,
      items: filteredItems,
      viewMode,
      sortField,
      sortDirection,
      searchQuery,
      uploads,
      downloads,
      dirty,
      changeCount,
      saving,
      saveProgress,
      setViewMode,
      setSort,
      setSearchQuery,
      navigateTo,
      refresh,
      createNewFolder,
      renameItem,
      moveItems,
      removeItems,
      startUploads,
      retryUpload,
      cancelUpload,
      cancelDownload,
      clearFinishedUploads,
      startDownload,
      retryDownload,
      getFileDetails,
      readChunk,
      listAllFolders,
      saveChanges,
      discardChanges,
    }),
    [
      loading,
      workspaceReady,
      error,
      currentFolderId,
      breadcrumbs,
      filteredItems,
      viewMode,
      sortField,
      sortDirection,
      searchQuery,
      uploads,
      downloads,
      dirty,
      changeCount,
      saving,
      saveProgress,
      setSort,
      navigateTo,
      refresh,
      createNewFolder,
      renameItem,
      moveItems,
      removeItems,
      startUploads,
      retryUpload,
      cancelUpload,
      cancelDownload,
      clearFinishedUploads,
      startDownload,
      retryDownload,
      getFileDetails,
      readChunk,
      listAllFolders,
      saveChanges,
      discardChanges,
    ],
  )

  return <DriveContext.Provider value={value}>{children}</DriveContext.Provider>
}
