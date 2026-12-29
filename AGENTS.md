# Working on ForeverStream

- Before any UI work, read `taste/foreverstream/index.html` (tokens in `:root`, rules in the header comment) and build in that visual language.
- Website: `apps/web` (Next.js App Router). Tokens live in `apps/web/app/globals.css`.
- Server: `apps/server` (Node + ffmpeg, no framework). Dashboard is plain HTML/JS in `apps/server/public`.
- Extension: `apps/extension` (Chrome MV3, plain JS). `npm run build -w @foreverstream/extension` writes `dist/`.
- Desktop app: `apps/desktop` (Electron, plain JS) runs `apps/server` unchanged with `FOREVERSTREAM_DESKTOP=1`. It has its own lockfile and is not an npm workspace, so website and Docker installs skip Electron.
- Never commit `.env`, `data/` or `media/`.
