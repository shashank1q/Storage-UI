import { useId } from 'react'

/** The GitDrive mark: a "G" drawn as a git commit line, with commit nodes. Matches public/favicon.svg. */
export function Logo({ className = 'h-10 w-10' }: { className?: string }) {
  const gradient = `gd-bg-${useId().replace(/:/g, '')}`
  return (
    <svg viewBox="0 0 64 64" fill="none" role="img" aria-label="GitDrive" className={className}>
      <defs>
        <linearGradient id={gradient} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop stopColor="#0ea5e9" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradient})`} />
      <path
        d="M43.3 20.7A16 16 0 1 0 48 32H34"
        stroke="#fff"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="43.3" cy="20.7" r="5" fill={`url(#${gradient})`} stroke="#fff" strokeWidth="3" />
      <circle cx="20.7" cy="43.3" r="5" fill={`url(#${gradient})`} stroke="#fff" strokeWidth="3" />
      <circle cx="34" cy="32" r="5" fill="#fff" />
    </svg>
  )
}
