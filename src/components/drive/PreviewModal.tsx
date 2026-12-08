import { useEffect, useState } from 'react'
import { useDrive } from '../../context/drive-context'
import { formatBytes } from '../../lib/format'
import {
  ensureStreamWorker,
  isStreamable,
  loadWholeFile,
  openStream,
  previewKind,
  StreamSession,
  toDisplayableImage,
} from '../../services/preview'
import { sanitizeErrorMessage } from '../../github/errors'
import type { FileMeta } from '../../types'
import { CloseIcon, DownloadIcon } from '../common/Icons'
import { FileTypeIcon } from '../common/FileTypeIcon'
import { Spinner } from '../common/Spinner'

/** Images and PDFs are held in memory while previewing; bigger files should be downloaded. */
export const PREVIEW_MAX_BLOB_BYTES = 200 * 1000 * 1000

interface PreviewModalProps {
  file: FileMeta
  onClose: () => void
}

export function PreviewModal({ file, onClose }: PreviewModalProps) {
  const { readChunk, startDownload } = useDrive()
  const kind = previewKind(file)
  const [src, setSrc] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(0)
  const [converting, setConverting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!kind) return

    let cancelled = false
    let cleanup = () => {}
    const abort = new AbortController()

    const loadAsBlob = async () => {
      if (file.size > PREVIEW_MAX_BLOB_BYTES) {
        setError(
          `This file is too large to preview here (${formatBytes(file.size)}). Download it instead.`,
        )
        return
      }
      let blob = await loadWholeFile(file, readChunk, setLoaded, abort.signal)
      if (kind === 'image') {
        setConverting(true)
        blob = await toDisplayableImage(file, blob)
      }
      if (cancelled) return
      const url = URL.createObjectURL(blob)
      cleanup = () => URL.revokeObjectURL(url)
      setSrc(url)
    }

    void (async () => {
      try {
        if (isStreamable(kind) && (await ensureStreamWorker())) {
          if (cancelled) return
          const stream = openStream(new StreamSession(file, readChunk))
          cleanup = stream.close
          setSrc(stream.url)
        } else {
          await loadAsBlob()
        }
      } catch (err) {
        if (!cancelled) setError(sanitizeErrorMessage(err))
      }
    })()

    return () => {
      cancelled = true
      abort.abort()
      cleanup()
    }
  }, [file, kind, readChunk])

  const percent = file.size > 0 ? Math.round((loaded / file.size) * 100) : 0

  const compact = kind === null || kind === 'audio'
  // Videos fill the whole body (letterboxed in black) instead of sitting at their natural size.
  const videoPlaying = kind === 'video' && !!src && !error

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${file.name}`}
      onClick={onClose}
    >
      <div
        className={`flex w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${
          compact ? 'max-w-lg' : 'h-[85vh] max-w-5xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <FileTypeIcon
            name={file.name}
            mimeType={file.mime_type}
            className="h-6 w-6 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{file.name}</p>
            <p className="text-xs text-slate-500">{formatBytes(file.size)}</p>
          </div>
          <button
            type="button"
            onClick={() => void startDownload(file.id, file.name)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-2 text-sm font-medium text-white hover:bg-sky-700"
          >
            <DownloadIcon className="h-4 w-4" />
            Download
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close preview"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <div
          className={`flex min-h-0 flex-1 items-center justify-center ${
            videoPlaying ? 'bg-black' : 'bg-slate-50'
          } ${compact ? 'px-6 py-10' : videoPlaying ? 'p-0' : 'p-4'}`}
        >
          {!kind ? (
            <Message>
              <FileTypeIcon
                name={file.name}
                mimeType={file.mime_type}
                className="mx-auto mb-3 h-14 w-14"
              />
              <p className="font-medium text-slate-800">No preview available</p>
              <p className="mt-1 text-slate-500">
                This file type can&apos;t be previewed. Use Download to save it.
              </p>
            </Message>
          ) : error ? (
            <Message>{error}</Message>
          ) : !src ? (
            <div className="flex flex-col items-center gap-3 text-sm text-slate-600">
              <Spinner className="h-8 w-8 text-sky-600" />
              {converting ? (
                <span>Converting for display…</span>
              ) : (
                loaded > 0 && (
                  <span>
                    {formatBytes(loaded)} / {formatBytes(file.size)} · {percent}%
                  </span>
                )
              )}
            </div>
          ) : kind === 'image' ? (
            <img
              src={src}
              alt={file.name}
              className="max-h-full max-w-full rounded object-contain"
              onError={() => setError('This image format cannot be shown in your browser.')}
            />
          ) : kind === 'pdf' ? (
            <iframe src={src} title={file.name} className="h-full w-full rounded bg-white" />
          ) : kind === 'audio' ? (
            <audio
              src={src}
              controls
              autoPlay
              className="w-full"
              onError={() =>
                setError(
                  'This audio format cannot be played in your browser. Download it to listen.',
                )
              }
            />
          ) : (
            <video
              src={src}
              controls
              autoPlay
              playsInline
              className="h-full w-full object-contain"
              onError={(e) => {
                const code = e.currentTarget.error?.code
                setError(
                  code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
                    ? 'This video format cannot be played in your browser. Download it to watch.'
                    : 'The video stopped loading. Close and reopen the preview to try again.',
                )
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function Message({ children }: { children: React.ReactNode }) {
  return <div className="max-w-sm text-center text-sm text-slate-600">{children}</div>
}
