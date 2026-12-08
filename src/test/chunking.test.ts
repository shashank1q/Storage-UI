import { describe, expect, it } from 'vitest'
import { calculateChunkCount, splitFile } from '../lib/chunking'
import { CHUNK_SIZE } from '../types'

describe('chunking', () => {
  it('keeps files up to 16MB as a single chunk', () => {
    expect(calculateChunkCount(5 * 1024 * 1024)).toBe(1)
    expect(calculateChunkCount(CHUNK_SIZE)).toBe(1)
  })

  it('splits files larger than 16MB', () => {
    expect(calculateChunkCount(30 * 1024 * 1024)).toBe(2)
    expect(calculateChunkCount(50 * 1024 * 1024)).toBe(4)
    expect(calculateChunkCount(75 * 1024 * 1024)).toBe(5)
    expect(calculateChunkCount(120 * 1024 * 1024)).toBe(8)
    expect(calculateChunkCount(250 * 1024 * 1024)).toBe(16)
  })

  it('produces ordered Blob slices that reconstruct the original', async () => {
    const bytes = new Uint8Array(30 * 1024 * 1024)
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251
    const original = new Blob([bytes])
    const chunks = splitFile(original, CHUNK_SIZE)

    expect(chunks).toHaveLength(2)
    expect(chunks[0]!.name).toBe('chunk_001.part')
    expect(chunks[1]!.name).toBe('chunk_002.part')
    expect(chunks[0]!.size).toBe(CHUNK_SIZE)
    expect(chunks[1]!.size).toBe(30 * 1024 * 1024 - CHUNK_SIZE)

    const rebuilt = new Blob(chunks.map((c) => c.blob))
    const rebuiltBytes = new Uint8Array(await rebuilt.arrayBuffer())
    expect(rebuiltBytes.length).toBe(bytes.length)
    expect(rebuiltBytes[0]).toBe(bytes[0])
    expect(rebuiltBytes[rebuiltBytes.length - 1]).toBe(bytes[bytes.length - 1])
  })
})
