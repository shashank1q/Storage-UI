import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'

// Polyfill Web Crypto for Node test environment
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto })
}

describe('encryptToken / decryptToken', () => {
  it('round-trips a GitHub token', async () => {
    const { encryptToken, decryptToken } = await import('../lib/crypto')
    const token = 'github_pat_test_token_value_123'
    const password = 'correct-horse-battery'
    const record = await encryptToken(token, password)
    expect(record.ciphertext).toBeTruthy()
    expect(record.salt).toBeTruthy()
    expect(record.iv).toBeTruthy()
    expect(record.ciphertext).not.toContain(token)

    const decrypted = await decryptToken(record, password)
    expect(decrypted).toBe(token)
  })

  it('fails with an incorrect password', async () => {
    const { encryptToken, decryptToken } = await import('../lib/crypto')
    const record = await encryptToken('secret-token', 'right-password')
    await expect(decryptToken(record, 'wrong-password')).rejects.toThrow(
      /Incorrect password/,
    )
  })
})

describe('sha256Hex', () => {
  it('hashes known input', async () => {
    const { sha256Hex } = await import('../lib/crypto')
    const data = new TextEncoder().encode('hello')
    const hash = await sha256Hex(data)
    expect(hash).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    )
  })
})
