import { GitHubError, isRateLimitError, sanitizeErrorMessage } from './errors'
import type { ConnectionTestResult, RepoConfig } from '../types'

export interface GitHubRepo {
  id: number
  name: string
  full_name: string
  private: boolean
  default_branch: string
  permissions?: {
    admin: boolean
    push: boolean
    pull: boolean
  }
}

export interface GitRef {
  ref: string
  object: { sha: string; type: string; url: string }
}

export interface GitCommit {
  sha: string
  tree: { sha: string }
  parents: Array<{ sha: string }>
  message: string
}

export interface GitTreeEntry {
  path: string
  mode: '100644' | '100755' | '040000' | '160000' | '120000'
  type: 'blob' | 'tree' | 'commit'
  sha?: string
  content?: string
}

export interface GitTree {
  sha: string
  tree: Array<{
    path: string
    mode: string
    type: string
    sha: string
    size?: number
    url?: string
  }>
  truncated: boolean
}

export interface GitBlob {
  sha: string
  content: string
  encoding: string
  size: number
}

const RAW_RETRIES = 3
const BLOB_RETRIES = 3

export interface RawAttemptLog {
  path: string
  attempt: number
  outcome: 'ok' | 'failed'
  startedAt: string
  elapsedMs: number
  headersMs: number | null
  bytesReceived: number
  contentLength: number | null
  status: number | null
  error?: string
}

/** Dev-only record of chunk download attempts, readable as `window.__fileshareDownloads`. */
function logRawAttempt(entry: RawAttemptLog) {
  if (!import.meta.env.DEV || typeof window === 'undefined') return
  const w = window as Window & { __fileshareDownloads?: RawAttemptLog[] }
  ;(w.__fileshareDownloads ??= []).push(entry)
  const mb = (entry.bytesReceived / 1024 / 1024).toFixed(1)
  const label = `[download] ${entry.path} #${entry.attempt} ${entry.outcome} after ${(entry.elapsedMs / 1000).toFixed(1)}s, ${mb} MB`
  if (entry.outcome === 'failed') console.warn(label, entry)
  else console.debug(label, entry)
}

export interface RawDownloadOptions {
  /** Bytes received so far for this attempt (resets to 0 on a retry). */
  onProgress?: (loadedBytes: number) => void
  signal?: AbortSignal
}

async function readBody(
  res: Response,
  onProgress?: (loadedBytes: number) => void,
): Promise<ArrayBuffer> {
  if (!onProgress || !res.body) return res.arrayBuffer()

  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    loaded += value.byteLength
    onProgress(loaded)
  }

  const out = new Uint8Array(loaded)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out.buffer
}

type Json = Record<string, unknown> | unknown[] | string | number | boolean | null

export class GitHubClient {
  private token: string
  private baseUrl = 'https://api.github.com'
  /** Base backoff between retries of interrupted raw downloads. */
  retryDelayMs = 700

  constructor(token: string) {
    this.token = token
  }

  private headers(extra?: HeadersInit): Headers {
    const h = new Headers({
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    })
    // Apply extras after defaults so callers can override Accept (e.g. raw content)
    if (extra) {
      const more = new Headers(extra)
      more.forEach((value, key) => {
        h.set(key, value)
      })
    }
    return h
  }

  private inflight = new Map<string, Promise<unknown>>()

  /** Identical concurrent GETs share one network request. */
  private dedupe<T>(key: string, run: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key)
    if (existing) return existing as Promise<T>
    const promise = run().finally(() => this.inflight.delete(key))
    this.inflight.set(key, promise)
    return promise
  }

  private request<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<{ data: T; headers: Headers }> {
    const url = path.startsWith('http') ? path : `${this.baseUrl}${path}`
    const method = (options.method ?? 'GET').toUpperCase()
    if (method === 'GET') {
      // Revalidate with the browser cache: unchanged responses come back as 304,
      // which GitHub does not count against the rate limit.
      return this.dedupe(`GET ${url}`, () =>
        this.send<T>(url, { cache: 'no-cache', ...options }),
      )
    }
    return this.send<T>(url, options)
  }

  private async send<T>(
    url: string,
    options: RequestInit,
  ): Promise<{ data: T; headers: Headers }> {
    const res = await fetch(url, {
      ...options,
      headers: this.headers(options.headers),
    })

    const remaining = res.headers.get('x-ratelimit-remaining')
    const reset = res.headers.get('x-ratelimit-reset')
    const retryAfter = res.headers.get('retry-after')

    if (!res.ok) {
      let message = `GitHub API error (${res.status})`
      try {
        const body = (await res.json()) as { message?: string }
        if (body.message) message = body.message
      } catch {
        // ignore parse errors
      }
      throw new GitHubError(message, res.status, {
        rateLimitRemaining: remaining ? Number(remaining) : undefined,
        rateLimitReset: reset ? Number(reset) : undefined,
        retryAfter: retryAfter ? Number(retryAfter) : undefined,
      })
    }

    if (res.status === 204) {
      return { data: undefined as T, headers: res.headers }
    }

    const data = (await res.json()) as T
    return { data, headers: res.headers }
  }

  async getAuthenticatedUser(): Promise<{ login: string }> {
    const { data } = await this.request<{ login: string }>('/user')
    return data
  }

  async getRepo(owner: string, repo: string): Promise<GitHubRepo> {
    const { data } = await this.request<GitHubRepo>(`/repos/${owner}/${repo}`)
    return data
  }

  async getRef(owner: string, repo: string, branch: string): Promise<GitRef> {
    const { data } = await this.request<GitRef>(
      `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    )
    return data
  }

  async getCommit(owner: string, repo: string, sha: string): Promise<GitCommit> {
    const { data } = await this.request<GitCommit>(
      `/repos/${owner}/${repo}/git/commits/${sha}`,
    )
    return data
  }

  async getTree(
    owner: string,
    repo: string,
    treeSha: string,
    recursive = false,
  ): Promise<GitTree> {
    const q = recursive ? '?recursive=1' : ''
    const { data } = await this.request<GitTree>(
      `/repos/${owner}/${repo}/git/trees/${treeSha}${q}`,
    )
    return data
  }

  async getBlob(owner: string, repo: string, sha: string): Promise<GitBlob> {
    const { data } = await this.request<GitBlob>(
      `/repos/${owner}/${repo}/git/blobs/${sha}`,
    )
    return data
  }

  async createBlob(
    owner: string,
    repo: string,
    content: string,
    encoding: 'utf-8' | 'base64' = 'base64',
  ): Promise<{ sha: string }> {
    const body = JSON.stringify({ content, encoding } satisfies Json)
    // A blob is content-addressed, so repeating the same request is always safe.
    for (let attempt = 0; ; attempt++) {
      await this.waitOutWritePause()
      try {
        const { data } = await this.request<{ sha: string }>(
          `/repos/${owner}/${repo}/git/blobs`,
          { method: 'POST', body },
        )
        return data
      } catch (error) {
        if (attempt >= BLOB_RETRIES) throw error
        if (error instanceof GitHubError && isRateLimitError(error)) {
          const secondary =
            error.retryAfter != null || error.message.toLowerCase().includes('secondary')
          // The hourly quota is exhausted; waiting a minute will not help.
          if (!secondary) throw error
          this.holdWrites(this.retryDelayMs === 0 ? 0 : (error.retryAfter ?? 60) * 1000)
          continue
        }
        if (
          error instanceof TypeError ||
          (error instanceof GitHubError && error.status >= 500)
        ) {
          this.holdWrites(this.retryDelayMs * 2 ** attempt)
          continue
        }
        throw error
      }
    }
  }

  private writePauseUntil = 0

  /** Parallel blob uploads share one pause, so a slow-down applies to all of them. */
  private holdWrites(ms: number) {
    this.writePauseUntil = Math.max(this.writePauseUntil, Date.now() + ms)
  }

  private async waitOutWritePause() {
    const wait = this.writePauseUntil - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  }

  async createTree(
    owner: string,
    repo: string,
    tree: GitTreeEntry[],
    baseTree?: string,
  ): Promise<{ sha: string }> {
    const body: Record<string, unknown> = { tree }
    if (baseTree) body.base_tree = baseTree
    const { data } = await this.request<{ sha: string }>(
      `/repos/${owner}/${repo}/git/trees`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    )
    return data
  }

  /** `sha: null` deletes a path; `content` creates a text blob inline (no extra request). */
  async createTreeRaw(
    owner: string,
    repo: string,
    tree: Array<{
      path: string
      mode: '100644' | '100755' | '040000' | '160000' | '120000'
      type: 'blob' | 'tree' | 'commit'
      sha?: string | null
      content?: string
    }>,
    baseTree?: string,
  ): Promise<{ sha: string }> {
    const body: Record<string, unknown> = { tree }
    if (baseTree) body.base_tree = baseTree
    const { data } = await this.request<{ sha: string }>(
      `/repos/${owner}/${repo}/git/trees`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    )
    return data
  }

  async createCommit(
    owner: string,
    repo: string,
    message: string,
    treeSha: string,
    parents: string[],
  ): Promise<{ sha: string }> {
    const body: Record<string, unknown> = {
      message,
      tree: treeSha,
    }
    // Omit parents for the first commit in an empty repository
    if (parents.length > 0) body.parents = parents

    const { data } = await this.request<{ sha: string }>(
      `/repos/${owner}/${repo}/git/commits`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    )
    return data
  }

  /** Create or update a text file via Contents API (works on empty repos). */
  async putTextFile(
    owner: string,
    repo: string,
    path: string,
    content: string,
    message: string,
    branch: string,
    sha?: string,
  ): Promise<{ commitSha: string; treeSha: string }> {
    const bytes = new TextEncoder().encode(content)
    let binary = ''
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!)
    }
    const body: Record<string, unknown> = {
      message,
      content: btoa(binary),
      branch,
    }
    if (sha) body.sha = sha

    const { data } = await this.request<{
      commit: { sha: string; tree: { sha: string } }
    }>(
      `/repos/${owner}/${repo}/contents/${path
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      },
    )
    return { commitSha: data.commit.sha, treeSha: data.commit.tree.sha }
  }

  async updateRef(
    owner: string,
    repo: string,
    branch: string,
    sha: string,
    force = false,
  ): Promise<GitRef> {
    const { data } = await this.request<GitRef>(
      `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ sha, force }),
      },
    )
    return data
  }

  async createRef(
    owner: string,
    repo: string,
    branch: string,
    sha: string,
  ): Promise<GitRef> {
    const { data } = await this.request<GitRef>(`/repos/${owner}/${repo}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({
        ref: `refs/heads/${branch}`,
        sha,
      }),
    })
    return data
  }

  async isRepoEmpty(owner: string, repo: string, branch: string): Promise<boolean> {
    try {
      await this.getRef(owner, repo, branch)
      return false
    } catch (error) {
      if (error instanceof GitHubError) {
        const msg = error.message.toLowerCase()
        if (
          error.status === 404 ||
          error.status === 409 ||
          msg.includes('git repository is empty')
        ) {
          return true
        }
      }
      throw error
    }
  }

  async getContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string,
  ): Promise<{
    type: string
    encoding?: string
    content?: string
    sha: string
    size: number
    path: string
  }> {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : ''
    const { data } = await this.request<{
      type: string
      encoding?: string
      content?: string
      sha: string
      size: number
      path: string
    }>(`/repos/${owner}/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}${q}`)
    return data
  }

  async getRawContent(
    owner: string,
    repo: string,
    path: string,
    ref: string,
    cache: RequestCache = 'no-cache',
    options?: RawDownloadOptions,
  ): Promise<ArrayBuffer> {
    const url = `${this.baseUrl}/repos/${owner}/${repo}/contents/${path
      .split('/')
      .map(encodeURIComponent)
      .join('/')}?ref=${encodeURIComponent(ref)}`
    const run = () => this.fetchRaw(url, cache, options)
    // Streamed downloads report their own progress, so they are never shared.
    return options?.onProgress || options?.signal ? run() : this.dedupe(`RAW ${url}`, run)
  }

  private async fetchRaw(
    url: string,
    cache: RequestCache,
    options?: RawDownloadOptions,
  ): Promise<ArrayBuffer> {
    {
      let lastError: unknown
      const path = decodeURIComponent(new URL(url).pathname.split('/contents/')[1] ?? url)
      for (let attempt = 0; attempt <= RAW_RETRIES; attempt++) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, this.retryDelayMs * 2 ** (attempt - 1)))
        }
        if (options?.signal?.aborted) throw new DOMException('Download cancelled', 'AbortError')
        options?.onProgress?.(0)

        const started = performance.now()
        let headersMs: number | null = null
        let bytesReceived = 0
        let contentLength: number | null = null
        let status: number | null = null
        const track = (loaded: number) => {
          bytesReceived = loaded
          options?.onProgress?.(loaded)
        }
        const log = (outcome: 'ok' | 'failed', error?: unknown) =>
          logRawAttempt({
            path,
            attempt: attempt + 1,
            outcome,
            startedAt: new Date(Date.now() - (performance.now() - started)).toISOString(),
            elapsedMs: Math.round(performance.now() - started),
            headersMs,
            bytesReceived,
            contentLength,
            status,
            error: error ? `${(error as Error).name}: ${(error as Error).message}` : undefined,
          })

        try {
          const res = await fetch(url, {
            cache,
            signal: options?.signal,
            headers: this.headers({ Accept: 'application/vnd.github.raw' }),
          })
          headersMs = Math.round(performance.now() - started)
          status = res.status
          const length = res.headers.get('content-length')
          contentLength = length ? Number(length) : null
          if (!res.ok) {
            const remaining = res.headers.get('x-ratelimit-remaining')
            const reset = res.headers.get('x-ratelimit-reset')
            throw new GitHubError(
              `Failed to fetch raw content (${res.status})`,
              res.status,
              {
                rateLimitRemaining: remaining ? Number(remaining) : undefined,
                rateLimitReset: reset ? Number(reset) : undefined,
              },
            )
          }
          // Reading the body can still fail if the connection drops mid-transfer.
          const body = await readBody(res, track)
          bytesReceived = body.byteLength
          log('ok')
          return body
        } catch (error) {
          lastError = error
          log('failed', error)
          if (error instanceof DOMException && error.name === 'AbortError') throw error
          const transient =
            error instanceof TypeError ||
            (error instanceof GitHubError && error.status >= 500)
          if (!transient) throw error
        }
      }
      if (lastError instanceof GitHubError) throw lastError
      throw new GitHubError(
        'Connection to GitHub was interrupted while downloading. Check your connection and try again.',
        0,
      )
    }
  }

  async testConnection(config: RepoConfig): Promise<ConnectionTestResult> {
    try {
      // Fine-grained PATs often cannot call /user without account permissions.
      // Validate via the storage repository only.
      const repo = await this.getRepo(config.owner, config.repo)

      if (!repo.private) {
        return {
          ok: false,
          message: 'Repository exists but is public. Use a private repository for storage.',
          details: {
            owner: config.owner,
            repo: config.repo,
            private: false,
          },
        }
      }

      if (repo.permissions && !repo.permissions.push) {
        return {
          ok: false,
          message: 'Token lacks write access to repository contents.',
          details: {
            owner: config.owner,
            repo: config.repo,
            private: true,
            permissions: 'read-only',
          },
        }
      }

      const branch = config.branch || repo.default_branch
      const empty = await this.isRepoEmpty(config.owner, config.repo, branch)

      return {
        ok: true,
        message: empty
          ? 'Connection successful. Empty repository will be initialized on first connect.'
          : 'Connection successful.',
        details: {
          owner: config.owner,
          repo: config.repo,
          private: true,
          branch,
          permissions: repo.permissions?.push ? 'read-write' : 'unknown',
        },
      }
    } catch (error) {
      if (error instanceof GitHubError) {
        if (error.status === 401) {
          return { ok: false, message: 'Invalid or expired GitHub token.' }
        }
        if (isRateLimitError(error)) {
          return { ok: false, message: sanitizeErrorMessage(error) }
        }
        if (error.status === 404) {
          return {
            ok: false,
            message:
              'Repository not found. Create the private repository first and ensure the token includes it.',
          }
        }
        if (error.status === 403) {
          return {
            ok: false,
            message:
              'Access denied. Check token permissions for Contents (read/write) on this repository.',
          }
        }
        return { ok: false, message: error.message }
      }
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'Connection failed.',
      }
    }
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunk = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\n/g, '')
  const binary = atob(cleaned)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}
