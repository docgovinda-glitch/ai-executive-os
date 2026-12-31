# AI Executive OS as an iPhone PWA (no computer, no Apple ID, no signing)

The whole assistant also ships as a **web app** (`apps/web`) — the same React
UI and agent engine as desktop, with the Tauri runtime swapped for a browser
adapter. On your iPhone you use it as a **home-screen app** with zero Apple
restrictions: no sideloading, no signing, no 7-day expiry.

## Install on iPhone

1. Once the web app is deployed to GitHub Pages, open its URL in **Safari**.
2. Tap **Share → Add to Home Screen → Add**.
3. Launch it from the icon — it runs fullscreen and works offline
   (service worker caches the app shell; the SQLite engine is WebAssembly).

Everything is stored on-device in Safari storage: conversations (SQLite in
IndexedDB), workspace files (IndexedDB), settings and knowledge base
(localStorage/IndexedDB).

## What is different from desktop

- **Shell, screen capture, computer control, and MCP stdio servers** are
  unavailable and return a clear error (browser sandbox, same as iOS native).
- **API keys are stored in localStorage**, not the OS keychain. Treat your
  browser profile as sensitive.
- **`web_fetch` / `web_search` tools** are subject to browser CORS; some sites
  cannot be fetched.
- **Ollama**: point the base URL at a machine on your Wi-Fi
  (e.g. `http://192.168.1.20:11434/v1`) and start it with
  `OLLAMA_ORIGINS=*` so the browser is allowed to call it.
- Clearing Safari website data for the page deletes app data too.

## Development

```bash
pnpm install
pnpm --filter ai-executive-os-web dev      # local dev server
pnpm --filter ai-executive-os-web build    # production build (apps/web/dist)
```

The web target reuses `apps/desktop/src` (App, components, core engine).
Only `apps/web/src/runtime.ts` is web-specific: it implements the same port
interfaces (`DbPort`, `FsPort`, `HttpPort`, settings) on top of sql.js +
IndexedDB and browser `fetch`. `@core/runtime` resolves to the Tauri adapter
in the desktop app and to the browser adapter in the web app
(see each app's `tsconfig.json` paths / `vite.config.ts` alias).

## Deployment

`.github/workflows/web.yml` builds and deploys to GitHub Pages on every push
to `main` that touches the web app or shared frontend code. The Pages
source must be set to **GitHub Actions** once (Settings → Pages).
