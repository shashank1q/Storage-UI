import { describe, expect, it } from 'vitest'
import { CHUNK_CACHE_BYTES, ChunkCache } from '../services/chunkCache'

const buf = (size: number) => new ArrayBuffer(size)

describe('ChunkCache', () => {
  it('holds up to 16 MiB: exactly one full-size chunk fits', () => {
    const cache = new ChunkCache()
    expect(cache.capacity).toBe(16 * 1024 * 1024)
    expect(cache.set('a', buf(CHUNK_CACHE_BYTES))).toBe(true)
    expect(cache.get('a')?.byteLength).toBe(CHUNK_CACHE_BYTES)
    expect(cache.bytes).toBe(CHUNK_CACHE_BYTES)
  })

  it('never stores a chunk bigger than the capacity, and keeps what it has', () => {
    const cache = new ChunkCache(100)
    cache.set('small', buf(40))
    expect(cache.set('huge', buf(101))).toBe(false)
    expect(cache.get('huge')).toBeUndefined()
    expect(cache.get('small')).toBeDefined()
    expect(cache.bytes).toBe(40)
  })

  it('keeps several small chunks while they all fit', () => {
    const cache = new ChunkCache(100)
    cache.set('a', buf(30))
    cache.set('b', buf(30))
    cache.set('c', buf(40))
    expect(cache.count).toBe(3)
    expect(cache.bytes).toBe(100)
  })

  it('drops the least recently used chunks to make room', () => {
    const cache = new ChunkCache(100)
    cache.set('a', buf(40))
    cache.set('b', buf(40))
    cache.get('a') // a is now newer than b
    cache.set('c', buf(40))

    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBeDefined()
    expect(cache.get('c')).toBeDefined()
    expect(cache.bytes).toBe(80)
  })

  it('replaces an existing key without double counting its size', () => {
    const cache = new ChunkCache(100)
    cache.set('a', buf(60))
    cache.set('a', buf(70))
    expect(cache.count).toBe(1)
    expect(cache.bytes).toBe(70)
  })

  it('never exceeds its capacity', () => {
    const cache = new ChunkCache(100)
    for (let i = 0; i < 50; i++) {
      cache.set(`k${i}`, buf(1 + (i * 7) % 60))
      expect(cache.bytes).toBeLessThanOrEqual(100)
    }
  })

  it('removes chunks by key, prefix, or all at once', () => {
    const cache = new ChunkCache(1000)
    cache.set('f1/a', buf(10))
    cache.set('f1/b', buf(10))
    cache.set('f2/a', buf(10))

    cache.delete('f2/a')
    expect(cache.count).toBe(2)
    cache.deletePrefix('f1/')
    expect(cache.count).toBe(0)
    expect(cache.bytes).toBe(0)

    cache.set('x', buf(5))
    cache.clear()
    expect(cache.count).toBe(0)
    expect(cache.bytes).toBe(0)
  })
})
