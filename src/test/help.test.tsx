import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { Logo } from '../components/common/Logo'
import { HelpPage } from '../components/help/HelpPage'
import { APP_NAME } from '../lib/constants'

function renderHelp() {
  return renderToStaticMarkup(
    <StaticRouter location="/help">
      <HelpPage />
    </StaticRouter>,
  )
}

describe('HelpPage', () => {
  const html = renderHelp()

  it('is branded GitDrive', () => {
    expect(APP_NAME).toBe('GitDrive')
    expect(html).toContain('Set up GitDrive')
    expect(html).not.toContain('FileShare')
  })

  it('has every section that the table of contents links to', () => {
    for (const id of [
      'overview',
      'step-1',
      'step-2',
      'step-3',
      'step-4',
      'remember',
      'troubleshooting',
    ]) {
      expect(html).toContain(`id="${id}"`)
      expect(html).toContain(`href="#${id}"`)
    }
  })

  it('explains each field of the connect form', () => {
    for (const field of [
      'Password',
      'Confirm password',
      'Fine-grained PAT',
      'Username or organization',
      'Private repository',
      'Branch',
    ]) {
      expect(html).toContain(field)
    }
  })

  it('never contains a token-looking value', () => {
    expect(html).not.toMatch(/github_pat_[A-Za-z0-9]{10,}/)
    expect(html).not.toMatch(/ghp_[A-Za-z0-9]{10,}/)
  })
})

describe('Logo', () => {
  it('gives each instance its own gradient id', () => {
    const html = renderToStaticMarkup(
      <>
        <Logo />
        <Logo />
      </>,
    )
    const ids = [...html.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1])
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })
})
