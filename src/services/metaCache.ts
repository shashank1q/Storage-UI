import { cacheDelete, cacheDeletePrefix, cacheGet, cacheSet } from '../lib/db'
import type { RepoConfig } from '../types'

/**
 * Metadata cache for one repository/branch. Entries are only trusted while the
 * stored head SHA matches the branch head on GitHub.
 */
export interface MetaStore {
  readonly scope: string
  getHead(): Promise<string | null>
  setHead(sha: string): Promise<void>
  get<T>(key: string): Promise<T | null>
  set<T>(key: string, value: T): Promise<void>
  delete(key: string): Promise<void>
  clear(): Promise<void>
}

export function scopeFor(config: RepoConfig): string {
  return `${config.owner}/${config.repo}@${config.branch}`
}

export class IdbMetaStore implements MetaStore {
  readonly scope: string
  private prefix: string

  constructor(scope: string) {
    this.scope = scope
    this.prefix = `meta|${scope}|`
  }

  async getHead(): Promise<string | null> {
    return this.get<string>('head')
  }

  async setHead(sha: string): Promise<void> {
    await this.set('head', sha)
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = await cacheGet<T>(this.prefix + key)
    return entry ? entry.data : null
  }

  async set<T>(key: string, value: T): Promise<void> {
    await cacheSet(this.prefix + key, value)
  }

  async delete(key: string): Promise<void> {
    await cacheDelete(this.prefix + key)
  }

  async clear(): Promise<void> {
    await cacheDeletePrefix(this.prefix)
  }
}

export class MemoryMetaStore implements MetaStore {
  readonly scope: string
  readonly data = new Map<string, unknown>()

  constructor(scope = 'test') {
    this.scope = scope
  }

  async getHead(): Promise<string | null> {
    return (this.data.get('head') as string | undefined) ?? null
  }

  async setHead(sha: string): Promise<void> {
    this.data.set('head', sha)
  }

  async get<T>(key: string): Promise<T | null> {
    const value = this.data.get(key) as T | undefined
    return value === undefined ? null : structuredClone(value)
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.data.set(key, structuredClone(value))
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key)
  }

  async clear(): Promise<void> {
    this.data.clear()
  }
}
