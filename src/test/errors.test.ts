import { describe, expect, it } from 'vitest'
import {
  GitHubError,
  isRateLimitError,
  sanitizeErrorMessage,
} from '../github/errors'

describe('GitHub error handling', () => {
  it('does not treat generic 403 as rate limit', () => {
    const error = new GitHubError('Resource not accessible by personal access token', 403, {
      rateLimitRemaining: 4990,
      rateLimitReset: Math.floor(Date.now() / 1000) + 3600,
    })
    expect(isRateLimitError(error)).toBe(false)
    expect(sanitizeErrorMessage(error)).toMatch(/Access denied/i)
  })

  it('detects rate limit when remaining is 0', () => {
    const error = new GitHubError('API rate limit exceeded', 403, {
      rateLimitRemaining: 0,
      rateLimitReset: 1_700_000_000,
    })
    expect(isRateLimitError(error)).toBe(true)
    expect(sanitizeErrorMessage(error)).toMatch(/rate limit exceeded/i)
  })

  it('detects 429 as rate limit', () => {
    const error = new GitHubError('Too many requests', 429)
    expect(isRateLimitError(error)).toBe(true)
  })

  it('maps 401 to invalid token message', () => {
    expect(sanitizeErrorMessage(new GitHubError('Bad credentials', 401))).toMatch(
      /Invalid or expired/i,
    )
  })

  it('never leaks token-looking strings from generic errors', () => {
    expect(
      sanitizeErrorMessage(new Error('failed with github_pat_ABCDEFG')),
    ).toBe('An unexpected error occurred.')
  })
})
