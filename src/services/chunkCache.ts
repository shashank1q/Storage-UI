/** Most data the temporary chunk cache will hold: exactly one full 16 MiB chunk. */
export const CHUNK_CACHE_BYTES = 16 * 1024 * 1024

/**
 * Keeps recently downloaded chunks in memory so a preview followed by a download
 * (or a retry) does not fetch the same data from GitHub twice.
 *
 * - Holds at most `capacity` bytes in total: one big chunk, or several small ones.
 * - Only whole chunks are kept. A chunk larger than the capacity is never stored.
 * - When full, the least recently used chunks are dropped first.
 * - Buffers are shared, not copied: callers must not transfer or modify them.
 */
export class ChunkCache {
  private entries = new Map<string, ArrayBuffer>()
  private used = 0
  readonly capacity: number

  constructor(capacity = CHUNK_CACHE_BYTES) {
    this.capacity = capacity
  }

  get bytes(): number {
    return this.used
  }

  get count(): number {
    return this.entries.size
  }

  get(key: string): ArrayBuffer | undefined {
    const data = this.entries.get(key)
    if (!data) return undefined
    // Re-insert so this entry becomes the most recently used.
    this.entries.delete(key)
    this.entries.set(key, data)
    return data
  }

  /** Returns false (and leaves the cache untouched) when the chunk cannot fit at all. */
  set(key: string, data: ArrayBuffer): boolean {
    if (data.byteLength > this.capacity) return false
    this.delete(key)
    for (const [oldest, value] of this.entries) {
      if (this.used + data.byteLength <= this.capacity) break
      this.entries.delete(oldest)
      this.used -= value.byteLength
    }
    this.entries.set(key, data)
    this.used += data.byteLength
    return true
  }

  delete(key: string): void {
    const data = this.entries.get(key)
    if (!data) return
    this.entries.delete(key)
    this.used -= data.byteLength
  }

  deletePrefix(prefix: string): void {
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.delete(key)
    }
  }

  clear(): void {
    this.entries.clear()
    this.used = 0
  }
}
