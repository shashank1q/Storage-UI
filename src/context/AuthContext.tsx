import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { encryptToken, decryptToken } from '../lib/crypto'
import {
  clearCredentials,
  loadCredentials,
  saveCredentials,
  cacheClear,
} from '../lib/db'
import { clearSession, loadSession, saveSession } from '../lib/session'
import { GitHubClient } from '../github/client'
import { FileShareStorage } from '../github/storage'
import { sanitizeErrorMessage } from '../github/errors'
import type { ConnectionTestResult, RepoConfig, StoredCredentials } from '../types'
import { AuthContext, type AuthContextValue } from './auth-context'


/** No network: the workspace's head lookup is the first (and validating) request. */
function openStorage(token: string, config: RepoConfig): FileShareStorage {
  return new FileShareStorage(token, config)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [stored, setStored] = useState<StoredCredentials | null>(null)
  const [storage, setStorage] = useState<FileShareStorage | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const creds = await loadCredentials()
        if (cancelled) return
        setStored(creds)

        // Restore unlocked session for this browser tab (survives refresh)
        const session = loadSession()
        if (session && creds) {
          const sameRepo =
            session.config.owner === creds.config.owner &&
            session.config.repo === creds.config.repo &&
            session.config.branch === creds.config.branch
          if (sameRepo) {
            setStorage(openStorage(session.token, creds.config))
          } else {
            clearSession()
          }
        }
      } catch {
        if (!cancelled) setStored(null)
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const setup = useCallback(
    async (params: {
      password: string
      token: string
      owner: string
      repo: string
      branch: string
    }) => {
      setError(null)
      const config: RepoConfig = {
        owner: params.owner.trim(),
        repo: params.repo.trim(),
        branch: params.branch.trim() || 'main',
      }
      const token = params.token.trim()
      const client = new GitHubClient(token)
      const result = await client.testConnection(config)
      if (!result.ok) {
        throw new Error(result.message)
      }

      const encrypted = await encryptToken(token, params.password)
      const record: StoredCredentials = {
        encrypted,
        config,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      await saveCredentials(record)
      setStored(record)

      const store = openStorage(token, config)
      saveSession({ token, config })
      setStorage(store)
    },
    [],
  )

  const unlock = useCallback(
    async (password: string) => {
      setError(null)
      if (!stored) throw new Error('No saved credentials')
      try {
        const token = await decryptToken(stored.encrypted, password)
        const store = openStorage(token, stored.config)
        await store.getHeadSha()
        saveSession({ token, config: stored.config })
        setStorage(store)
      } catch (err) {
        const message = sanitizeErrorMessage(err)
        setError(message)
        throw new Error(message)
      }
    },
    [stored],
  )

  const logout = useCallback(() => {
    clearSession()
    setStorage(null)
    setError(null)
  }, [])

  const clearSavedCredentials = useCallback(async () => {
    clearSession()
    await clearCredentials()
    await cacheClear()
    setStored(null)
    setStorage(null)
    setError(null)
  }, [])

  const testConnection = useCallback(async (): Promise<ConnectionTestResult> => {
    if (!storage) {
      return { ok: false, message: 'Not connected.' }
    }
    return storage.client.testConnection(storage.getConfig())
  }, [storage])

  const updateToken = useCallback(
    async (password: string, token: string) => {
      if (!stored) throw new Error('No saved credentials')
      await decryptToken(stored.encrypted, password)
      const nextToken = token.trim()
      const client = new GitHubClient(nextToken)
      const result = await client.testConnection(stored.config)
      if (!result.ok) throw new Error(result.message)

      const encrypted = await encryptToken(nextToken, password)
      const record: StoredCredentials = {
        ...stored,
        encrypted,
        updated_at: new Date().toISOString(),
      }
      await saveCredentials(record)
      setStored(record)
      const store = openStorage(nextToken, stored.config)
      saveSession({ token: nextToken, config: stored.config })
      setStorage(store)
    },
    [stored],
  )

  const updateRepo = useCallback(
    async (password: string, config: RepoConfig, token?: string) => {
      if (!stored) throw new Error('No saved credentials')
      const existingToken = await decryptToken(stored.encrypted, password)
      const useToken = token?.trim() || existingToken
      const client = new GitHubClient(useToken)
      const nextConfig: RepoConfig = {
        owner: config.owner.trim(),
        repo: config.repo.trim(),
        branch: config.branch.trim() || 'main',
      }
      const result = await client.testConnection(nextConfig)
      if (!result.ok) throw new Error(result.message)

      const encrypted = token
        ? await encryptToken(token.trim(), password)
        : stored.encrypted

      const record: StoredCredentials = {
        encrypted,
        config: nextConfig,
        created_at: stored.created_at,
        updated_at: new Date().toISOString(),
      }
      await saveCredentials(record)
      await cacheClear()
      setStored(record)
      const store = openStorage(useToken, nextConfig)
      saveSession({ token: useToken, config: nextConfig })
      setStorage(store)
    },
    [stored],
  )

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      hasCredentials: !!stored,
      unlocked: !!storage,
      storage,
      config: storage?.getConfig() ?? stored?.config ?? null,
      error,
      setup,
      unlock,
      logout,
      clearSavedCredentials,
      testConnection,
      updateToken,
      updateRepo,
    }),
    [
      ready,
      stored,
      storage,
      error,
      setup,
      unlock,
      logout,
      clearSavedCredentials,
      testConnection,
      updateToken,
      updateRepo,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
