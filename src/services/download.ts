import { Sha256Stream } from '../lib/sha256-stream'
import { FileShareStorage } from '../github/storage'
import { sanitizeErrorMessage } from '../github/errors'
import type { Workspace } from './workspace'
import type { DownloadItem, FileMeta } from '../types'

export type DownloadProgressCallback = (item: DownloadItem) => void

/** Chunks fetched at once. Each stays in memory until it is written. */
export const DOWNLOAD_CONCURRENCY = 8

/**
 * Chrome reads a blob download after the click (it also runs a safety check first).
 * Revoking the object URL in that window fails the download with
 * "Check internet connection". Keep it alive long enough for large files.
 */
export function objectUrlRetainMs(byteLength: number): number {
  const extra = Math.ceil(Math.max(0, byteLength) / (1024 * 1024)) * 1000
  return Math.min(10 * 60_000, 60_000 + extra)
}

const retainedDownloads: Array<{ url: string; blob: Blob }> = []

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()

  const pin = { url, blob }
  retainedDownloads.push(pin)
  setTimeout(() => {
    URL.revokeObjectURL(url)
    const index = retainedDownloads.indexOf(pin)
    if (index >= 0) retainedDownloads.splice(index, 1)
  }, objectUrlRetainMs(blob.size))
}

type SaveFilePicker = (options?: {
  suggestedName?: string
}) => Promise<FileSystemFileHandle>

/** Ask where to save while the click is still active. Null falls back to a blob download. */
export async function chooseDownloadSink(
  filename: string,
): Promise<FileSystemWritableFileStream | null | 'cancelled'> {
  if (typeof window === 'undefined') return null
  const picker = (window as Window & { showSaveFilePicker?: SaveFilePicker })
    .showSaveFilePicker
  if (typeof picker !== 'function') return null
  try {
    // Must be called on window. A bare call throws "Illegal invocation", which
    // used to be swallowed so the save dialog only appeared after every chunk.
    const handle = await picker.call(window, { suggestedName: filename || 'download' })
    return await handle.createWritable()
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    return null
  }
}

export async function downloadFile(
  storage: FileShareStorage,
  fileMeta: FileMeta,
  onProgress: DownloadProgressCallback,
  options?: {
    signal?: AbortSignal
    workspace?: Workspace | null
    writable?: FileSystemWritableFileStream | null
  },
): Promise<void> {
  const item: DownloadItem = {
    fileId: fileMeta.id,
    name: fileMeta.name,
    size: fileMeta.size,
    status: 'fetching',
    progress: 0,
    loadedBytes: 0,
    completedChunks: 0,
    totalChunks: fileMeta.total_chunks,
  }

  const notify = (patch: Partial<DownloadItem>) => {
    Object.assign(item, patch)
    onProgress({ ...item })
  }

  // Byte progress arrives many times per second; limit UI updates.
  let lastNotify = 0
  const notifyThrottled = (patch: Partial<DownloadItem>) => {
    Object.assign(item, patch)
    const t = Date.now()
    if (t - lastNotify >= 100) {
      lastNotify = t
      onProgress({ ...item })
    }
  }

  const writable = options?.writable ?? null
  const memoryChunks: Blob[] = []
  const hasher = new Sha256Stream()
  const signal = options?.signal
  const workspace = options?.workspace
  let writableSettled = false

  const failWritable = async () => {
    if (!writable || writableSettled) return
    writableSettled = true
    await writable.abort().catch(() => {})
  }

  const total = fileMeta.chunks.length
  const received = new Array<number>(total).fill(0)
  const fetching = new AbortController()
  const abortFetches = () => fetching.abort()
  signal?.addEventListener('abort', abortFetches)

  const fetchChunk = (index: number): Promise<ArrayBuffer> => {
    const chunkName = fileMeta.chunks[index]!
    const opts = {
      signal: fetching.signal,
      onProgress: (loaded: number) => {
        received[index] = loaded
        const sum = received.reduce((a, b) => a + b, 0)
        notifyThrottled({
          loadedBytes: Math.min(sum, fileMeta.size),
          progress: Math.min(95, Math.round((sum / Math.max(fileMeta.size, 1)) * 95)),
        })
      },
    }
    return workspace
      ? workspace.getChunkData(fileMeta.id, chunkName, opts)
      : storage.downloadChunk(fileMeta.id, chunkName, opts)
  }

  try {
    notify({ status: 'fetching' })

    // Keep a few chunks in flight, but consume them strictly in order.
    // With a save stream, each finished chunk is appended there. Otherwise the
    // chunks stay in memory until the whole file can be handed to the browser.
    const pending = new Map<number, Promise<ArrayBuffer>>()
    let nextToStart = 0
    const fill = (written: number) => {
      while (nextToStart < total && nextToStart - written < DOWNLOAD_CONCURRENCY) {
        const promise = fetchChunk(nextToStart)
        promise.catch(() => {}) // surfaced when awaited in order
        pending.set(nextToStart, promise)
        nextToStart++
      }
    }

    fill(0)
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new Error('Download cancelled')
      const buffer = await pending.get(i)!
      pending.delete(i)
      fill(i + 1)

      hasher.update(buffer)
      if (writable) await writable.write(buffer)
      else memoryChunks.push(new Blob([buffer]))

      received[i] = buffer.byteLength
      notify({
        completedChunks: i + 1,
        loadedBytes: Math.min(
          received.reduce((a, b) => a + b, 0),
          fileMeta.size,
        ),
      })
    }

    if (signal?.aborted) throw new Error('Download cancelled')
    notify({ status: 'verifying', progress: 96, loadedBytes: fileMeta.size })

    const hash = hasher.digestHex()
    if (hash !== fileMeta.checksum) {
      throw new Error('Checksum mismatch. The downloaded file may be corrupted.')
    }

    notify({ status: 'reconstructing', progress: 94 })
    const filename = fileMeta.original_name || fileMeta.name

    if (writable) {
      await writable.close()
      writableSettled = true
    } else {
      const mime = fileMeta.mime_type || 'application/octet-stream'
      triggerBrowserDownload(new Blob(memoryChunks, { type: mime }), filename)
    }

    notify({ status: 'saving', progress: 97 })
    notify({ status: 'completed', progress: 100 })
  } catch (error) {
    abortFetches()
    await failWritable()
    const cancelled =
      signal?.aborted === true ||
      (error instanceof DOMException && error.name === 'AbortError') ||
      (error instanceof Error && error.message === 'Download cancelled')
    notify(
      cancelled
        ? { status: 'cancelled', error: undefined }
        : { status: 'failed', error: sanitizeErrorMessage(error) },
    )
    throw error
  } finally {
    signal?.removeEventListener('abort', abortFetches)
  }
}
