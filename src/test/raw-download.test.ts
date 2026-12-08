import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileShareStorage } from '../github/storage'

const config = { owner: 'me', repo: 'store', branch: 'main' }

function storageWithFastRetry() {
  const storage = new FileShareStorage('tok', config)
  storage.client.retryDelayMs = 0
  return storage
}

function bodyThatFails(): Response {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2]))
      controller.error(new TypeError('network error'))
    },
  })
  return new Response(stream, { status: 200 })
}

describe('chunk download resilience', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('retries when the connection drops while the body is being read', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(bodyThatFails())
      .mockResolvedValueOnce(bodyThatFails())
      .mockResolvedValueOnce(new Response(new Uint8Array([7, 8, 9]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const data = await storageWithFastRetry().downloadChunk('file_1', 'chunk_003.part')

    expect(new Uint8Array(data)).toEqual(new Uint8Array([7, 8, 9]))
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('bypasses the browser HTTP cache for chunk bodies', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await storageWithFastRetry().downloadChunk('file_1', 'chunk_001.part')

    expect(fetchMock.mock.calls[0]![1].cache).toBe('no-store')
  })

  it('retries server errors but not client errors', async () => {
    const server = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 200 }))
    vi.stubGlobal('fetch', server)
    await storageWithFastRetry().downloadChunk('f', 'chunk_001.part')
    expect(server).toHaveBeenCalledTimes(2)

    const missing = vi.fn().mockResolvedValue(new Response('', { status: 404 }))
    vi.stubGlobal('fetch', missing)
    await expect(
      storageWithFastRetry().downloadChunk('f', 'chunk_001.part'),
    ).rejects.toMatchObject({ status: 404 })
    expect(missing).toHaveBeenCalledTimes(1)
  })

  it('gives a clear error after repeated interruptions', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => bodyThatFails())
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      storageWithFastRetry().downloadChunk('f', 'chunk_002.part'),
    ).rejects.toThrow(/interrupted/i)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
