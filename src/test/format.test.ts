import { describe, expect, it } from 'vitest'
import { formatBytes } from '../lib/format'

describe('formatBytes', () => {
  it('uses decimal units like Finder', () => {
    expect(formatBytes(315_621_376)).toBe('315.6 MB')
    expect(formatBytes(1_400_000)).toBe('1.4 MB')
    expect(formatBytes(16 * 1024 * 1024)).toBe('16.8 MB')
    expect(formatBytes(999)).toBe('999 B')
    expect(formatBytes(1000)).toBe('1.0 KB')
    expect(formatBytes(5_000_000_000)).toBe('5.0 GB')
  })

  it('handles empty and invalid sizes', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(-1)).toBe('0 B')
    expect(formatBytes(Number.NaN)).toBe('0 B')
  })
})
