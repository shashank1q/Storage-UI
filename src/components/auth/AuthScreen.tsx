import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/auth-context'
import { APP_NAME } from '../../lib/constants'
import { Logo } from '../common/Logo'
import { Spinner } from '../common/Spinner'
import { sanitizeErrorMessage } from '../../github/errors'

export function AuthScreen() {
  const { hasCredentials, setup, unlock, clearSavedCredentials } = useAuth()
  // The screen follows whether credentials exist; the user can switch by hand, and that
  // choice only counts until the credentials state changes.
  type Mode = 'unlock' | 'setup'
  const [chosen, setChosen] = useState<{ mode: Mode; hadCredentials: boolean } | null>(null)
  const mode: Mode =
    chosen && chosen.hadCredentials === hasCredentials
      ? chosen.mode
      : hasCredentials
        ? 'unlock'
        : 'setup'
  const setMode = (next: Mode) => setChosen({ mode: next, hadCredentials: hasCredentials })

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [token, setToken] = useState('')
  const [owner, setOwner] = useState('')
  const [repo, setRepo] = useState('')
  const [branch, setBranch] = useState('main')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await unlock(password)
    } catch (err) {
      setError(sanitizeErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const onSetup = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (!token.trim() || !owner.trim() || !repo.trim()) {
      setError('Token, owner, and repository are required.')
      return
    }
    setBusy(true)
    try {
      await setup({ password, token, owner, repo, branch })
    } catch (err) {
      setError(sanitizeErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const onClear = async () => {
    if (
      !confirm(
        'Remove saved credentials from this browser? You will need to set up again.',
      )
    ) {
      return
    }
    await clearSavedCredentials()
    setMode('setup')
    setPassword('')
  }

  const isUnlock = mode === 'unlock' && hasCredentials

  return (
    <div className="relative flex min-h-dvh bg-slate-50">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 55% at 15% 10%, rgba(14,165,233,0.16), transparent 55%), radial-gradient(ellipse 50% 40% at 95% 90%, rgba(15,23,42,0.05), transparent)',
        }}
      />

      {/* Brand panel — desktop */}
      <aside className="relative hidden w-[38%] max-w-md flex-col justify-between border-r border-slate-200/80 bg-white/60 px-8 py-8 backdrop-blur-sm lg:flex xl:px-12">
        <div>
          <Logo className="h-14 w-14 shadow-lg shadow-sky-600/25 rounded-2xl" />
          <h1 className="font-display mt-6 text-4xl font-semibold tracking-tight text-slate-900">
            {APP_NAME}
          </h1>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-slate-600">
            Private file storage powered by your GitHub repository. Files stay
            in your account — this app never uses a shared backend.
          </p>
        </div>
        <ul className="space-y-3 text-sm text-slate-600">
          <li className="flex gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
            Encrypted token stored only in this browser
          </li>
          <li className="flex gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
            Large files split into 16&nbsp;MB chunks automatically
          </li>
          <li className="flex gap-2">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
            Fine-grained PAT — one private repo only
          </li>
          <li>
            <Link to="/help" className="font-medium text-sky-700 hover:underline">
              New here? Read the setup guide →
            </Link>
          </li>
        </ul>
      </aside>

      {/* Form panel */}
      <div className="relative flex flex-1 flex-col justify-center px-4 py-6 sm:px-8 lg:px-10 xl:px-16">
        {/* Mobile brand */}
        <div className="mb-5 flex items-center gap-3 lg:hidden">
          <Logo className="h-10 w-10 shrink-0" />
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-900">
              {APP_NAME}
            </h1>
            <p className="text-xs text-slate-500">
              Private storage via your GitHub repo
            </p>
          </div>
        </div>

        <div
          className={`mx-auto w-full ${
            isUnlock ? 'max-w-md' : 'max-w-3xl'
          }`}
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            {isUnlock ? (
              <form onSubmit={onUnlock} className="space-y-3.5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Welcome back
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Enter your application password to unlock.
                  </p>
                </div>
                <Field
                  label="Application password"
                  type="password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="current-password"
                  autoFocus
                />
                {error && <ErrorBanner message={error} />}
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy && <Spinner className="h-4 w-4 text-white" />}
                  Unlock
                </button>
                <div className="flex justify-between pt-0.5 text-xs text-slate-500">
                  <button
                    type="button"
                    className="hover:text-sky-700"
                    onClick={() => setMode('setup')}
                  >
                    Reconfigure
                  </button>
                  <Link to="/help" className="hover:text-sky-700">
                    Help
                  </Link>
                  <button
                    type="button"
                    className="hover:text-red-600"
                    onClick={() => void onClear()}
                  >
                    Clear saved credentials
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={onSetup} className="space-y-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Connect your repository
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      One password encrypts your token locally. Create the private
                      repo before connecting.
                    </p>
                  </div>
                  <Link
                    to="/help"
                    className="shrink-0 text-sm font-medium text-sky-700 hover:underline"
                  >
                    Need help? Setup guide
                  </Link>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <section className="space-y-3 rounded-xl bg-slate-50/80 p-3 sm:p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Application lock
                    </h3>
                    <Field
                      label="Password"
                      type="password"
                      value={password}
                      onChange={setPassword}
                      autoComplete="new-password"
                      autoFocus
                      hint="At least 8 characters. Not your GitHub password. It can't be recovered."
                    />
                    <Field
                      label="Confirm password"
                      type="password"
                      value={confirmPassword}
                      onChange={setConfirmPassword}
                      autoComplete="new-password"
                      hint="Type the same password again."
                    />
                  </section>

                  <section className="space-y-3 rounded-xl bg-slate-50/80 p-3 sm:p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      GitHub storage
                    </h3>
                    <Field
                      label="Fine-grained PAT"
                      type="password"
                      value={token}
                      onChange={setToken}
                      autoComplete="off"
                      placeholder="github_pat_..."
                      hint="Needs Contents: Read and write on this one repository."
                    />
                    <Field
                      label="Username or organization"
                      value={owner}
                      onChange={setOwner}
                      placeholder="your-username"
                      hint="The owner in github.com/owner/repo."
                    />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_7rem]">
                      <Field
                        label="Private repository"
                        value={repo}
                        onChange={setRepo}
                        placeholder="my-drive"
                        hint="Name only, not the URL. Must exist and be private."
                      />
                      <Field
                        label="Branch"
                        value={branch}
                        onChange={setBranch}
                        placeholder="main"
                        hint="Usually main."
                      />
                    </div>
                  </section>
                </div>

                {error && <ErrorBanner message={error} />}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                  {hasCredentials ? (
                    <button
                      type="button"
                      className="text-center text-xs text-slate-500 hover:text-sky-700 sm:text-left"
                      onClick={() => setMode('unlock')}
                    >
                      Back to unlock
                    </button>
                  ) : (
                    <p className="text-xs leading-relaxed text-slate-400 sm:max-w-xs">
                      Password unlocks this browser only. Your private repo is the
                      storage boundary.
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-primary w-full sm:w-auto sm:min-w-40"
                  >
                    {busy && <Spinner className="h-4 w-4 text-white" />}
                    Connect & Save
                  </button>
                </div>
              </form>
            )}
          </div>

          <p className="mt-3 hidden text-center text-xs text-slate-400 lg:block">
            Never commit tokens. Use Contents (read/write) + Metadata (read) on one
            private repository.
          </p>
        </div>
      </div>
    </div>
  )
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>
  )
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  autoComplete,
  autoFocus,
  hint,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
  autoComplete?: string
  autoFocus?: boolean
  hint?: string
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-700 sm:text-sm">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none ring-sky-500 focus:ring-2"
        required
      />
      {hint && <p className="mt-1 text-xs leading-snug text-slate-500">{hint}</p>}
    </div>
  )
}
