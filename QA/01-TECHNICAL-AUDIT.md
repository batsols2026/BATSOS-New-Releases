# 01 - Technical Audit

Scope: the BATSOS desktop application in this repository (version 3.0.0). The admin panel (`BATPOS Admin Panel/`) is a separate, git-ignored repository and is out of scope except where the desktop app calls its HTTP API.

Audit date: 2026-12-17. Method: full read of every main-process module, the preload, the IPC bridge, and the renderer screens on the money/data paths; executable checks against a scratch database (see `07-TEST-REPORT.md`).

## 1. Technology stack (verified)

| Layer | Technology | Version (installed) |
|---|---|---|
| Desktop runtime | Electron | 29.4.6 (Chromium 122, Node 20.9.0) at audit time; upgraded to 45.8.1 (Chromium 156, Node 24.24) in the second pass |
| UI | React 18, react-router-dom 7 (HashRouter), Tailwind CSS 3, lucide-react, chart.js 4 | see package-lock |
| Build (renderer) | Vite 5 + @vitejs/plugin-react | 5.4 |
| Database | SQLite via better-sqlite3 12 (native module, rebuilt for Electron); now 13.2.0 (Node-API, prebuilt, no rebuild) | SQLite 3.53.2; now 3.54.1 |
| Auth hashing | bcryptjs (cost 10) | 2.4.3 |
| Packaging | electron-builder (NSIS on Windows, DMG on macOS) | 26.15.3; now 26.18.1 |
| Updates | electron-updater, generic feed served by the admin panel | 6.8 |
| CI | GitHub Actions `release.yml` (manual dispatch, builds Win + Mac) | - |

`prisma/schema.prisma` exists but Prisma is not a dependency and is not used at runtime. The real schema lives in `src/main/database.js`.

## 2. Entry points and process model

- `src/main/main.js` - main process. Requires `electron-patch.js` first, pins `userData` to `%APPDATA%/BATPOS` (packaged) so pre-rename installs keep their data, takes the single-instance lock, opens the DB, registers IPC handlers, starts backup and heartbeat timers, creates one `BrowserWindow`.
- `src/main/preload.js` - exposes `window.api` (about 120 methods) through `contextBridge`. Each method is a thin `ipcRenderer.invoke` wrapper.
- `src/renderer/main.jsx` -> `App.jsx` - React app. Gates: setup wizard -> (tutorial) -> login -> licence check -> routed pages (Register, Reports, Inventory, Ledger, Staff, Settings).
- `src/renderer/ipcBridge.js` - fallback `window.api` that POSTs to a localhost HTTP bridge. Only used when the renderer runs in a normal browser during development.
- `src/main/electron-patch.js` - patches `Module.prototype.require` so that when Electron runs as plain Node (e.g. `ELECTRON_RUN_AS_NODE=1`, which some editor terminals set) the app falls back to stub APIs plus the HTTP bridge. In a normal Electron launch it falls through to the real `electron` module.

## 3. Architecture assessment

The architecture (Electron main process owns SQLite; renderer talks only through IPC) is appropriate for a single-terminal shop POS. No rewrite is warranted. The problems are at the boundaries, not in the overall shape.

### Strengths
- Context isolation on, Node integration off, preload exposes a fixed method list (no generic `invoke`).
- All SQL uses prepared statements with bound parameters. The only string-built SQL fragments are fixed column lists and `ORDER BY` columns chosen from a whitelist.
- Money stored as integer minor units everywhere.
- Stock changes funnel through one helper (`stock.js#applyStockChange`) that writes an audit row per change, inside the caller's transaction.
- Backups use the SQLite online backup API, are gzip-compressed, verified (`quick_check` + schema check) before restore, and restore is staged and applied before the DB opens, with a safety copy of the current DB.
- Cloud backups are AES-256-GCM encrypted client-side with a key derived from the licence key.

### Weaknesses (detail and severity in 02/06)
1. **No authority in the main process.** The main process has no notion of who is logged in. Most handlers trust a user id sent by the renderer (`cashierId`, `actorId`, `userId`), and many privileged handlers check nothing at all (user creation, settings, product edits, supplier payments, setup re-run). Authorization exists only as hidden UI.
2. **Duplicated handler plumbing.** Each IPC module has its own `handle`/`registerHandler`/`wrap` helper with slightly different success/error envelopes (`{success,data}`, raw values, thrown errors). Some handlers return raw values and throw on error; most return `{success:false,error}`.
3. **Renderer-computed money.** Sale totals, tax, and line prices are computed in the renderer and stored as sent.
4. **Time zone.** Timestamps are stored as UTC (`datetime('now')`) but every report filters with `DATE(created_at)` (UTC date) against local dates from the renderer.
5. **Dead code.** `src/main/electron-api.js` and `src/main/ledger/engine.js` are never required. Several IPC handlers are exposed but no screen calls them (`pos:createLedgerTransaction`, credit limits, installments, statements, receivables/payables detail, `auth:create/update/delete-user`, `auth:check-db`).
6. **Non-partial settings update.** `settings:save-store` rewrites every column, so a caller that sends a subset blanks the rest.
7. **Verbose console logging** in licensing code prints licence keys and full server responses.

### Database
- 30 tables created idempotently in `createSchema()`; columns added by `runMigrations()` using `PRAGMA table_info` checks. There is no schema version number; migrations are detect-and-apply and safe to rerun. This is acceptable for the current size.
- WAL journal mode and `foreign_keys = ON`.
- Indexes exist for the main sales/ledger lookups. Missing: `variants(product_id)` (catalog join), `cash_flow_entries(notes)` and `(created_at)` (void/shift lookups and date filters), `shifts(user_id, status)`, `sales(shift_id)`, `login_attempts(user_id, attempted_at)`.
- The database is never explicitly closed on quit (WAL recovery covers this, but a clean checkpoint on exit is better).

### External services
All on the admin panel (`config.json > licensing.adminPanelUrl`, HTTPS):
`/api/licenses/validate`, `/api/stores/heartbeat`, `/api/client/{billing,invoice,payment-proof,backup}`, `/api/updates/{win,mac}` (electron-updater generic feed). Signed upload/download URLs for cloud backups point to the admin panel's object storage.

### Configuration and secrets
- `src/main/config.json` holds non-secret config only (ports, URLs, timeouts). No API keys or tokens are in the repo or the bundle (searched `src/`, `index.html`, `package.json`).
- Per-install secrets: `license.json` (licence key, plain JSON) and `device-id.json` in `userData`.
- Environment overrides: `BATSOS_ADMIN_URL`, `HTTP_BRIDGE_PORT`, `VITE_PORT`.

### Build and release
- `npm run build:installer` -> Vite build then `electron-builder --win nsis`. `release.yml` builds Win + Mac and publishes to `batsols2026/BATSOS-New-Releases`.
- Not code-signed on either platform (Windows SmartScreen warnings; macOS cannot auto-install, which the updater already handles by sending Mac users to a download link).
- No Electron fuses configured.

### Tests and docs
- No automated tests existed before this audit.
- `SETUP.md` covers dev setup and release. `CLAUDE.md` contains only a generic coding profile.

## 4. Audit plan that was followed

1. Security boundary first (IPC authorization, Electron hardening) because every other control depends on it.
2. Data-integrity paths: sale, split sale, void, return, khata payment, supplier payment, bulk purchase, expenses, resets, backups.
3. Reports correctness (dates, totals).
4. Renderer flows that feed those handlers (checkout, ledger, settings, onboarding).
5. Build, package, launch the packaged app on an isolated data folder.
