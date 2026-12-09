import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/auth-context'
import { Spinner } from '../common/Spinner'
import { ArrowLeftIcon, ChevronRightIcon } from '../common/Icons'
import { Logo } from '../common/Logo'
import { APP_NAME } from '../../lib/constants'
import { sanitizeErrorMessage } from '../../github/errors'

export function SettingsPage() {
  const {
    config,
    testConnection,
    updateToken,
    updateRepo,
    clearSavedCredentials,
    logout,
  } = useAuth()

  const [password, setPassword] = useState('')
  const [token, setToken] = useState('')
  const [owner, setOwner] = useState(config?.owner ?? '')
  const [repo, setRepo] = useState(config?.repo ?? '')
  const [branch, setBranch] = useState(config?.branch ?? 'main')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await fn()
    } catch (err) {
      setError(sanitizeErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-3 py-3 sm:px-6">
          <Link
            to="/"
            title="Back to My Drive"
            aria-label="Back to My Drive"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:border-sky-300 hover:text-sky-700"
          >
            <ArrowLeftIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Back</span>
          </Link>
          <Link
            to="/"
            className="flex items-center gap-2 text-sm text-slate-600 hover:text-sky-700"
          >
            <Logo className="h-6 w-6" />
            {APP_NAME}
            <ChevronRightIcon className="h-4 w-4 text-slate-300" />
            Settings
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl space-y-4 px-3 py-5 sm:space-y-5 sm:px-6 sm:py-6">
        {(message || error) && (
          <div className="space-y-2">
            {message && (
              <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                {message}
              </p>
            )}
            {error && (
              <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Connected repository
            </h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex gap-3">
                <dt className="w-24 shrink-0 text-slate-500">Owner</dt>
                <dd className="min-w-0 break-all font-medium text-slate-900">
                  {config?.owner}
                </dd>
              </div>
              <div className="flex gap-3">
                <dt className="w-24 shrink-0 text-slate-500">Repository</dt>
                <dd className="min-w-0 break-all font-medium text-slate-900">
                  {config?.repo}
                </dd>
              </div>
              <div className="flex gap-3">
                <dt className="w-24 shrink-0 text-slate-500">Branch</dt>
                <dd className="font-medium text-slate-900">{config?.branch}</dd>
              </div>
            </dl>
            <button
              type="button"
              disabled={busy}
              className="btn-secondary mt-4"
              onClick={() =>
                void run(async () => {
                  const result = await testConnection()
                  if (result.ok) setMessage(result.message)
                  else setError(result.message)
                })
              }
            >
              {busy ? <Spinner className="h-4 w-4" /> : 'Test connection'}
            </button>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Change GitHub token
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Requires your application password. Token is encrypted before saving.
            </p>
            <div className="mt-4 space-y-3">
              <input
                type="password"
                placeholder="Application password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
              />
              <input
                type="password"
                placeholder="New fine-grained PAT"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="input"
                autoComplete="off"
              />
              <button
                type="button"
                disabled={busy || !password || !token}
                className="btn-primary"
                onClick={() =>
                  void run(async () => {
                    await updateToken(password, token)
                    setToken('')
                    setMessage('Token updated.')
                  })
                }
              >
                Update token
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-2 xl:col-span-1">
            <h2 className="text-base font-semibold text-slate-900">
              Change storage repository
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
              <input
                type="password"
                placeholder="Application password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input sm:col-span-2 xl:col-span-1"
              />
              <input
                placeholder="Owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className="input"
              />
              <input
                placeholder="Repository"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                className="input"
              />
              <input
                placeholder="Branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="input"
              />
              <button
                type="button"
                disabled={busy || !password}
                className="btn-primary sm:col-span-2 xl:col-span-1"
                onClick={() =>
                  void run(async () => {
                    await updateRepo(password, { owner, repo, branch })
                    setMessage('Repository configuration updated.')
                  })
                }
              >
                Save repository
              </button>
            </div>
          </section>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">Session</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={logout}>
              Logout
            </button>
            <button
              type="button"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
              onClick={() =>
                void run(async () => {
                  if (
                    !confirm('Clear all saved credentials from this browser?')
                  ) {
                    return
                  }
                  await clearSavedCredentials()
                })
              }
            >
              Clear local credentials
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}
