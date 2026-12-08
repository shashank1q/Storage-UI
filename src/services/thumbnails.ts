import { cacheGet, cacheSet } from '../lib/db'
import type { FileMeta } from '../types'
import {
  previewKind,
  previewMime,
  toDisplayableImage,
  type FileLike,
  type ReadChunk,
} from './preview'

/** Longest side, in pixels, of a saved thumbnail. */
export const THUMB_SIZE = 160
const THUMB_QUALITY = 0.6
/** Older uploads have no saved thumbnail; only small ones are worth downloading to make one. */
export const LEGACY_THUMB_MAX_BYTES = 2 * 1024 * 1024
/** Images above this are not decoded at upload time (a huge decode can freeze the tab). */
const UPLOAD_THUMB_MAX_IMAGE_BYTES = 100 * 1024 * 1024
const THUMB_CONCURRENCY = 4

/** Whether a thumbnail can be shown: it was saved at upload, or the file is small enough to build one. */
export function canThumbnail(file: FileMeta): boolean {
  if (file.thumbnail) return true
  const kind = previewKind(file)
  return (
    (kind === 'image' || kind === 'video') &&
    file.chunks.length === 1 &&
    file.size > 0 &&
    file.size <= LEGACY_THUMB_MAX_BYTES
  )
}

export interface ThumbnailStore {
  get(key: string): Promise<Blob | null>
  set(key: string, blob: Blob): Promise<void>
}

const idbStore: ThumbnailStore = {
  async get(key) {
    try {
      const entry = await cacheGet<Blob>(key)
      return entry?.data instanceof Blob ? entry.data : null
    } catch {
      return null
    }
  },
  async set(key, blob) {
    try {
      await cacheSet(key, blob)
    } catch {
      // A full or unavailable cache only costs a regeneration next time.
    }
  },
}

export interface ThumbnailLoaderOptions {
  store: ThumbnailStore
  generate: (file: FileMeta, readChunk: ReadChunk) => Promise<Blob>
  concurrency?: number
}

/** Thumbnails are keyed by file id + checksum, so a replaced file never shows a stale one. */
export function thumbnailKey(file: FileMeta): string {
  return `thumb|${file.id}|${file.checksum}`
}

export function createThumbnailLoader({
  store,
  generate,
  concurrency = THUMB_CONCURRENCY,
}: ThumbnailLoaderOptions) {
  const results = new Map<string, Promise<Blob | null>>()
  const waiting: Array<() => void> = []
  let running = 0

  const acquire = () =>
    new Promise<void>((resolve) => {
      const start = () => {
        running++
        resolve()
      }
      if (running < concurrency) start()
      else waiting.push(start)
    })
  const release = () => {
    running--
    waiting.shift()?.()
  }

  return {
    /** Resolves to a small image, or null when this file has no thumbnail. Never rejects. */
    load(file: FileMeta, readChunk: ReadChunk): Promise<Blob | null> {
      if (!canThumbnail(file)) return Promise.resolve(null)
      const key = thumbnailKey(file)
      const existing = results.get(key)
      if (existing) return existing

      const promise = (async () => {
        const stored = await store.get(key)
        if (stored) return stored
        await acquire()
        try {
          const blob = await generate(file, readChunk)
          await store.set(key, blob)
          return blob
        } catch {
          return null
        } finally {
          release()
        }
      })()
      results.set(key, promise)
      return promise
    },
  }
}

function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not encode thumbnail'))),
      'image/jpeg',
      THUMB_QUALITY,
    ),
  )
}

function drawScaled(source: CanvasImageSource, width: number, height: number) {
  const size = fitWithin(width, height, THUMB_SIZE)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(source, 0, 0, size.width, size.height)
  return canvasToJpeg(canvas)
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Image could not be decoded'))
    }
    image.src = url
  })
}

async function imageThumbnail(blob: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(blob)
    try {
      return await drawScaled(bitmap, bitmap.width, bitmap.height)
    } finally {
      bitmap.close()
    }
  } catch {
    // SVG and a few other formats are only readable through an <img> element.
    const image = await loadImageElement(blob)
    return drawScaled(image, image.naturalWidth || THUMB_SIZE, image.naturalHeight || THUMB_SIZE)
  }
}

function videoThumbnail(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.playsInline = true

  return new Promise<Blob>((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error('Video thumbnail timed out')), 15_000)
    const finish = () => {
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    }
    const fail = (error: Error) => {
      finish()
      reject(error)
    }
    video.onerror = () => fail(new Error('Video could not be decoded'))
    const capture = () => {
      drawScaled(video, video.videoWidth || THUMB_SIZE, video.videoHeight || THUMB_SIZE).then(
        (thumb) => {
          finish()
          resolve(thumb)
        },
        (error) => fail(error instanceof Error ? error : new Error('Thumbnail failed')),
      )
    }
    video.onloadeddata = () => {
      // Skip the first instant, which is often black.
      const target = Number.isFinite(video.duration) ? Math.min(1, video.duration / 10) : 0
      if (target > 0) video.currentTime = target
      else capture()
    }
    video.onseeked = capture
    video.src = url
  })
}

/** Builds a thumbnail from a file's original bytes. */
async function renderThumbnail(file: FileLike, blob: Blob): Promise<Blob> {
  if (previewKind(file) === 'video') return videoThumbnail(blob)
  return imageThumbnail(await toDisplayableImage(file, blob))
}

/**
 * Makes the small preview saved with a file at upload time, straight from the local file
 * (any size). Returns null for other file types or when the browser cannot decode it;
 * a missing thumbnail never blocks an upload.
 */
export async function createUploadThumbnail(file: File): Promise<Blob | null> {
  const like = { name: file.name, mime_type: file.type }
  const kind = previewKind(like)
  if (kind !== 'image' && kind !== 'video') return null
  if (typeof document === 'undefined') return null
  if (kind === 'image' && file.size > UPLOAD_THUMB_MAX_IMAGE_BYTES) return null
  try {
    return await renderThumbnail(like, new Blob([file], { type: previewMime(like) }))
  } catch {
    return null
  }
}

async function generateThumbnail(file: FileMeta, readChunk: ReadChunk): Promise<Blob> {
  // Normal case: a few KB saved at upload.
  if (file.thumbnail) {
    const data = await readChunk(file.id, file.thumbnail, { noCache: true })
    return new Blob([data], { type: 'image/jpeg' })
  }
  // Older small files: download once and shrink.
  const data = await readChunk(file.id, file.chunks[0]!, { noCache: true })
  return renderThumbnail(file, new Blob([data], { type: previewMime(file) }))
}

export const thumbnails = createThumbnailLoader({
  store: idbStore,
  generate: generateThumbnail,
})
