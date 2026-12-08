import { useEffect, useRef, useState } from 'react'
import { useDrive } from '../../context/drive-context'
import { formatBytes, formatDate } from '../../lib/format'
import {
  DownloadIcon,
  FolderIcon,
  MoreIcon,
} from '../common/Icons'
import { FileTypeIcon } from '../common/FileTypeIcon'
import { itemKey } from '../../lib/selection'
import { FileThumb } from './FileThumb'
import type { DriveItem, FileMeta } from '../../types'

interface FileBrowserProps {
  selected: ReadonlySet<string>
  onToggleSelect: (item: DriveItem) => void
  /** Selects every listed item, or clears the selection when all are already selected. */
  onToggleAll: () => void
  onPreview: (file: FileMeta) => void
  onRename: (item: DriveItem) => void
  onDelete: (item: DriveItem) => void
  onMove: (item: DriveItem) => void
  onDetails: (item: DriveItem) => void
}

export function FileBrowser({
  selected,
  onToggleSelect,
  onToggleAll,
  onPreview,
  onRename,
  onDelete,
  onMove,
  onDetails,
}: FileBrowserProps) {
  const {
    items,
    loading,
    viewMode,
    navigateTo,
    startDownload,
  } = useDrive()
  const [menu, setMenu] = useState<{ item: DriveItem; x: number; y: number } | null>(
    null,
  )
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null)
      }
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [])

  const selecting = selected.size > 0
  const allSelected = items.length > 0 && items.every((item) => selected.has(itemKey(item)))

  // Folders open with one click and files open in the preview on double-click,
  // except while something is selected: then a click only toggles the selection.
  const onClickItem = (item: DriveItem) => {
    if (selecting) onToggleSelect(item)
    else if (item.kind === 'folder') void navigateTo(item.meta.id)
  }

  const onDoubleClickItem = (item: DriveItem) => {
    if (selecting) return
    if (item.kind === 'file') onPreview(item.meta)
  }

  const download = (e: React.MouseEvent, file: FileMeta) => {
    e.stopPropagation()
    void startDownload(file.id, file.name)
  }

  const openMenu = (e: React.MouseEvent, item: DriveItem) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ item, x: e.clientX, y: e.clientY })
  }

  if (loading && items.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-500">
        Loading…
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/80 text-center">
        <FolderIcon className="mb-3 h-10 w-10 text-slate-300" />
        <p className="text-sm font-medium text-slate-700">This folder is empty</p>
        <p className="mt-1 text-xs text-slate-500">
          Upload files or create a folder to get started.
        </p>
      </div>
    )
  }

  return (
    <>
      {viewMode === 'list' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                {selecting && (
                  <th className="w-10 py-3 pl-4 pr-0">
                    <SelectBox
                      checked={allSelected}
                      indeterminate={!allSelected}
                      onChange={onToggleAll}
                      label="Select all"
                    />
                  </th>
                )}
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="hidden px-4 py-3 font-medium sm:table-cell">Size</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Modified</th>
                <th className="w-24 px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={`${item.kind}-${item.meta.id}`}
                  className={`group border-b border-slate-100 last:border-0 hover:bg-sky-50/50 ${
                    selected.has(itemKey(item)) ? 'bg-sky-50' : ''
                  }`}
                  onDoubleClick={() => onDoubleClickItem(item)}
                  onContextMenu={(e) => openMenu(e, item)}
                >
                  {selecting && (
                    <td className="relative w-10 py-3 pl-4 pr-0">
                      {selected.has(itemKey(item)) && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 w-1 rounded-r bg-sky-500"
                        />
                      )}
                      <SelectBox
                        checked={selected.has(itemKey(item))}
                        onChange={() => onToggleSelect(item)}
                        label={`Select ${item.meta.name}`}
                      />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      className="flex max-w-full items-center gap-3 text-left"
                      onClick={() => onClickItem(item)}
                    >
                      {item.kind === 'folder' ? (
                        <FolderIcon className="h-5 w-5 shrink-0 text-amber-500" />
                      ) : (
                        <FileThumb
                          file={item.meta}
                          className="h-9 w-9 rounded-md bg-sky-50"
                          fallback={
                            <FileTypeIcon
                              name={item.meta.name}
                              mimeType={item.meta.mime_type}
                              className="h-5 w-5"
                            />
                          }
                        />
                      )}
                      <span className="truncate font-medium text-slate-800">
                        {item.meta.name}
                      </span>
                    </button>
                  </td>
                  <td className="hidden px-4 py-3 text-slate-500 sm:table-cell">
                    {item.kind === 'file' ? formatBytes(item.meta.size) : '—'}
                  </td>
                  <td className="hidden px-4 py-3 text-slate-500 md:table-cell">
                    {formatDate(item.meta.updated_at ?? item.meta.created_at)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-3">
                    {item.kind === 'file' && (
                      <button
                        type="button"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-sky-700"
                        onClick={(e) => download(e, item.meta)}
                        aria-label={`Download ${item.meta.name}`}
                        title="Download"
                      >
                        <DownloadIcon className="h-5 w-5" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      onClick={(e) => openMenu(e, item)}
                      aria-label="Actions"
                    >
                      <MoreIcon className="h-5 w-5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((item) => (
            <div
              key={`${item.kind}-${item.meta.id}`}
              className={`group relative flex flex-col overflow-hidden rounded-xl border bg-white hover:shadow-sm ${
                selected.has(itemKey(item))
                  ? 'border-sky-500 bg-sky-50'
                  : 'border-slate-200 hover:border-sky-300'
              }`}
              onDoubleClick={() => onDoubleClickItem(item)}
              onContextMenu={(e) => openMenu(e, item)}
            >
              {selecting && (
                <span className="absolute left-2 top-2 z-10 flex">
                  <SelectBox
                    overlay
                    checked={selected.has(itemKey(item))}
                    onChange={() => onToggleSelect(item)}
                    label={`Select ${item.meta.name}`}
                  />
                </span>
              )}
              <button
                type="button"
                className="block w-full text-left"
                onClick={() => onClickItem(item)}
              >
                {item.kind === 'folder' ? (
                  <span className="flex aspect-4/3 w-full items-center justify-center bg-amber-50">
                    <FolderIcon className="h-14 w-14 text-amber-500" />
                  </span>
                ) : (
                  <FileThumb
                    file={item.meta}
                    fit="contain"
                    className="aspect-4/3 w-full bg-slate-100"
                    fallback={
                      <FileTypeIcon
                        name={item.meta.name}
                        mimeType={item.meta.mime_type}
                        className="h-14 w-14"
                      />
                    }
                  />
                )}
              </button>
              <div className="flex items-center gap-1 border-t border-slate-100 px-3 py-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => onClickItem(item)}
                >
                  <span className="block truncate text-sm font-medium text-slate-800">
                    {item.meta.name}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {item.kind === 'file' ? formatBytes(item.meta.size) : 'Folder'}
                  </span>
                </button>
                {item.kind === 'file' && (
                  <button
                    type="button"
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-sky-700"
                    onClick={(e) => download(e, item.meta)}
                    aria-label={`Download ${item.meta.name}`}
                    title="Download"
                  >
                    <DownloadIcon className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  onClick={(e) => openMenu(e, item)}
                  aria-label="Actions"
                >
                  <MoreIcon className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {menu && (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-40 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
          style={{
            left: Math.min(menu.x, window.innerWidth - 180),
            top: Math.min(menu.y, window.innerHeight - 220),
          }}
        >
          {menu.item.kind === 'folder' ? (
            <MenuItem
              label="Open"
              onClick={() => {
                void navigateTo(menu.item.meta.id)
                setMenu(null)
              }}
            />
          ) : (
            <>
              <MenuItem
                label="Open"
                onClick={() => {
                  onPreview(menu.item.meta as FileMeta)
                  setMenu(null)
                }}
              />
              <MenuItem
                label="Download"
                onClick={() => {
                  void startDownload(menu.item.meta.id, menu.item.meta.name)
                  setMenu(null)
                }}
              />
            </>
          )}
          <MenuItem
            label={selected.has(itemKey(menu.item)) ? 'Deselect' : 'Select'}
            onClick={() => {
              onToggleSelect(menu.item)
              setMenu(null)
            }}
          />
          <MenuItem
            label="Rename"
            onClick={() => {
              onRename(menu.item)
              setMenu(null)
            }}
          />
          <MenuItem
            label="Move"
            onClick={() => {
              onMove(menu.item)
              setMenu(null)
            }}
          />
          {menu.item.kind === 'file' && (
            <MenuItem
              label="Details"
              onClick={() => {
                onDetails(menu.item)
                setMenu(null)
              }}
            />
          )}
          <MenuItem
            label="Delete"
            danger
            onClick={() => {
              onDelete(menu.item)
              setMenu(null)
            }}
          />
        </div>
      )}
    </>
  )
}

function SelectBox({
  checked,
  indeterminate,
  onChange,
  label,
  overlay,
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: () => void
  label: string
  /** Sits on top of a thumbnail: a translucent disc stays visible on any picture. */
  overlay?: boolean
}) {
  const filled = checked || !!indeterminate
  return (
    <label
      className="relative inline-flex h-6 w-6 cursor-pointer items-center justify-center"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={checked}
        ref={(el) => {
          if (el) el.indeterminate = !!indeterminate
        }}
        onChange={onChange}
        aria-label={label}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`flex h-5 w-5 items-center justify-center rounded-full border-2 shadow-sm transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-300 peer-focus-visible:ring-offset-1 ${
          filled
            ? 'border-sky-600 bg-sky-600 text-white'
            : overlay
              ? 'border-white bg-black/30 text-transparent backdrop-blur-sm hover:bg-black/45'
              : 'border-slate-300 bg-white text-transparent hover:border-sky-500'
        }`}
      >
        <svg
          viewBox="0 0 20 20"
          className={`h-3 w-3 transition-transform duration-150 ${filled ? 'scale-100' : 'scale-0'}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={indeterminate && !checked ? 'M5 10h10' : 'M4.5 10.5l3.5 3.5 7.5-8'} />
        </svg>
      </span>
    </label>
  )
}

function MenuItem({
  label,
  onClick,
  danger,
}: {
  label: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${
        danger ? 'text-red-600' : 'text-slate-700'
      }`}
    >
      {label}
    </button>
  )
}
