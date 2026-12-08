import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/auth-context'
import { useDrive } from '../../context/drive-context'
import { Breadcrumbs } from './Breadcrumbs'
import { FileBrowser } from './FileBrowser'
import { UploadPanel } from './UploadPanel'
import { Dialogs } from './Dialogs'
import { Spinner } from '../common/Spinner'
import {
  CloseIcon,
  DriveIcon,
  GridIcon,
  ListIcon,
  LogoutIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  SettingsIcon,
  UploadIcon,
} from '../common/Icons'
import { PreviewModal } from './PreviewModal'
import { describeItems, itemKey, pickSelected, pruneSelection, toggleKey } from '../../lib/selection'
import type { DriveItem, FileMeta } from '../../types'

export function Dashboard() {
  const { logout, config } = useAuth()
  const {
    items,
    searchQuery,
    setSearchQuery,
    viewMode,
    setViewMode,
    refresh,
    startUploads,
    loading,
    error,
    dirty,
    changeCount,
    saving,
    saveProgress,
    saveChanges,
    discardChanges,
  } = useDrive()

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<DriveItem | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DriveItem[] | null>(null)
  const [moveTarget, setMoveTarget] = useState<DriveItem[] | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const selectedItems = pickSelected(items, selected)
  const [detailsTarget, setDetailsTarget] = useState<DriveItem | null>(null)
  const [previewTarget, setPreviewTarget] = useState<FileMeta | null>(null)
  const closePreview = useCallback(() => setPreviewTarget(null), [setPreviewTarget])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // Items that disappear (moved, deleted, other folder, search) drop out of the selection.
  // Adjusting state while rendering avoids an extra render pass through an effect.
  const prunedSelection = pruneSelection(selected, items)
  if (prunedSelection !== selected) setSelected(prunedSelection)

  const toggleSelect = useCallback(
    (item: DriveItem) => setSelected((prev) => toggleKey(prev, itemKey(item))),
    [],
  )
  const toggleAll = useCallback(() => {
    setSelected((prev) =>
      items.length > 0 && items.every((item) => prev.has(itemKey(item)))
        ? new Set()
        : new Set(items.map(itemKey)),
    )
  }, [items])
  const clearSelection = useCallback(() => setSelected(new Set()), [])

  const closeDialogs = () => {
    setNewFolderOpen(false)
    setRenameTarget(null)
    setDeleteTarget(null)
    setMoveTarget(null)
    setDetailsTarget(null)
  }

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDragging(false)
      if (e.dataTransfer.files?.length) {
        startUploads(e.dataTransfer.files)
      }
    },
    [startUploads],
  )

  const onLogout = () => {
    if (dirty && !confirm('You have unsaved changes. Log out anyway?')) return
    logout()
  }

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white">
              <DriveIcon className="h-5 w-5" />
            </div>
            <div className="hidden md:block">
              <p className="font-display text-lg font-semibold leading-none text-slate-900">
                FileShare
              </p>
              <p className="mt-0.5 max-w-56 truncate text-[11px] text-slate-500">
                {config ? `${config.owner}/${config.repo}` : ''}
              </p>
            </div>
          </div>

          <div className="relative min-w-0 flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search this folder"
              className="w-full rounded-full border border-slate-200 bg-slate-100 py-2 pl-9 pr-3 text-sm outline-none ring-sky-500 placeholder:text-slate-400 focus:bg-white focus:ring-2"
            />
          </div>

          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void saveChanges()}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold shadow-sm transition ${
              dirty
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'cursor-not-allowed bg-slate-100 text-slate-400'
            } disabled:opacity-70`}
            title={
              dirty
                ? `Push ${changeCount} local change(s) as one GitHub commit`
                : 'No unsaved changes'
            }
          >
            {saving ? (
              <Spinner className="h-4 w-4 text-white" />
            ) : (
              <SaveIcon className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">
              {saving ? 'Saving…' : 'Save changes'}
            </span>
            <span className="sm:hidden">{saving ? '…' : 'Save'}</span>
            {dirty && !saving && (
              <span className="rounded-md bg-emerald-800/40 px-1.5 py-0.5 text-[10px] font-bold">
                {changeCount}
              </span>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <Link
              to="/settings"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Settings"
            >
              <SettingsIcon className="h-5 w-5" />
            </Link>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Logout"
            >
              <LogoutIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        {(dirty || saving) && (
          <div className="border-t border-amber-100 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 sm:px-6">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
              <span>
                {saving
                  ? saveProgress || 'Saving to GitHub…'
                  : `${changeCount} unsaved change${changeCount === 1 ? '' : 's'} kept in this browser — not on GitHub yet.`}
              </span>
              {!saving && dirty && (
                <button
                  type="button"
                  onClick={() => void discardChanges()}
                  className="font-medium text-amber-800 underline-offset-2 hover:underline"
                >
                  Discard
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <main
        className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-5"
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <Breadcrumbs />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setNewFolderOpen(true)}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2"
            >
              <PlusIcon className="h-4 w-4" />
              <span className="hidden sm:inline">New folder</span>
              <span className="sm:hidden">Folder</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-primary inline-flex items-center gap-1.5 px-3 py-2"
            >
              <UploadIcon className="h-4 w-4" />
              Upload
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 hover:text-slate-800"
              aria-label="Refresh"
              disabled={loading || saving}
            >
              <RefreshIcon className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-2 ${viewMode === 'list' ? 'bg-slate-100 text-sky-700' : 'text-slate-500'}`}
                aria-label="List view"
              >
                <ListIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-2 ${viewMode === 'grid' ? 'bg-slate-100 text-sky-700' : 'text-slate-500'}`}
                aria-label="Grid view"
              >
                <GridIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {selectedItems.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm">
            <span className="font-medium text-sky-900">
              {selectedItems.length} selected
              <span className="hidden font-normal text-sky-700 sm:inline">
                {' '}
                ({describeItems(selectedItems)})
              </span>
            </span>
            {selectedItems.length < items.length && (
              <button
                type="button"
                onClick={toggleAll}
                className="text-sky-700 underline-offset-2 hover:underline"
              >
                Select all
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMoveTarget(selectedItems)}
                className="btn-secondary px-3 py-1.5"
              >
                Move
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(selectedItems)}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="rounded-lg p-1.5 text-sky-700 hover:bg-sky-100"
                aria-label="Clear selection"
                title="Clear selection"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div
          className={`relative rounded-xl transition ${
            dragging ? 'ring-2 ring-sky-500 ring-offset-2' : ''
          }`}
        >
          {dragging && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-sky-50/80 text-sm font-medium text-sky-800">
              Drop files to stage locally
            </div>
          )}
          <FileBrowser
            selected={selected}
            onToggleSelect={toggleSelect}
            onToggleAll={toggleAll}
            onPreview={setPreviewTarget}
            onRename={setRenameTarget}
            onDelete={(item) => setDeleteTarget([item])}
            onMove={(item) => setMoveTarget([item])}
            onDetails={setDetailsTarget}
          />
        </div>
      </main>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) startUploads(e.target.files)
          e.target.value = ''
        }}
      />

      {previewTarget && (
        <PreviewModal key={previewTarget.id} file={previewTarget} onClose={closePreview} />
      )}
      <UploadPanel />
      <Dialogs
        newFolderOpen={newFolderOpen}
        renameTarget={renameTarget}
        deleteTarget={deleteTarget}
        moveTarget={moveTarget}
        detailsTarget={detailsTarget}
        onClose={closeDialogs}
      />
    </div>
  )
}
