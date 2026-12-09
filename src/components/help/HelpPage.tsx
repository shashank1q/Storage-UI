import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { APP_NAME } from '../../lib/constants'
import { ArrowLeftIcon } from '../common/Icons'
import { Logo } from '../common/Logo'

const SECTIONS = [
  { id: 'overview', label: 'How it works' },
  { id: 'step-1', label: '1. Create a private repository' },
  { id: 'step-2', label: '2. Create an access token' },
  { id: 'step-3', label: '3. Fill in the form' },
  { id: 'step-4', label: '4. Using GitDrive' },
  { id: 'remember', label: 'Things to remember' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
]

export function HelpPage() {
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-3 py-3 sm:px-6">
          <Link
            to="/"
            title="Back"
            aria-label="Back"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:border-sky-300 hover:text-sky-700"
          >
            <ArrowLeftIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Back</span>
          </Link>
          <Logo className="h-8 w-8 shrink-0" />
          <p className="font-display text-lg font-semibold text-slate-900">{APP_NAME}</p>
          <span className="text-sm text-slate-400">/</span>
          <p className="text-sm text-slate-600">Setup guide</p>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl gap-10 px-3 py-6 sm:px-6 sm:py-10">
        <nav
          aria-label="Guide sections"
          className="sticky top-24 hidden h-fit w-56 shrink-0 lg:block"
        >
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            On this page
          </p>
          <ul className="space-y-1 border-l border-slate-200">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="-ml-px block border-l border-transparent py-1 pl-3 text-sm text-slate-600 hover:border-sky-500 hover:text-sky-700"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main className="min-w-0 max-w-3xl flex-1 space-y-12">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
              Set up {APP_NAME}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              {APP_NAME} turns a <strong>private GitHub repository</strong> into your own file
              storage. This guide takes about five minutes and explains every field on the
              connect form.
            </p>
          </div>

          <Section id="overview" title="How it works">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Your files live in a private repository <strong>in your own GitHub account</strong>.
                There is no {APP_NAME} server, and nothing is sent anywhere except to GitHub.
              </li>
              <li>
                Large files are split into 16&nbsp;MB pieces automatically and put back together
                when you download them.
              </li>
              <li>
                You connect with a GitHub <em>access token</em>. {APP_NAME} encrypts it in this
                browser with a password you choose, so you only enter the token once.
              </li>
              <li>
                Uploads, moves, renames and deletes are collected locally. Press{' '}
                <strong>Save changes</strong> to send them all to GitHub as one commit.
              </li>
            </ul>
          </Section>

          <Section id="step-1" title="Step 1: Create a private repository">
            <Steps>
              <li>
                Sign in at{' '}
                <ExternalLink href="https://github.com/new">github.com/new</ExternalLink>.
              </li>
              <li>
                <strong>Repository name:</strong> anything you like, for example{' '}
                <Code>my-drive</Code>. You will type this exact name into the form later.
              </li>
              <li>
                Choose <strong>Private</strong>. {APP_NAME} refuses public repositories, because
                anyone on the internet could download your files.
              </li>
              <li>
                Leave <em>Add a README</em>, <em>.gitignore</em> and <em>license</em> off. An empty
                repository is fine: {APP_NAME} sets it up the first time you connect.
              </li>
              <li>
                Click <strong>Create repository</strong>.
              </li>
            </Steps>
            <Callout tone="tip">
              Use a repository only for {APP_NAME}. Don't mix it with code or other projects.
            </Callout>
          </Section>

          <Section id="step-2" title="Step 2: Create an access token">
            <p>
              The token is a long password that lets {APP_NAME} read and write{' '}
              <em>only</em> your storage repository. Use a <strong>fine-grained</strong> token, not
              a classic one: a classic token can reach all of your repositories.
            </p>
            <Steps>
              <li>
                Open{' '}
                <ExternalLink href="https://github.com/settings/personal-access-tokens/new">
                  github.com/settings/personal-access-tokens/new
                </ExternalLink>
                . (Or: profile photo → <em>Settings</em> → <em>Developer settings</em> →{' '}
                <em>Personal access tokens</em> → <em>Fine-grained tokens</em> →{' '}
                <em>Generate new token</em>.)
              </li>
              <li>
                <strong>Token name:</strong> for example <Code>GitDrive</Code>.
              </li>
              <li>
                <strong>Expiration:</strong> pick a date. A longer lifetime is more convenient,
                a shorter one is safer. You can replace an expired token later in{' '}
                <em>Settings</em>.
              </li>
              <li>
                <strong>Resource owner:</strong> the account (or organization) that owns the
                repository from Step 1.
              </li>
              <li>
                <strong>Repository access:</strong> choose <strong>Only select repositories</strong>{' '}
                and pick your storage repository. Do not choose <em>All repositories</em>.
              </li>
              <li>
                Open <strong>Repository permissions</strong> and set{' '}
                <strong>Contents → Read and write</strong>. <strong>Metadata → Read-only</strong>{' '}
                is added automatically. Leave everything else on <em>No access</em>.
              </li>
              <li>
                Click <strong>Generate token</strong> and copy it right away. It starts with{' '}
                <Code>github_pat_</Code>. GitHub shows it only once.
              </li>
            </Steps>
            <Callout tone="warning">
              Treat the token like a password. Never post it, commit it, or send it to anyone.
              If it leaks, delete it on GitHub and make a new one.
            </Callout>
          </Section>

          <Section id="step-3" title="Step 3: Fill in the form">
            <p>The connect form has two groups of fields.</p>

            <h3 className="mt-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Application lock
            </h3>
            <FieldGuide
              name="Password"
              example="a long, unique phrase"
              rules={['At least 8 characters.']}
            >
              A password you invent now. It encrypts your token in this browser and unlocks{' '}
              {APP_NAME} each time you return. It is <strong>not</strong> your GitHub password, it
              is never saved or sent anywhere, and it <strong>cannot be recovered</strong>. A
              password manager is a good place to keep it.
            </FieldGuide>
            <FieldGuide name="Confirm password" rules={['Must match the password exactly.']}>
              Type the same password again to catch typos.
            </FieldGuide>

            <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-slate-500">
              GitHub storage
            </h3>
            <FieldGuide name="Fine-grained PAT" example="github_pat_11ABC…">
              Paste the token from Step 2. The field is masked. Copy the whole value with no
              spaces before or after.
            </FieldGuide>
            <FieldGuide name="Username or organization" example="your-username">
              The owner part of your repository's address:{' '}
              <Code>github.com/<strong>owner</strong>/repo</Code>. Use the account that owns the
              repository, not necessarily the one you are signed in as.
            </FieldGuide>
            <FieldGuide
              name="Private repository"
              example="my-drive"
              rules={['The name only, not the full URL.', 'The repository must already exist.']}
            >
              The repository name from Step 1: the last part of{' '}
              <Code>github.com/owner/<strong>repo</strong></Code>.
            </FieldGuide>
            <FieldGuide name="Branch" example="main">
              The branch that stores your data. Leave it as <Code>main</Code> unless your repository
              uses a different default branch name (check the branch menu on the repository page).
            </FieldGuide>

            <p>
              Click <strong>Connect &amp; Save</strong>. {APP_NAME} checks that the repository
              exists, is private, and that your token can write to it. If something is wrong, you
              get a message explaining what (see{' '}
              <a href="#troubleshooting" className="text-sky-700 hover:underline">
                Troubleshooting
              </a>
              ). Otherwise your encrypted token is saved in this browser and the drive opens.
            </p>
          </Section>

          <Section id="step-4" title="Step 4: Using GitDrive">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>Coming back later:</strong> open the site and enter only your password.
              </li>
              <li>
                <strong>Upload:</strong> click <em>Upload</em> or drop files onto the page. They are
                staged in your browser first.
              </li>
              <li>
                <strong>Save changes:</strong> the button in the top bar shows how many changes are
                waiting. Press it to send everything to GitHub in one commit. <em>Discard</em>{' '}
                (in the yellow bar) throws the pending changes away.
              </li>
              <li>
                <strong>Open and download:</strong> click a folder to open it, double-click a file
                to preview it, or use the <em>⋮</em> menu to download, rename, move or delete.
                The <em>Back</em> button next to the breadcrumbs goes up one folder.
              </li>
              <li>
                <strong>Settings (gear icon):</strong> replace an expired token or change the
                repository. The <strong>logout</strong> icon next to it locks the app and clears
                the decrypted token from memory.
              </li>
            </ul>
          </Section>

          <Section id="remember" title="Things to remember">
            <div className="space-y-3">
              <Callout tone="warning" title="Your password cannot be recovered">
                If you forget it, choose <em>Clear saved credentials</em> on the unlock screen and
                connect again with a new password. Your files stay safe in the repository.
              </Callout>
              <Callout tone="warning" title="Press Save changes">
                Until you do, new uploads and edits exist only in this browser. Don't clear site
                data or saved credentials while changes are pending.
              </Callout>
              <Callout tone="info" title="Your files are not encrypted by GitDrive">
                The password protects your <em>token</em>. File contents are stored as they are in
                your private repository, so they are protected by GitHub's access control. Keep
                the repository private and your GitHub account secured with two-factor
                authentication.
              </Callout>
              <Callout tone="info" title="Each browser needs its own setup">
                Credentials are saved per browser and never synced. On a new device, repeat the
                form (you can reuse the same token while it is valid).
              </Callout>
              <Callout tone="info" title="Tokens expire">
                When yours does, loading and saving will fail with "Invalid or expired GitHub
                token". Create a new token (Step 2) and paste it in <em>Settings</em>.
              </Callout>
              <Callout tone="info" title="Don't edit the repository by hand">
                {APP_NAME} keeps an index in the <Code>.fileshare/</Code> folder and file pieces in{' '}
                <Code>data/</Code>. Renaming or deleting these on GitHub can corrupt your drive.
              </Callout>
              <Callout tone="info" title="Mind the repository size">
                GitHub recommends keeping a repository under about 1&nbsp;GB, and strongly under
                5&nbsp;GB. It is meant for documents, photos and modest media, not as an unlimited
                archive.
              </Callout>
              <Callout tone="info" title="GitHub rate limits">
                Heavy use can hit GitHub's API limits. If you see "rate limit exceeded", wait a few
                minutes and try again.
              </Callout>
              <Callout tone="info" title="Shared computers">
                Log out when you are done. On a computer that isn't yours, also choose{' '}
                <em>Clear saved credentials</em>.
              </Callout>
            </div>
          </Section>

          <Section id="troubleshooting" title="Troubleshooting">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">You see</th>
                    <th className="px-4 py-2.5 font-semibold">Fix</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 align-top">
                  <Row problem="Password must be at least 8 characters. / Passwords do not match.">
                    Choose a longer password and type it identically in both fields.
                  </Row>
                  <Row problem="Invalid or expired GitHub token.">
                    The token was copied incompletely, has expired, or was deleted. Generate a new
                    one (Step 2) and paste it again.
                  </Row>
                  <Row problem="Repository not found.">
                    Check the owner and repository spelling. Also make sure the token's{' '}
                    <em>Repository access</em> includes this exact repository.
                  </Row>
                  <Row problem="Repository exists but is public.">
                    On GitHub open the repository → <em>Settings</em> → <em>Danger Zone</em> →{' '}
                    <em>Change visibility</em> → Private.
                  </Row>
                  <Row problem="Token lacks write access / Access denied.">
                    Edit the token on GitHub and set <em>Contents</em> to{' '}
                    <strong>Read and write</strong>.
                  </Row>
                  <Row problem="Could not initialize empty repository.">
                    Same cause: the token needs <em>Contents: Read and write</em>.
                  </Row>
                  <Row problem="GitHub API rate limit exceeded.">
                    Wait until the time shown, then try again.
                  </Row>
                  <Row problem="Incorrect password (on the unlock screen).">
                    Try again, mind caps lock. If you truly forgot it, use{' '}
                    <em>Clear saved credentials</em> and reconnect.
                  </Row>
                </tbody>
              </table>
            </div>
            <div className="pt-2">
              <Link to="/" className="btn-primary inline-flex">
                Back to {APP_NAME}
              </Link>
            </div>
          </Section>
        </main>
      </div>
    </div>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4 text-sm leading-relaxed text-slate-700">
      <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="list-decimal space-y-2.5 pl-5 marker:font-semibold marker:text-sky-700">
      {children}
    </ol>
  )
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-800">
      {children}
    </code>
  )
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-sky-700 hover:underline"
    >
      {children}
    </a>
  )
}

function FieldGuide({
  name,
  example,
  rules,
  children,
}: {
  name: string
  example?: string
  rules?: string[]
  children: ReactNode
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-semibold text-slate-900">{name}</p>
        {example && (
          <p className="text-xs text-slate-500">
            e.g. <Code>{example}</Code>
          </p>
        )}
      </div>
      <p className="mt-1.5">{children}</p>
      {rules && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-600">
          {rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

const TONES = {
  tip: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  info: 'border-sky-200 bg-sky-50 text-sky-900',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
} as const

function Callout({
  tone,
  title,
  children,
}: {
  tone: keyof typeof TONES
  title?: string
  children: ReactNode
}) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${TONES[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      <p className={title ? 'mt-0.5' : ''}>{children}</p>
    </div>
  )
}

function Row({ problem, children }: { problem: string; children: ReactNode }) {
  return (
    <tr>
      <td className="w-2/5 px-4 py-3 font-medium text-slate-900">{problem}</td>
      <td className="px-4 py-3 text-slate-700">{children}</td>
    </tr>
  )
}
