export class GitHubError extends Error {
  status: number
  rateLimitRemaining?: number
  rateLimitReset?: number
  /** Seconds GitHub asked us to wait, from the Retry-After header. */
  retryAfter?: number

  constructor(
    message: string,
    status: number,
    extras?: { rateLimitRemaining?: number; rateLimitReset?: number; retryAfter?: number },
  ) {
    super(message)
    this.name = 'GitHubError'
    this.status = status
    this.rateLimitRemaining = extras?.rateLimitRemaining
    this.rateLimitReset = extras?.rateLimitReset
    this.retryAfter = extras?.retryAfter
  }
}

export function isRateLimitError(error: unknown): boolean {
  if (!(error instanceof GitHubError)) return false
  if (error.status === 429) return true
  if (error.status !== 403) return false
  const msg = error.message.toLowerCase()
  if (msg.includes('rate limit') || msg.includes('api rate limit')) return true
  // GitHub sends remaining=0 when the quota is exhausted
  return error.rateLimitRemaining === 0
}

export function sanitizeErrorMessage(error: unknown): string {
  if (error instanceof GitHubError) {
    if (error.status === 401) return 'Invalid or expired GitHub token.'
    if (isRateLimitError(error)) {
      const reset = error.rateLimitReset
        ? new Date(error.rateLimitReset * 1000).toLocaleTimeString()
        : 'later'
      return `GitHub API rate limit exceeded. Try again after ${reset}.`
    }
    if (error.status === 403) {
      return 'Access denied. Check that the token has Contents (read/write) on the storage repository.'
    }
    if (error.status === 404) return 'Repository or resource not found.'
    if (error.status === 409) {
      if (error.message.toLowerCase().includes('git repository is empty')) {
        return 'Could not initialize empty repository. Check Contents (read/write) permission and try Unlock again.'
      }
      return 'Commit conflict. Refresh and try again.'
    }
    if (error.status === 422) return 'GitHub rejected the request. Check repository state.'
    return error.message || `GitHub API error (${error.status}).`
  }
  if (error instanceof Error) {
    const msg = error.message
    if (/ghp_|github_pat_/i.test(msg)) return 'An unexpected error occurred.'
    return msg
  }
  return 'An unexpected error occurred.'
}
