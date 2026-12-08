import { createContext, useContext } from 'react'
import type { FileShareStorage } from '../github/storage'
import type { ConnectionTestResult, RepoConfig } from '../types'

export interface AuthContextValue {
  ready: boolean
  hasCredentials: boolean
  unlocked: boolean
  storage: FileShareStorage | null
  config: RepoConfig | null
  error: string | null
  setup: (params: {
    password: string
    token: string
    owner: string
    repo: string
    branch: string
  }) => Promise<void>
  unlock: (password: string) => Promise<void>
  logout: () => void
  clearSavedCredentials: () => Promise<void>
  testConnection: () => Promise<ConnectionTestResult>
  updateToken: (password: string, token: string) => Promise<void>
  updateRepo: (
    password: string,
    config: RepoConfig,
    token?: string,
  ) => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
