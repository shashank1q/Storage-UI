import { useEffect, useState } from 'react'
import { Modal } from '../common/Modal'
import { Spinner } from '../common/Spinner'
import { useDrive } from '../../context/drive-context'
import { formatBytes, formatDate } from '../../lib/format'
import { folderPathNames } from '../../lib/folderTree'
import { blockedMoveTargets, describeItems } from '../../lib/selection'
import { FolderPicker } from './FolderPicker'
import type { DriveItem, FileMeta, FolderMeta } from '../../types'

interface DialogsProps {
  renameTarget: DriveItem | null
  deleteTarget: DriveItem[] | null
  moveTarget: DriveItem[] | null
  detailsTarget: DriveItem | null
  newFolderOpen: boolean
  onClose: () => void
}

export function Dialogs({
  renameTarget,
  deleteTarget,
  moveTarget,
  detailsTarget,
  newFolderOpen,
  onClose,
}: DialogsProps) {
  const {
    createNewFolder,
    renameItem,
    removeItems,
    moveItems,
    getFileDetails,
    listAllFolders,
    currentFolderId,
  } = useDrive()

  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadedDetails, setLoadedDetails] = useState<FileMeta | null>(null)
  const [folders, setFolders] = useState<FolderMeta[]>([])
  const [foldersLoaded, setFoldersLoaded] = useState(false)
  const [moveTo, setMoveTo] = useState<string>('root')

  // Reset the form when a different dialog opens. This adjusts state while rendering,
  // which avoids the extra render an effect would cause.
  const [formFor, setFormFor] = useState<{ rename: DriveItem | null; newFolder: boolean }>({
    rename: null,
    newFolder: false,
  })
  if (formFor.rename !== renameTarget || formFor.newFolder !== newFolderOpen) {
    setFormFor({ rename: renameTarget, newFolder: newFolderOpen })
    if (renameTarget) setName(renameTarget.meta.name)
    if (newFolderOpen) setName('')
    setError(null)
  }

  const [moveFor, setMoveFor] = useState<DriveItem[] | null>(null)
  if (moveFor !== moveTarget) {
    setMoveFor(moveTarget)
    if (moveTarget) {
      setMoveTo('root')
      setFoldersLoaded(false)
    }
  }

  // Details of the file being shown; ignore results that belong to a previous file.
  const details =
    detailsTarget?.kind === 'file' && loadedDetails?.id === detailsTarget.meta.id
      ? loadedDetails
      : null

  useEffect(() => {
    if (!detailsTarget || detailsTarget.kind !== 'file') return
    let cancelled = false
    void getFileDetails(detailsTarget.meta.id)
      .then((result) => {
        if (!cancelled) setLoadedDetails(result)
      })
      .catch(() => {
        if (!cancelled) setLoadedDetails(null)
      })
    return () => {
      cancelled = true
    }
  }, [detailsTarget, getFileDetails])

  useEffect(() => {
    if (!moveTarget) return
    let cancelled = false
    void listAllFolders()
      .then((result) => {
        if (!cancelled) setFolders(result)
      })
      .catch(() => {
        if (!cancelled) setFolders([])
      })
      .finally(() => {
        if (!cancelled) setFoldersLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [moveTarget, listAllFolders])

  const blockedDestinations = blockedMoveTargets(
    (moveTarget ?? []).filter((item) => item.kind === 'folder').map((item) => item.meta.id),
    folders,
  )

  const submitNewFolder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await createNewFolder(name.trim())
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create folder')
    } finally {
      setBusy(false)
    }
  }

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!renameTarget || !name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await renameItem(renameTarget.kind, renameTarget.meta.id, name.trim())
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rename failed')
    } finally {
      setBusy(false)
    }
  }

  const submitDelete = async () => {
    if (!deleteTarget) return
    setBusy(true)
    setError(null)
    try {
      await removeItems(deleteTarget)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setBusy(false)
    }
  }

  const submitMove = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!moveTarget) return
    setBusy(true)
    setError(null)
    try {
      const dest = moveTo === 'root' ? null : moveTo
      await moveItems(moveTarget, dest)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Move failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Modal open={newFolderOpen} title="New folder" onClose={onClose}>
        <form onSubmit={(e) => void submitNewFolder(e)} className="space-y-4">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Folder name"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none ring-sky-500 focus:ring-2"
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? <Spinner className="h-4 w-4 text-white" /> : 'Create'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={!!renameTarget} title="Rename" onClose={onClose}>
        <form onSubmit={(e) => void submitRename(e)} className="space-y-4">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none ring-sky-500 focus:ring-2"
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? <Spinner className="h-4 w-4 text-white" /> : 'Save'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleteTarget}
        title={
          deleteTarget && deleteTarget.length > 1
            ? `Delete ${deleteTarget.length} items`
            : `Delete ${deleteTarget?.[0]?.kind ?? ''}`
        }
        onClose={onClose}
      >
        <div className="space-y-4">
          {deleteTarget && deleteTarget.length > 1 ? (
            <>
              <p className="text-sm text-slate-600">
                Delete <strong>{describeItems(deleteTarget)}</strong> and their stored
                chunks?
                {deleteTarget.some((item) => item.kind === 'folder') &&
                  ' Folders are deleted together with everything inside them.'}
              </p>
              <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                {deleteTarget.map((item) => (
                  <li key={`${item.kind}-${item.meta.id}`} className="truncate">
                    {item.meta.name}
                  </li>
                ))}
              </ul>
            </>
          ) : deleteTarget?.[0]?.kind === 'folder' ? (
            <p className="text-sm text-slate-600">
              Delete <strong>{deleteTarget[0].meta.name}</strong> and all nested
              folders, files, and stored chunks? This cannot be undone from the
              application.
            </p>
          ) : (
            <p className="text-sm text-slate-600">
              Delete <strong>{deleteTarget?.[0]?.meta.name}</strong> and its stored
              chunks?
            </p>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void submitDelete()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busy ? <Spinner className="h-4 w-4 text-white" /> : 'Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!moveTarget}
        title={moveTarget && moveTarget.length > 1 ? `Move ${moveTarget.length} items to` : 'Move to'}
        onClose={onClose}
      >
        <form onSubmit={(e) => void submitMove(e)} className="space-y-4">
          {foldersLoaded ? (
            <>
              <FolderPicker
                folders={folders}
                value={moveTo}
                onChange={setMoveTo}
                disabledIds={blockedDestinations}
                currentId={currentFolderId}
              />
              <p className="truncate text-xs text-slate-500">
                Move to:{' '}
                <span className="font-medium text-slate-700">
                  {folderPathNames(moveTo === 'root' ? null : moveTo, folders).join(' › ')}
                </span>
              </p>
            </>
          ) : (
            <div className="flex h-24 items-center justify-center">
              <Spinner className="h-5 w-5 text-sky-600" />
            </div>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? <Spinner className="h-4 w-4 text-white" /> : 'Move'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={!!detailsTarget && detailsTarget.kind === 'file'} title="File details" onClose={onClose} wide>
        {details ? (
          <dl className="space-y-2 text-sm">
            <Row label="Name" value={details.name} />
            <Row label="Size" value={formatBytes(details.size)} />
            <Row label="Type" value={details.mime_type || '—'} />
            <Row label="Chunks" value={String(details.total_chunks)} />
            <Row label="Checksum" value={details.checksum} mono />
            <Row label="Created" value={formatDate(details.created_at)} />
            <Row label="File ID" value={details.id} mono />
          </dl>
        ) : (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}
      </Modal>
    </>
  )
}

function Row({
  label,
  value,
  mono,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className={`break-all text-slate-900 ${mono ? 'font-mono text-xs' : ''}`}>
        {value}
      </dd>
    </div>
  )
}
