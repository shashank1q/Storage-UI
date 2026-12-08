import { describe, expect, it } from 'vitest'
import { calculateChunkCount, splitFile } from '../lib/chunking'
import { CHUNK_SIZE } from '../types'

describe('chunking acceptance table', () => {
  const cases: Array<[number, number]> = [
    [5 * 1024 * 1024, 1],
    [16 * 1024 * 1024, 1],
    [25 * 1024 * 1024, 2],
    [30 * 1024 * 1024, 2],
    [50 * 1024 * 1024, 4],
    [75 * 1024 * 1024, 5],
    [120 * 1024 * 1024, 8],
    [250 * 1024 * 1024, 16],
  ]

  it.each(cases)('%i bytes => %i chunks', (size, expected) => {
    expect(calculateChunkCount(size)).toBe(expected)
  })

  it('does not split files at exactly 16MB', () => {
    const file = new Blob([new Uint8Array(CHUNK_SIZE)])
    const chunks = splitFile(file)
    expect(chunks).toHaveLength(1)
    expect(chunks[0]!.size).toBe(CHUNK_SIZE)
  })

  it('preserves total byte length across chunks', () => {
    const size = 30 * 1024 * 1024 + 123
    const file = new Blob([new Uint8Array(size)])
    const chunks = splitFile(file)
    const total = chunks.reduce((sum, c) => sum + c.size, 0)
    expect(total).toBe(size)
    expect(chunks[0]!.size).toBe(CHUNK_SIZE)
    expect(chunks.at(-1)!.size).toBe(size % CHUNK_SIZE || CHUNK_SIZE)
  })
})
