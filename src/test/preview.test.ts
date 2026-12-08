import { webcrypto } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { Sha256Stream } from '../lib/sha256-stream'
import type { FileMeta } from '../types'

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto })
}

import {
  StreamSession,
  loadWholeFile,
  parseRange,
  isHeic,
  isStreamable,
  previewKind,
  previewMime,
  type ReadChunk,
} from '../services/preview'

const CHUNK = 10

function bytes(length: number, offset = 0): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (i + offset) % 256)
}

/** A file of `size` bytes split into CHUNK-byte chunks. */
function makeFile(size: number, name = 'clip.mp4', mime = 'video/mp4') {
  const data = bytes(size)
  const parts: Uint8Array[] = []
  for (let i = 0; i < size; i += CHUNK) parts.push(data.slice(i, i + CHUNK))
  const hasher = new Sha256Stream()
  hasher.update(data)
  const meta: FileMeta = {
    id: 'file_1',
    name,
    original_name: name,
    mime_type: mime,
    size,
    folder_id: 'root',
    total_chunks: parts.length,
    chunk_size: CHUNK,
    chunks: parts.map((_, i) => `part_${i}`),
    checksum: hasher.digestHex(),
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
  const readChunk = vi.fn<ReadChunk>(async (_id, name) => {
    const index = Number(name.split('_')[1])
    const part = parts[index]!
    return part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer
  })
  return { meta, data, readChunk }
}

describe('previewKind', () => {
  it('detects images and videos from the mime type', () => {
    expect(previewKind(makeFile(5, 'a.bin', 'image/png').meta)).toBe('image')
    expect(previewKind(makeFile(5, 'a.bin', 'video/webm').meta)).toBe('video')
    expect(previewKind(makeFile(5, 'a.mp3', 'audio/mpeg').meta)).toBe('audio')
    expect(previewKind(makeFile(5, 'a.pdf', 'application/pdf').meta)).toBe('pdf')
    expect(previewKind(makeFile(5, 'a.zip', 'application/zip').meta)).toBeNull()
  })

  it('treats HEIC photos as images that need converting', () => {
    const heic = makeFile(5, 'IMG_1552.heic', '').meta
    expect(previewKind(heic)).toBe('image')
    expect(isHeic(heic)).toBe(true)
    expect(isHeic(makeFile(5, 'a.png', 'image/png').meta)).toBe(false)
  })

  it('streams only video and audio', () => {
    expect(isStreamable('video')).toBe(true)
    expect(isStreamable('audio')).toBe(true)
    expect(isStreamable('image')).toBe(false)
    expect(isStreamable(null)).toBe(false)
  })

  it('falls back to the extension when the mime type is missing', () => {
    const photo = makeFile(5, 'Photo.JPG', '').meta
    expect(previewKind(photo)).toBe('image')
    expect(previewMime(photo)).toBe('image/jpeg')
    const movie = makeFile(5, 'trip.mov', 'application/octet-stream').meta
    expect(previewKind(movie)).toBe('video')
    expect(previewMime(movie)).toBe('video/quicktime')
  })
})

describe('parseRange', () => {
  it('parses open, closed and suffix ranges', () => {
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 })
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 })
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 })
    expect(parseRange('bytes=-8', 100)).toEqual({ start: 92, end: 99 })
    expect(parseRange(null, 100)).toEqual({ start: 0, end: 99 })
  })

  it('rejects ranges that cannot be satisfied', () => {
    expect(parseRange('bytes=100-', 100)).toBeNull()
    expect(parseRange('bytes=20-10', 100)).toBeNull()
    expect(parseRange('bytes=0-5,10-15', 100)).toBeNull()
    expect(parseRange('items=0-5', 100)).toBeNull()
  })
})

describe('StreamSession', () => {
  it('answers a range from the chunk that contains it, stopping at the chunk end', async () => {
    const { meta, data, readChunk } = makeFile(35)
    const session = new StreamSession(meta, readChunk)

    const reply = await session.serve('bytes=12-')
    expect(reply).toMatchObject({ status: 206, start: 12, end: 19, total: 35, mime: 'video/mp4' })
    expect(new Uint8Array(reply.bytes!)).toEqual(data.slice(12, 20))
    expect(readChunk.mock.calls[0]![1]).toBe('part_1')
  })

  it('serves the short last chunk and suffix ranges', async () => {
    const { meta, data, readChunk } = makeFile(35)
    const session = new StreamSession(meta, readChunk)

    const tail = await session.serve('bytes=-3')
    expect(tail).toMatchObject({ status: 206, start: 32, end: 34 })
    expect(new Uint8Array(tail.bytes!)).toEqual(data.slice(32, 35))
  })

  it('returns 416 for a range past the end', async () => {
    const { meta, readChunk } = makeFile(35)
    const reply = await new StreamSession(meta, readChunk).serve('bytes=35-')
    expect(reply.status).toBe(416)
    expect(readChunk).not.toHaveBeenCalled()
  })

  it('prefetches the next chunk and reuses cached chunks', async () => {
    const { meta, readChunk } = makeFile(35)
    const session = new StreamSession(meta, readChunk)

    await session.serve('bytes=0-')
    expect(readChunk.mock.calls.map((c) => c[1])).toEqual(['part_0', 'part_1'])

    await session.serve('bytes=10-')
    await session.serve('bytes=3-')
    expect(readChunk.mock.calls.map((c) => c[1])).toEqual(['part_0', 'part_1', 'part_2'])
  })

  it('shares one fetch between concurrent requests for the same chunk', async () => {
    const { meta, readChunk } = makeFile(35)
    const session = new StreamSession(meta, readChunk)
    await Promise.all([session.serve('bytes=20-'), session.serve('bytes=25-')])
    expect(readChunk.mock.calls.filter((c) => c[1] === 'part_2')).toHaveLength(1)
  })

  it('reports 502 when a chunk fails and fetches it again next time', async () => {
    const { meta, readChunk } = makeFile(35)
    readChunk.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const session = new StreamSession(meta, readChunk)

    expect((await session.serve('bytes=0-')).status).toBe(502)
    expect((await session.serve('bytes=0-')).status).toBe(206)
  })

  it('aborts in-flight chunk fetches when disposed', async () => {
    const { meta } = makeFile(35)
    let signal: AbortSignal | undefined
    const readChunk = vi.fn<ReadChunk>((_id, _name, options) => {
      signal = options?.signal
      return new Promise(() => {})
    })
    const session = new StreamSession(meta, readChunk)
    void session.serve('bytes=0-')
    session.dispose()
    expect(signal?.aborted).toBe(true)
  })
})

describe('loadWholeFile', () => {
  it('assembles chunks in order, reports progress and keeps the mime type', async () => {
    const { meta, data, readChunk } = makeFile(35, 'pic.png', 'image/png')
    const progress: number[] = []
    const blob = await loadWholeFile(meta, readChunk, (n) => progress.push(n))

    expect(blob.type).toBe('image/png')
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(data)
    expect(progress.at(-1)).toBe(35)
  })

  it('rejects when the checksum does not match', async () => {
    const { meta, readChunk } = makeFile(35, 'pic.png', 'image/png')
    await expect(
      loadWholeFile({ ...meta, checksum: 'bad' }, readChunk, () => {}),
    ).rejects.toThrow(/checksum/i)
  })
})
