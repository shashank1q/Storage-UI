import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * GitHub Pages serves a project site at /<repo-name>/; the deploy workflow sets BASE_PATH to match.
 * Vercel serves the site at the domain root and sets VERCEL=1 during its builds.
 */
const BASE = (process.env.BASE_PATH ?? (process.env.VERCEL ? '/' : '/fileshare-ui')).replace(/\/+$/, '')

/** Redirect /<base> → /<base>/ so Vite base path works on refresh. */
function redirectBasePath(): Plugin {
  return {
    name: 'redirect-fileshare-base',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0]
        if (url === BASE) {
          const qs = req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
          res.statusCode = 302
          res.setHeader('Location', `${BASE}/${qs}`)
          res.end()
          return
        }
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0]
        if (url === BASE) {
          const qs = req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
          res.statusCode = 302
          res.setHeader('Location', `${BASE}/${qs}`)
          res.end()
          return
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), redirectBasePath()],
  base: `${BASE}/`,
  build: {
    // The HEIC decoder (heic-to, ~3.2 MB with its WebAssembly inlined) is its own chunk that
    // is downloaded only when a HEIC photo is opened. The app's main bundle is ~370 kB.
    chunkSizeWarningLimit: 3300,
  },
  test: {
    environment: 'node',
  },
})
