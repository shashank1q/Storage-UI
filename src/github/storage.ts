import {
  DATA_PREFIX,
  METADATA_FILES_PREFIX,
  METADATA_FOLDERS_PREFIX,
  METADATA_ROOT_PATH,
} from '../lib/constants'
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  GitHubClient,
  type RawDownloadOptions,
} from './client'
import { GitHubError } from './errors'
import {
  METADATA_VERSION,
  type FileMeta,
  type FolderMeta,
  type RepoConfig,
  type RootIndex,
} from '../types'

const HEAD_TTL_MS = 15_000
const COMMIT_SHA = /^[0-9a-f]{40}$/

export interface CommitChanges {
  blobs?: Array<{ path: string; sha: string }>
  texts?: Array<{ path: string; content: string }>
  deletes?: string[]
}

export function isEmptyRepoError(error: unknown): boolean {
  return (
    error instanceof GitHubError &&
    (error.status === 409 || error.message.toLowerCase().includes('repository is empty'))
  )
}

export function emptyRoot(): RootIndex {
  return {
    version: METADATA_VERSION,
    folder_ids: [],
    file_ids: [],
    updated_at: new Date().toISOString(),
  }
}

export class FileShareStorage {
  readonly client: GitHubClient
  private config: RepoConfig
  private head: { sha: string | null; at: number } | null = null
  private headRequest: Promise<string | null> | null = null
  private treeByCommit = new Map<string, string>()

  constructor(token: string, config: RepoConfig) {
    this.client = new GitHubClient(token)
    this.config = { ...config }
  }

  getConfig(): RepoConfig {
    return this.config
  }

  private get owner() {
    return this.config.owner
  }

  private get repo() {
    return this.config.repo
  }

  private get branch() {
    return this.config.branch
  }

  /** Last known branch head; reads are pinned to it so they stay consistent and cacheable. */
  get headSha(): string | null {
    return this.head?.sha ?? null
  }

  setHeadSha(sha: string | null): void {
    this.head = { sha, at: Date.now() }
  }

  /** Branch head commit SHA, or null for an empty repository. */
  async getHeadSha(force = false): Promise<string | null> {
    if (!force && this.head && Date.now() - this.head.at < HEAD_TTL_MS) {
      return this.head.sha
    }
    if (this.headRequest) return this.headRequest

    this.headRequest = (async () => {
      try {
        const ref = await this.client.getRef(this.owner, this.repo, this.branch)
        this.setHeadSha(ref.object.sha)
        return ref.object.sha
      } catch (error) {
        if (isEmptyRepoError(error)) {
          this.setHeadSha(null)
          return null
        }
        throw error
      } finally {
        this.headRequest = null
      }
    })()
    return this.headRequest
  }

  /** Contents API is the only way to create the first commit on an empty repo. */
  async bootstrapEmptyRepo(): Promise<RootIndex> {
    const root = emptyRoot()
    const { commitSha, treeSha } = await this.client.putTextFile(
      this.owner,
      this.repo,
      METADATA_ROOT_PATH,
      JSON.stringify(root, null, 2),
      'Initialize FileShare storage',
      this.branch,
    )
    this.treeByCommit.set(commitSha, treeSha)
    this.setHeadSha(commitSha)
    return root
  }

  async getRoot(): Promise<RootIndex> {
    return this.readJson<RootIndex>(METADATA_ROOT_PATH)
  }

  async getFolder(id: string): Promise<FolderMeta> {
    return this.readJson<FolderMeta>(this.folderPath(id))
  }

  async getFile(id: string): Promise<FileMeta> {
    return this.readJson<FileMeta>(this.fileMetaPath(id))
  }

  private readRef(): { ref: string; cache: RequestCache } {
    const ref = this.headSha ?? this.branch
    // Content at a commit SHA never changes, so the browser cache can serve it directly.
    return { ref, cache: COMMIT_SHA.test(ref) ? 'force-cache' : 'no-cache' }
  }

  async readJson<T>(path: string): Promise<T> {
    const { ref, cache } = this.readRef()
    const buffer = await this.client.getRawContent(this.owner, this.repo, path, ref, cache)
    const parsed = JSON.parse(new TextDecoder().decode(buffer).trim()) as
      | T
      | { content?: string; encoding?: string }

    if (
      parsed &&
      typeof parsed === 'object' &&
      'encoding' in parsed &&
      parsed.encoding === 'base64' &&
      typeof parsed.content === 'string'
    ) {
      return JSON.parse(
        new TextDecoder().decode(base64ToUint8Array(parsed.content)),
      ) as T
    }
    return parsed as T
  }

  async createBlobFromArrayBuffer(data: ArrayBuffer): Promise<string> {
    const blob = await this.client.createBlob(
      this.owner,
      this.repo,
      arrayBufferToBase64(data),
      'base64',
    )
    return blob.sha
  }

  async downloadChunk(
    fileId: string,
    chunkName: string,
    options?: RawDownloadOptions,
  ): Promise<ArrayBuffer> {
    // Chunk bodies are large: bypass the HTTP cache, which can break them
    // mid-transfer. The download service keeps its own copy.
    const { ref } = this.readRef()
    return this.client.getRawContent(
      this.owner,
      this.repo,
      this.chunkPath(fileId, chunkName),
      ref,
      'no-store',
      options,
    )
  }

  /**
   * One commit on top of `parentSha`. Metadata goes inline in the tree request,
   * so the cost is: [getCommit] + createTree + createCommit + updateRef.
   * The non-forced ref update rejects the commit if the branch moved.
   */
  async commit(
    message: string,
    changes: CommitChanges,
    parentSha: string | null,
  ): Promise<string> {
    const tree = [
      ...(changes.blobs ?? []).map((b) => ({
        path: b.path,
        mode: '100644' as const,
        type: 'blob' as const,
        sha: b.sha,
      })),
      ...(changes.texts ?? []).map((t) => ({
        path: t.path,
        mode: '100644' as const,
        type: 'blob' as const,
        content: t.content,
      })),
      ...(changes.deletes ?? []).map((path) => ({
        path,
        mode: '100644' as const,
        type: 'blob' as const,
        sha: null,
      })),
    ]
    if (tree.length === 0 && parentSha) return parentSha

    let baseTree: string | undefined
    if (parentSha) {
      baseTree =
        this.treeByCommit.get(parentSha) ??
        (await this.client.getCommit(this.owner, this.repo, parentSha)).tree.sha
    }

    const newTree = await this.client.createTreeRaw(this.owner, this.repo, tree, baseTree)
    const commit = await this.client.createCommit(
      this.owner,
      this.repo,
      message,
      newTree.sha,
      parentSha ? [parentSha] : [],
    )

    try {
      if (parentSha) {
        await this.client.updateRef(this.owner, this.repo, this.branch, commit.sha, false)
      } else {
        await this.client.createRef(this.owner, this.repo, this.branch, commit.sha)
      }
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) {
        throw new GitHubError(
          'The repository changed on GitHub since it was loaded. Refresh, then save again.',
          409,
        )
      }
      throw error
    }

    this.treeByCommit.set(commit.sha, newTree.sha)
    this.setHeadSha(commit.sha)
    return commit.sha
  }

  folderPath(id: string): string {
    return `${METADATA_FOLDERS_PREFIX}${id}.json`
  }

  fileMetaPath(id: string): string {
    return `${METADATA_FILES_PREFIX}${id}.json`
  }

  chunkPath(fileId: string, chunkName: string): string {
    return `${DATA_PREFIX}${fileId}/${chunkName}`
  }
}
