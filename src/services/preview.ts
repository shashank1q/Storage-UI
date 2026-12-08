import type { RawDownloadOptions } from '../github/client'
import { extensionOf } from '../lib/format'
import { Sha256Stream } from '../lib/sha256-stream'
import type { FileMeta } from '../types'

export interface ChunkReadOptions extends RawDownloadOptions {
  /** Skip the shared in-memory chunk cache (for one-off reads that should not push out other data). */
  noCache?: boolean
}

export type ReadChunk = (
  fileId: string,
  chunkName: string,
  options?: ChunkReadOptions,
) => Promise<ArrayBuffer>

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf'

/** Just enough of a file to decide how to preview it (also works for a File being uploaded). */
export type FileLike = Pick<FileMeta, 'name' | 'mime_type'>

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  oga: 'audio/ogg',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  pdf: 'application/pdf',
}

/** MIME type to preview with; falls back to the extension when the upload had none. */
export function previewMime(file: FileLike): string {
  const stored = file.mime_type?.toLowerCase() ?? ''
  if (/^(image|video|audio)\//.test(stored) || stored === 'application/pdf') return stored
  return EXTENSION_TYPES[extensionOf(file.name)] ?? (stored || 'application/octet-stream')
}

export function previewKind(file: FileLike): PreviewKind | null {
  const mime = previewMime(file)
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'pdf'
  return null
}

/** Kinds the browser plays by asking for byte ranges, so they can start before the download ends. */
export function isStreamable(kind: PreviewKind | null): boolean {
  return kind === 'video' || kind === 'audio'
}

/** HEIC/HEIF photos (iPhone default) that most browsers cannot draw directly. */
export function isHeic(file: FileLike): boolean {
  const mime = previewMime(file)
  return mime === 'image/heic' || mime === 'image/heif' || mime === 'image/heic-sequence'
}

/** Turns a HEIC blob into a JPEG the browser can show. The decoder is loaded only when needed. */
export async function convertHeic(blob: Blob, quality = 0.9): Promise<Blob> {
  const { heicTo } = await import('heic-to')
  return heicTo({ blob, type: 'image/jpeg', quality })
}

/** The blob to display for an image: converted when the browser cannot read the original format. */
export async function toDisplayableImage(file: FileLike, blob: Blob): Promise<Blob> {
  return isHeic(file) ? convertHeic(blob) : blob
}

/** Byte range [start, end] (inclusive) covered by chunk `index`. */
function chunkBounds(file: FileMeta, index: number): { start: number; end: number } {
  const start = index * file.chunk_size
  return { start, end: Math.min(start + file.chunk_size, file.size) - 1 }
}

/** Load every chunk (a few at a time, kept in order), verify the checksum and return a Blob. */
export async function loadWholeFile(
  file: FileMeta,
  readChunk: ReadChunk,
  onProgress: (loadedBytes: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const total = file.chunks.length
  const received = new Array<number>(total).fill(0)
  const parts = new Array<ArrayBuffer>(total)
  const report = () => onProgress(Math.min(file.size, received.reduce((a, b) => a + b, 0)))

  let next = 0
  const worker = async () => {
    while (next < total) {
      if (signal?.aborted) throw new DOMException('Preview closed', 'AbortError')
      const index = next++
      parts[index] = await readChunk(file.id, file.chunks[index]!, {
        signal,
        onProgress: (loaded) => {
          received[index] = loaded
          report()
        },
      })
      received[index] = parts[index]!.byteLength
      report()
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, total) }, worker))

  const hasher = new Sha256Stream()
  for (const part of parts) hasher.update(part)
  if (hasher.digestHex() !== file.checksum) {
    throw new Error('Checksum mismatch. The file may be corrupted.')
  }
  return new Blob(parts, { type: previewMime(file) })
}

export interface StreamReply {
  status: 206 | 416 | 502
  total: number
  mime: string
  start?: number
  end?: number
  bytes?: ArrayBuffer
}

/** Parse a `Range: bytes=…` header. Returns null for a header that cannot be satisfied. */
export function parseRange(
  header: string | null,
  total: number,
): { start: number; end: number } | null {
  if (total <= 0) return null
  if (!header) return { start: 0, end: total - 1 }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, from, to] = match
  if (from === '' && to === '') return null
  if (from === '') {
    const suffix = Number(to)
    if (suffix <= 0) return null
    return { start: Math.max(0, total - suffix), end: total - 1 }
  }
  const start = Number(from)
  const end = to === '' ? total - 1 : Math.min(Number(to), total - 1)
  if (start >= total || end < start) return null
  return { start, end }
}

const CACHED_CHUNKS = 4

/**
 * Answers the video player's byte-range requests from the file's chunks.
 * Each response stops at a chunk boundary; the player simply asks for the next range.
 */
export class StreamSession {
  readonly id: string
  readonly mime: string
  private file: FileMeta
  private readChunk: ReadChunk
  private cache = new Map<number, Promise<ArrayBuffer>>()
  private abort = new AbortController()

  constructor(file: FileMeta, readChunk: ReadChunk) {
    this.id = `${file.id}-${crypto.randomUUID()}`
    this.file = file
    this.mime = previewMime(file)
    this.readChunk = readChunk
  }

  private chunk(index: number): Promise<ArrayBuffer> {
    const cached = this.cache.get(index)
    if (cached) {
      this.cache.delete(index)
      this.cache.set(index, cached)
      return cached
    }
    const promise = this.readChunk(this.file.id, this.file.chunks[index]!, {
      signal: this.abort.signal,
    })
    promise.catch(() => this.cache.delete(index))
    this.cache.set(index, promise)
    while (this.cache.size > CACHED_CHUNKS) {
      this.cache.delete(this.cache.keys().next().value!)
    }
    return promise
  }

  async serve(rangeHeader: string | null): Promise<StreamReply> {
    const total = this.file.size
    const range = parseRange(rangeHeader, total)
    if (!range) return { status: 416, total, mime: this.mime }

    const index = Math.floor(range.start / this.file.chunk_size)
    const bounds = chunkBounds(this.file, index)
    const end = Math.min(range.end, bounds.end)

    let buffer: ArrayBuffer
    try {
      buffer = await this.chunk(index)
    } catch {
      return { status: 502, total, mime: this.mime }
    }
    // Start fetching the next chunk while this one plays.
    if (index + 1 < this.file.chunks.length) void this.chunk(index + 1).catch(() => {})

    return {
      status: 206,
      total,
      mime: this.mime,
      start: range.start,
      end,
      bytes: buffer.slice(range.start - bounds.start, end - bounds.start + 1),
    }
  }

  dispose() {
    this.abort.abort()
    this.cache.clear()
  }
}

const BASE = import.meta.env.BASE_URL
const STREAM_PATH = '__fileshare_stream/'
const sessions = new Map<string, StreamSession>()
let workerReady: Promise<boolean> | null = null

function onWorkerMessage(event: MessageEvent) {
  const data = event.data as { type?: string; streamId?: string; range?: string | null }
  const port = event.ports[0]
  if (data?.type !== 'fileshare-stream' || !port) return
  const session = data.streamId ? sessions.get(data.streamId) : undefined
  if (!session) {
    port.postMessage({ unknown: true })
    return
  }
  void session.serve(data.range ?? null).then((reply) => {
    port.postMessage(reply, reply.bytes ? [reply.bytes] : [])
  })
}

/** Registers the streaming service worker. False when this tab cannot use it. */
export function ensureStreamWorker(): Promise<boolean> {
  if (workerReady) return workerReady
  workerReady = (async () => {
    if (!('serviceWorker' in navigator)) return false
    try {
      navigator.serviceWorker.addEventListener('message', onWorkerMessage)
      navigator.serviceWorker.startMessages()
      await navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE })
      await navigator.serviceWorker.ready
      if (navigator.serviceWorker.controller) return true
      // First visit: the worker claims this tab right after it activates.
      return await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(!!navigator.serviceWorker.controller), 3000)
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            clearTimeout(timer)
            resolve(true)
          },
          { once: true },
        )
      })
    } catch {
      return false
    }
  })()
  return workerReady
}

export function openStream(session: StreamSession): { url: string; close: () => void } {
  sessions.set(session.id, session)
  return {
    url: `${BASE}${STREAM_PATH}${encodeURIComponent(session.id)}`,
    close: () => {
      sessions.delete(session.id)
      session.dispose()
    },
  }
}
