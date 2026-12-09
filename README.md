# GitDrive

Frontend-only file storage and sharing app that uses **your private GitHub repository** as the storage backend. Hosted on GitHub Pages; all processing happens in the browser.

## Features

- Connect your own GitHub account and private storage repository
- Single application password unlocks the UI and decrypts the saved token (AES-256-GCM + PBKDF2)
- Upload any file format; files larger than 16 MB are split into chunks automatically
- Download reconstructs the original file with checksum verification
- Google Drive–inspired folders, breadcrumbs, search, sort, grid/list views
- Lazy loading: only the current folder metadata is fetched
- No backend server

## Quick start

```bash
npm install
npm run dev
```

Open the local URL Vite prints (use the `/gitdrive/` base path, e.g. `http://localhost:5173/gitdrive/`).

```bash
npm test
npm run build
```

## GitHub setup (per user)

1. Create a **private** repository (e.g. `my-drive`).
2. Create a **fine-grained Personal Access Token**:
   - Repository access: only that storage repository
   - Permissions: **Contents** (read/write), **Metadata** (read-only)
3. Open GitDrive, set an application password, and enter token + owner + repo + branch. The in-app guide at `/help` explains every field step by step.

## Security notes

- Tokens are encrypted in IndexedDB; the password is never persisted.
- The client-side password is a convenience gate, not server auth. The private repo + token permissions are the real security boundary.
- Never commit tokens. The public Pages repo must stay credential-free.

## Deploy to GitHub Pages

1. Push this repo to GitHub (public for GitHub Free Pages). Any repo name works: the workflow builds with `BASE_PATH=/<repo-name>`.
2. In repo **Settings → Pages**, set Source to **GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` builds and deploys on push to `main`.
4. App URL: `https://<user>.github.io/<repo-name>/`

## Deploy to Vercel

Import the repo in Vercel. `vercel.json` sets the Vite build, the `dist` output and the SPA rewrite, and the build serves the app from `/` automatically (Vercel sets `VERCEL=1`).

## Repository layout (storage)

The `.fileshare/` folder name is kept from before the project was renamed to GitDrive, so existing drives keep working.

```text
.fileshare/
  root.json
  folders/<id>.json
  files/<id>.json
data/
  <file_id>/chunk_001.part
  <file_id>/thumb.jpg        (images and videos only: ~160 px preview)
```

## Stack

React · Vite · TypeScript · Tailwind CSS · IndexedDB · Web Crypto · GitHub REST / Git Database API
