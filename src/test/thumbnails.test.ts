import { describe, expect, it, vi } from 'vitest'
import type { FileMeta } from '../types'
import {
  LEGACY_THUMB_MAX_BYTES,
  THUMB_SIZE,
  canThumbnail,
  createThumbnailLoader,
  createUploadThumbnail,
  thumbnailKey,
  type ThumbnailStore,
} from '../services/thumbnails'
import type { ReadChunk } from '../services/preview'

function file(overrides: Partial<FileMeta> = {}): FileMeta {
  return {
    id: 'file_1',
    name: 'photo.jpg',
    original_name: 'photo.jpg',
    mime_type: 'image/jpeg',
    size: 1000,
    folder_id: 'root',
    total_chunks: 1,
    chunk_size: 16 * 1024 * 1024,
    chunks: ['part_0'],
    checksum: 'abc',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function memoryStore(): ThumbnailStore & { data: Map<string, Blob> } {
  const data = new Map<string, Blob>()
  return {
    data,
    get: async (key) => data.get(key) ?? null,
    set: async (key, blob) => void data.set(key, blob),
  }
}

const readChunk: ReadChunk = async () => new ArrayBuffer(0)

describe('thumbnail size', () => {
  it('is 160 px', () => {
    expect(THUMB_SIZE).toBe(160)
  })
})

describe('canThumbnail', () => {
  it('is true for any file with a saved thumbnail, whatever its size or chunk count', () => {
    expect(
      canThumbnail(
        file({ thumbnail: 'thumb.jpg', size: 5_000_000_000, chunks: ['a', 'b'], total_chunks: 2 }),
      ),
    ).toBe(true)
  })

  it('allows only small single-chunk images and videos without a saved thumbnail', () => {
    expect(canThumbnail(file())).toBe(true)
    expect(canThumbnail(file({ name: 'a.heic', mime_type: '' }))).toBe(true)
    expect(canThumbnail(file({ name: 'a.mp4', mime_type: 'video/mp4' }))).toBe(true)
    expect(canThumbnail(file({ size: LEGACY_THUMB_MAX_BYTES + 1 }))).toBe(false)
    expect(canThumbnail(file({ chunks: ['a', 'b'], total_chunks: 2 }))).toBe(false)
    expect(canThumbnail(file({ size: 0 }))).toBe(false)
  })

  it('skips other file types without a saved thumbnail', () => {
    expect(canThumbnail(file({ name: 'a.pdf', mime_type: 'application/pdf' }))).toBe(false)
    expect(canThumbnail(file({ name: 'a.zip', mime_type: 'application/zip' }))).toBe(false)
  })
})

describe('createUploadThumbnail', () => {
  it('returns null for files that are not images or videos', async () => {
    expect(await createUploadThumbnail(new File(['x'], 'a.txt', { type: 'text/plain' }))).toBeNull()
    expect(await createUploadThumbnail(new File(['x'], 'a.zip'))).toBeNull()
  })

  it('returns null instead of throwing when the browser cannot draw it', async () => {
    // Node has no canvas/document, so decoding is unavailable here.
    expect(await createUploadThumbnail(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull()
  })
})

describe('createThumbnailLoader', () => {
  it('fetches the saved thumbnail once, stores it and reuses it', async () => {
    const store = memoryStore()
    const generate = vi.fn(async () => new Blob(['thumb']))
    const first = createThumbnailLoader({ store, generate })
    const withThumb = file({ thumbnail: 'thumb.jpg' })

    expect(await first.load(withThumb, readChunk)).toBeInstanceOf(Blob)
    await first.load(withThumb, readChunk)
    expect(generate).toHaveBeenCalledTimes(1)
    expect(store.data.has(thumbnailKey(withThumb))).toBe(true)

    // A fresh loader (new page load) finds it in the store without fetching.
    const second = createThumbnailLoader({ store, generate })
    expect(await second.load(withThumb, readChunk)).toBeInstanceOf(Blob)
    expect(generate).toHaveBeenCalledTimes(1)
  })

  it('does not reuse a thumbnail after the file content changes', async () => {
    const generate = vi.fn(async () => new Blob(['thumb']))
    const loader = createThumbnailLoader({ store: memoryStore(), generate })
    await loader.load(file(), readChunk)
    await loader.load(file({ checksum: 'changed' }), readChunk)
    expect(generate).toHaveBeenCalledTimes(2)
  })

  it('returns null without fetching for files that have no thumbnail', async () => {
    const generate = vi.fn(async () => new Blob())
    const loader = createThumbnailLoader({ store: memoryStore(), generate })
    expect(
      await loader.load(file({ name: 'a.zip', mime_type: 'application/zip' }), readChunk),
    ).toBeNull()
    expect(generate).not.toHaveBeenCalled()
  })

  it('resolves null (never rejects) when fetching fails, and stores nothing', async () => {
    const store = memoryStore()
    const loader = createThumbnailLoader({
      store,
      generate: async () => {
        throw new Error('network down')
      },
    })
    expect(await loader.load(file(), readChunk)).toBeNull()
    expect(store.data.size).toBe(0)
  })

  it('runs only a limited number of fetches at a time', async () => {
    let active = 0
    let peak = 0
    const generate = async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 5))
      active--
      return new Blob(['t'])
    }
    const loader = createThumbnailLoader({ store: memoryStore(), generate, concurrency: 2 })
    await Promise.all(
      Array.from({ length: 6 }, (_, i) => loader.load(file({ id: `f${i}` }), readChunk)),
    )
    expect(peak).toBe(2)
  })
})
