import { useEffect } from 'react'
import { useDrive } from '../../context/drive-context'
import { AUTO_CLEAR_MS, isDismissible, readyToAutoClear } from '../../services/transfers'
import { formatBytes } from '../../lib/format'
import { ProgressBar } from '../common/ProgressBar'
import { CloseIcon } from '../common/Icons'

export function UploadPanel() {
  const {
    uploads,
    downloads,
    retryUpload,
    retryDownload,
    cancelUpload,
    cancelDownload,
    clearFinishedUploads,
  } = useDrive()

  const active = [
    ...uploads.map((u) => ({
      key: u.localId,
      name: u.name,
      size: u.size,
      progress: u.progress,
      status: u.status,
      error: u.error,
      kind: 'upload' as const,
      totalChunks: u.totalChunks,
      completedChunks: u.completedChunks,
      loadedBytes: undefined as number | undefined,
    })),
    ...downloads
      .filter((d) => d.status !== 'completed')
      .map((d) => ({
        key: d.fileId,
        name: d.name,
        size: d.size,
        progress: d.progress,
        status: d.status,
        error: d.error,
        kind: 'download' as const,
        totalChunks: d.totalChunks,
        completedChunks: d.completedChunks,
        loadedBytes: d.loadedBytes,
      })),
  ]

  // Once everything has stopped, let the finished entries show 100% briefly, then remove them.
  const autoClear = readyToAutoClear(uploads, downloads)
  useEffect(() => {
    if (!autoClear) return
    const timer = setTimeout(clearFinishedUploads, AUTO_CLEAR_MS)
    return () => clearTimeout(timer)
  }, [autoClear, clearFinishedUploads])

  if (active.length === 0) return null

  const canClear = active.some((item) => isDismissible(item.status))

  return (
    <div className="fixed inset-x-3 bottom-3 z-60 max-w-sm rounded-xl border border-slate-200 bg-white shadow-xl sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-full">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-900">Transfers</h3>
        <button
          type="button"
          onClick={() => clearFinishedUploads()}
          disabled={!canClear}
          className="text-xs text-slate-500 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-slate-500"
        >
          Clear completed
        </button>
      </div>
      <ul className="max-h-72 space-y-3 overflow-y-auto p-4">
        {active.map((item) => (
          <li key={item.key} className="space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">
                  {item.name}
                </p>
                <p className="text-xs text-slate-500">
                  {item.kind === 'upload'
                    ? item.status === 'completed'
                      ? 'Staged locally'
                      : 'Staging'
                    : 'Download'}
                  {item.loadedBytes !== undefined ? (
                    <>
                      {' · '}
                      <span className="tabular-nums">
                        {formatBytes(item.loadedBytes)} / {formatBytes(item.size)}
                      </span>
                      {' · '}
                      <span className="font-medium tabular-nums text-slate-700">
                        {Math.min(100, Math.round(item.progress))}%
                      </span>
                    </>
                  ) : (
                    <>
                      {' · '}
                      {formatBytes(item.size)}
                      {item.totalChunks > 1 &&
                        ` · ${item.completedChunks}/${item.totalChunks} chunks`}
                    </>
                  )}
                  {item.status !== 'completed' && ` · ${item.status}`}
                </p>
              </div>
              {item.status !== 'completed' &&
                item.status !== 'failed' &&
                item.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() =>
                      item.kind === 'upload'
                        ? cancelUpload(item.key)
                        : cancelDownload(item.key)
                    }
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={item.kind === 'upload' ? 'Cancel upload' : 'Cancel download'}
                  >
                    <CloseIcon className="h-4 w-4" />
                  </button>
                )}
            </div>
            <ProgressBar value={item.progress} />
            {item.error && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-red-600">{item.error}</p>
                {item.status === 'failed' && (
                  <button
                    type="button"
                    onClick={() =>
                      item.kind === 'upload'
                        ? retryUpload(item.key)
                        : retryDownload(item.key)
                    }
                    className="shrink-0 text-xs font-medium text-sky-700 hover:underline"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
