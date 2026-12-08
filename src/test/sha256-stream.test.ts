import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { Sha256Stream } from '../lib/sha256-stream'

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto })
}

describe('Sha256Stream', () => {
  it('matches Web Crypto for multi-update input', async () => {
    const data = new Uint8Array(100_000)
    for (let i = 0; i < data.length; i++) data[i] = i % 256

    const stream = new Sha256Stream()
    stream.update(data.subarray(0, 30_000))
    stream.update(data.subarray(30_000, 70_000))
    stream.update(data.subarray(70_000))
    const streamed = stream.digestHex()

    const subtle = await crypto.subtle.digest('SHA-256', data)
    const expected = Array.from(new Uint8Array(subtle))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')

    expect(streamed).toBe(expected)
  })

  it('matches Web Crypto for sub-views and unaligned chunk boundaries', async () => {
    const data = new Uint8Array(5_000_003)
    for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) % 256

    const stream = new Sha256Stream()
    // Offsets that are not multiples of 64 exercise the buffered path and subarray views.
    for (const [start, end] of [
      [0, 1],
      [1, 70],
      [70, 1_000_001],
      [1_000_001, data.length],
    ] as const) {
      stream.update(data.subarray(start, end))
    }

    const expected = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    expect(stream.digestHex()).toBe(expected)
  })

  it('hashes 100 MB quickly enough for large downloads', () => {
    const block = new Uint8Array(1024 * 1024).fill(3)
    const stream = new Sha256Stream()
    const start = performance.now()
    for (let i = 0; i < 100; i++) stream.update(block)
    stream.digestHex()
    expect(performance.now() - start).toBeLessThan(8000)
  })

  it('hashes empty input', async () => {
    const stream = new Sha256Stream()
    const hex = stream.digestHex()
    const subtle = await crypto.subtle.digest('SHA-256', new Uint8Array())
    const expected = Array.from(new Uint8Array(subtle))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    expect(hex).toBe(expected)
  })
})
