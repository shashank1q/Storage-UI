import { webcrypto } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FileShareStorage } from '../github/storage'
import { Sha256Stream } from '../lib/sha256-stream'
import type { FileMeta } from '../types'
import type { Workspace } from '../services/workspace'

if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto })
}

import {
  DOWNLOAD_CONCURRENCY,
  chooseDownloadSink,
  downloadFile,
  objectUrlRetainMs,
} from '../services/download'

function checksum(parts: Uint8Array[]): string {
  const hasher = new Sha256Stream()
  for (const part of parts) hasher.update(part)
  return hasher.digestHex()
}

function fileMeta(parts: Uint8Array[]): FileMeta {
  return {
    id: 'file_dl',
    name: 'notes.sql',
    original_name: 'notes.sql',
    mime_type: 'application/sql',
    size: parts.reduce((sum, part) => sum + part.length, 0),
    folder_id: null,
    total_chunks: parts.length,
    chunk_size: 5,
    chunks: parts.map((_, i) => `chunk_${String(i + 1).padStart(3, '0')}.part`),
    checksum: checksum(parts),
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  }
}

function workspaceFor(parts: Uint8Array[]): Workspace {
  return {
    getChunkData: vi.fn(async (_fileId: string, chunkName: string) => {
      const index = Number(chunkName.match(/\d+/)![0]) - 1
      return parts[index]!.buffer.slice(
        parts[index]!.byteOffset,
        parts[index]!.byteOffset + parts[index]!.byteLength,
      )
    }),
  } as unknown as Workspace
}

describe('download delivery', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('opens the save dialog on window, before any chunk is fetched', async () => {
    const writable = { write: async () => {}, close: async () => {}, abort: async () => {} }
    const picker = vi.fn(function () {
      return Promise.resolve({ createWritable: async () => writable })
    })
    vi.stubGlobal('window', { showSaveFilePicker: picker })

    const sink = await chooseDownloadSink('ghost.png')

    expect(sink).toBe(writable)
    // Called as window.showSaveFilePicker(...); an unbound call throws "Illegal invocation".
    expect(picker.mock.contexts[0]).toBe(window)
  })

  it('keeps a blob URL alive for at least a minute', () => {
    expect(objectUrlRetainMs(0)).toBe(60_000)
    expect(objectUrlRetainMs(20 * 1024 * 1024)).toBe(80_000)
    expect(objectUrlRetainMs(1024 * 1024 * 1024)).toBe(10 * 60_000)
  })

  it('writes every chunk to disk and closes the file when the checksum matches', async () => {
    const parts = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]
    const writes: Uint8Array[] = []
    let closed = false
    let aborted = false
    const writable = {
      write: async (data: ArrayBuffer) => {
        writes.push(new Uint8Array(data))
      },
      close: async () => {
        closed = true
      },
      abort: async () => {
        aborted = true
      },
    }

    const updates: string[] = []
    await downloadFile(
      {} as FileShareStorage,
      fileMeta(parts),
      (item) => updates.push(item.status),
      {
        workspace: workspaceFor(parts),
        writable: writable as unknown as FileSystemWritableFileStream,
      },
    )

    expect(writes.map((part) => [...part])).toEqual([
      [1, 2, 3],
      [4, 5],
    ])
    expect(closed).toBe(true)
    expect(aborted).toBe(false)
    expect(updates.at(-1)).toBe('completed')
  })

  it('fetches chunks in parallel but writes them in order, within the concurrency limit', async () => {
    const parts = Array.from({ length: 10 }, (_, i) => new Uint8Array([i, i, i]))
    const meta = fileMeta(parts)
    let active = 0
    let maxActive = 0
    const finishOrder: number[] = []
    const workspace = {
      getChunkData: vi.fn(
        async (
          _id: string,
          name: string,
          opts?: { onProgress?: (n: number) => void },
        ) => {
          const index = Number(name.match(/\d+/)![0]) - 1
          active++
          maxActive = Math.max(maxActive, active)
          // Later chunks finish first to prove writes are re-ordered.
          await new Promise((r) => setTimeout(r, (10 - index) * 3))
          active--
          finishOrder.push(index)
          opts?.onProgress?.(parts[index]!.length)
          return parts[index]!.slice().buffer
        },
      ),
    } as unknown as Workspace

    const written: number[] = []
    await downloadFile({} as FileShareStorage, meta, () => {}, {
      workspace,
      writable: {
        write: async (data: ArrayBuffer) => {
          written.push(new Uint8Array(data)[0]!)
        },
        close: async () => {},
        abort: async () => {},
      } as unknown as FileSystemWritableFileStream,
    })

    expect(written).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(maxActive).toBeGreaterThan(1)
    expect(maxActive).toBeLessThanOrEqual(DOWNLOAD_CONCURRENCY)
  })

  it('reports downloaded bytes and percentage while chunks stream in', async () => {
    const parts = [new Uint8Array(1000).fill(1), new Uint8Array(1000).fill(2)]
    const meta = fileMeta(parts)
    const workspace = {
      getChunkData: vi.fn(
        async (
          _id: string,
          name: string,
          opts?: { onProgress?: (n: number) => void },
        ) => {
          const index = Number(name.match(/\d+/)![0]) - 1
          opts?.onProgress?.(500)
          await new Promise((r) => setTimeout(r, 120))
          opts?.onProgress?.(1000)
          return parts[index]!.slice().buffer
        },
      ),
    } as unknown as Workspace

    const seen: Array<{ loaded: number; progress: number }> = []
    await downloadFile(
      {} as FileShareStorage,
      meta,
      (item) => seen.push({ loaded: item.loadedBytes, progress: item.progress }),
      { workspace },
    ).catch(() => {})

    const loaded = seen.map((s) => s.loaded)
    expect(Math.max(...loaded)).toBe(2000)
    expect(loaded.some((n) => n > 0 && n < 2000)).toBe(true)
    expect([...loaded]).toEqual([...loaded].sort((a, b) => a - b))
    expect(seen.every((s) => s.progress >= 0 && s.progress <= 100)).toBe(true)
  })

  it('aborts in-flight chunk fetches when the download fails', async () => {
    const parts = [new Uint8Array([1]), new Uint8Array([2]), new Uint8Array([3])]
    const signals: AbortSignal[] = []
    const workspace = {
      getChunkData: vi.fn(
        async (_id: string, name: string, opts?: { signal?: AbortSignal }) => {
          if (opts?.signal) signals.push(opts.signal)
          if (name.includes('001')) throw new Error('boom')
          await new Promise((r) => setTimeout(r, 20))
          return parts[0]!.buffer
        },
      ),
    } as unknown as Workspace

    await expect(
      downloadFile({} as FileShareStorage, fileMeta(parts), () => {}, { workspace }),
    ).rejects.toThrow('boom')
    expect(signals.length).toBeGreaterThan(1)
    expect(signals.every((s) => s.aborted)).toBe(true)
  })

  it('stops in-flight chunks and discards the file when cancelled', async () => {
    const parts = [new Uint8Array([1, 2]), new Uint8Array([3, 4]), new Uint8Array([5])]
    const controller = new AbortController()
    const signals: AbortSignal[] = []
    let aborted = false
    let closed = false
    const workspace = {
      getChunkData: vi.fn(async (_id: string, name: string, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal)
        const index = Number(name.match(/\d+/)![0]) - 1
        if (index === 0) {
          controller.abort()
          return parts[0]!.buffer
        }
        await new Promise((r) => setTimeout(r, 50))
        return parts[index]!.buffer
      }),
    } as unknown as Workspace

    const updates: string[] = []
    await expect(
      downloadFile(
        {} as FileShareStorage,
        fileMeta(parts),
        (item) => updates.push(item.status),
        {
          workspace,
          signal: controller.signal,
          writable: {
            write: async () => {},
            close: async () => {
              closed = true
            },
            abort: async () => {
              aborted = true
            },
          } as unknown as FileSystemWritableFileStream,
        },
      ),
    ).rejects.toThrow(/cancelled/i)

    expect(updates.at(-1)).toBe('cancelled')
    expect(aborted).toBe(true)
    expect(closed).toBe(false)
    expect(signals.length).toBeGreaterThan(0)
    expect(signals.every((s) => s.aborted)).toBe(true)
  })

  it('discards the saved file when the checksum does not match', async () => {
    const parts = [new Uint8Array([9])]
    const meta = fileMeta(parts)
    meta.checksum = 'f'.repeat(64)
    let closed = false
    let aborted = false

    await expect(
      downloadFile(
        {} as FileShareStorage,
        meta,
        () => {},
        {
          workspace: workspaceFor(parts),
          writable: {
            write: async () => {},
            close: async () => {
              closed = true
            },
            abort: async () => {
              aborted = true
            },
          } as unknown as FileSystemWritableFileStream,
        },
      ),
    ).rejects.toThrow(/checksum/i)

    expect(aborted).toBe(true)
    expect(closed).toBe(false)
  })

  it('does not revoke the blob URL before Chrome can read it', async () => {
    const parts = [new Uint8Array([7, 8, 9, 10])]
    const timeouts: number[] = []
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
    ) => {
      timeouts.push(timeout ?? 0)
      return 0
    }) as typeof setTimeout)

    const revoke = vi.fn()
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:file',
      revokeObjectURL: revoke,
    })
    vi.stubGlobal('document', {
      createElement: () => ({
        style: {},
        click: () => {},
        remove: () => {},
      }),
      body: { appendChild: () => {} },
    })

    await downloadFile({} as FileShareStorage, fileMeta(parts), () => {}, {
      workspace: workspaceFor(parts),
    })

    expect(revoke).not.toHaveBeenCalled()
    expect(timeouts.some((delay) => delay >= 60_000)).toBe(true)
  })
})
