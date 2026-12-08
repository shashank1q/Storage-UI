import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()

vi.stubGlobal('sessionStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value)
  },
  removeItem: (key: string) => {
    store.delete(key)
  },
  clear: () => store.clear(),
})

import { clearSession, loadSession, saveSession } from '../lib/session'

describe('session persistence', () => {
  beforeEach(() => {
    store.clear()
  })

  it('saves and restores an unlocked session', () => {
    saveSession({
      token: 'github_pat_test',
      config: { owner: 'user', repo: 'storage', branch: 'main' },
    })
    expect(loadSession()).toEqual({
      token: 'github_pat_test',
      config: { owner: 'user', repo: 'storage', branch: 'main' },
    })
  })

  it('clears session on logout', () => {
    saveSession({
      token: 't',
      config: { owner: 'a', repo: 'b', branch: 'main' },
    })
    clearSession()
    expect(loadSession()).toBeNull()
  })

  it('rejects malformed session payloads', () => {
    store.set('fileshare-session', JSON.stringify({ token: 'only' }))
    expect(loadSession()).toBeNull()
  })
})
