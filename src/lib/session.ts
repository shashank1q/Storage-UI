import type { RepoConfig } from '../types'

const SESSION_KEY = 'fileshare-session'

export interface SessionPayload {
  token: string
  config: RepoConfig
}

export function saveSession(payload: SessionPayload): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload))
  } catch {
    // sessionStorage may be unavailable
  }
}

export function loadSession(): SessionPayload | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SessionPayload
    if (!parsed?.token || !parsed?.config?.owner || !parsed?.config?.repo) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}
