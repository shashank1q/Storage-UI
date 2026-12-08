import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GitHubClient } from '../github/client'
import { FileShareStorage } from '../github/storage'
import { GitHubError } from '../github/errors'

const config = { owner: 'me', repo: 'store', branch: 'main' }
const HEAD = 'a'.repeat(40)

type Call = { method: string; url: string; cache?: RequestCache; body?: unknown }

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function installFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const call: Call = {
        method: (init.method ?? 'GET').toUpperCase(),
        url,
        cache: init.cache,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      }
      calls.push(call)
      await new Promise((r) => setTimeout(r, 1))
      return handler(call)
    }),
  )
  return calls
}

describe('FileShareStorage API usage', () => {
  beforeEach(() => {
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('memoizes the branch head and shares concurrent lookups', async () => {
    const calls = installFetch(() => json({ object: { sha: HEAD } }))
    const storage = new FileShareStorage('tok', config)

    const [a, b] = await Promise.all([storage.getHeadSha(), storage.getHeadSha()])
    await storage.getHeadSha()

    expect(a).toBe(HEAD)
    expect(b).toBe(HEAD)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toContain('/git/ref/heads/main')

    await storage.getHeadSha(true)
    expect(calls).toHaveLength(2)
  })

  it('reports an empty repository as a null head', async () => {
    installFetch(() => json({ message: 'Git Repository is empty.' }, 409))
    const storage = new FileShareStorage('tok', config)
    expect(await storage.getHeadSha()).toBeNull()
  })

  it('does not treat a missing repository as empty', async () => {
    installFetch(() => json({ message: 'Not Found' }, 404))
    const storage = new FileShareStorage('tok', config)
    await expect(storage.getHeadSha()).rejects.toBeInstanceOf(GitHubError)
  })

  it('pins metadata reads to the head commit and lets the browser cache them', async () => {
    const calls = installFetch((call) =>
      call.url.includes('/git/ref/')
        ? json({ object: { sha: HEAD } })
        : json({ id: 'f1', name: 'Docs', folder_ids: [], file_ids: [] }),
    )
    const storage = new FileShareStorage('tok', config)
    await storage.getHeadSha()

    const [a, b] = await Promise.all([storage.getFolder('f1'), storage.getFolder('f1')])

    expect(a.name).toBe('Docs')
    expect(b.name).toBe('Docs')
    const reads = calls.filter((c) => c.url.includes('/contents/'))
    expect(reads).toHaveLength(1)
    expect(reads[0]!.url).toContain(`ref=${HEAD}`)
    expect(reads[0]!.cache).toBe('force-cache')
  })

  it('falls back to revalidating branch reads before the head is known', async () => {
    const calls = installFetch(() => json({ version: 1, folder_ids: [], file_ids: [] }))
    const storage = new FileShareStorage('tok', config)
    await storage.getRoot()
    expect(calls[0]!.url).toContain('ref=main')
    expect(calls[0]!.cache).toBe('no-cache')
  })

  it('commits with inline metadata in four requests and no extra ref checks', async () => {
    const calls = installFetch((call) => {
      if (call.url.endsWith(`/git/commits/${HEAD}`)) return json({ sha: HEAD, tree: { sha: 't0' } })
      if (call.url.endsWith('/git/trees')) return json({ sha: 't1' })
      if (call.url.endsWith('/git/commits')) return json({ sha: 'b'.repeat(40), tree: { sha: 't1' } })
      if (call.url.includes('/git/refs/heads/main')) return json({ object: { sha: 'b'.repeat(40) } })
      return json({}, 500)
    })
    const storage = new FileShareStorage('tok', config)

    const sha = await storage.commit(
      'save',
      {
        blobs: [{ path: 'data/f/chunk_001.part', sha: 'blob1' }],
        texts: [{ path: '.fileshare/root.json', content: '{}' }],
        deletes: ['.fileshare/files/old.json'],
      },
      HEAD,
    )

    expect(sha).toBe('b'.repeat(40))
    expect(storage.headSha).toBe(sha)
    expect(calls.map((c) => `${c.method} ${c.url.split('/store')[1]}`)).toEqual([
      `GET /git/commits/${HEAD}`,
      'POST /git/trees',
      'POST /git/commits',
      'PATCH /git/refs/heads/main',
    ])

    const tree = (calls[1]!.body as { tree: Array<Record<string, unknown>>; base_tree: string })
    expect(tree.base_tree).toBe('t0')
    expect(tree.tree).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'data/f/chunk_001.part', sha: 'blob1' }),
        expect.objectContaining({ path: '.fileshare/root.json', content: '{}' }),
        expect.objectContaining({ path: '.fileshare/files/old.json', sha: null }),
      ]),
    )
    expect((calls[3]!.body as { force: boolean }).force).toBe(false)
  })

  it('skips the base commit lookup when the tree of the parent is already known', async () => {
    const next = 'c'.repeat(40)
    const calls = installFetch((call) => {
      if (call.url.endsWith('/git/trees')) return json({ sha: 't2' })
      if (call.url.endsWith('/git/commits')) return json({ sha: next, tree: { sha: 't2' } })
      if (call.url.includes('/contents/')) {
        return json({ commit: { sha: HEAD, tree: { sha: 't0' } } }, 201)
      }
      return json({ object: { sha: next } })
    })
    const storage = new FileShareStorage('tok', config)
    await storage.bootstrapEmptyRepo()
    calls.length = 0

    await storage.commit('save', { texts: [{ path: 'x.json', content: '1' }] }, HEAD)
    expect(calls.map((c) => c.method)).toEqual(['POST', 'POST', 'PATCH'])
  })

  it('reports a concurrent remote change as a conflict instead of overwriting', async () => {
    installFetch((call) => {
      if (call.url.includes('/git/commits/')) return json({ sha: HEAD, tree: { sha: 't0' } })
      if (call.url.endsWith('/git/trees')) return json({ sha: 't1' })
      if (call.url.endsWith('/git/commits')) return json({ sha: 'd'.repeat(40) })
      return json({ message: 'Update is not a fast forward' }, 422)
    })
    const storage = new FileShareStorage('tok', config)

    await expect(
      storage.commit('save', { texts: [{ path: 'a', content: '1' }] }, HEAD),
    ).rejects.toMatchObject({ status: 409 })
  })
})

describe('blob upload retries', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('waits and retries when GitHub reports a secondary rate limit', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'You have exceeded a secondary rate limit.' }), {
          status: 403,
          headers: { 'content-type': 'application/json', 'retry-after': '1' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: 'blobsha' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
      )
    vi.stubGlobal('fetch', fetchMock)
    const client = new GitHubClient('tok')
    client.retryDelayMs = 0

    await expect(client.createBlob('me', 'store', 'YQ==', 'base64')).resolves.toEqual({
      sha: 'blobsha',
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not retry when the hourly quota is exhausted', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
        status: 403,
        headers: {
          'content-type': 'application/json',
          'x-ratelimit-remaining': '0',
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const client = new GitHubClient('tok')
    client.retryDelayMs = 0

    await expect(client.createBlob('me', 'store', 'YQ==', 'base64')).rejects.toMatchObject({
      status: 403,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
