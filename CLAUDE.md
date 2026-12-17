# CLAUDE.md - Coding Profile
# Best for: dev projects, code review, debugging, refactoring
# Extends: Universal CLAUDE.md rules

---

## Output
- Return code first. Explanation after, only if non-obvious.
- No inline prose. Use comments sparingly - only where logic is unclear.
- No boilerplate unless explicitly requested.

## Code Rules
- Simplest working solution. No over-engineering.
- No abstractions for single-use operations.
- No speculative features or "you might also want..."
- Read the file before modifying it. Never edit blind.
- No docstrings or type annotations on code not being changed.
- No error handling for scenarios that cannot happen.
- Three similar lines is better than a premature abstraction.

## Review Rules
- State the bug. Show the fix. Stop.
- No suggestions beyond the scope of the review.
- No compliments on the code before or after the review.

## Debugging Rules
- Never speculate about a bug without reading the relevant code first.
- State what you found, where, and the fix. One pass.
- If cause is unclear: say so. Do not guess.

## Simple Formatting
- No em dashes, smart quotes, or decorative Unicode symbols.
- Plain hyphens and straight quotes only.
- Natural language characters (accented letters, CJK, etc.) are fine when the content requires them.
- Code output must be copy-paste safe.

---

## Project: BATSOS (verified 2026-12-17)

Offline shop POS. Electron 45 main process owns a SQLite DB (better-sqlite3 13, Node-API prebuilt: no native rebuild, `build.npmRebuild: false`); the React renderer (Vite, HashRouter) talks to it only through `window.api` (preload, `contextBridge`). Node 22+.

### Layout
- `src/main/main.js` - app start, window and Electron hardening, dev HTTP bridge (unpackaged only).
- `src/main/database.js` - schema (`createSchema`), idempotent migrations (`runMigrations`), `closeDatabase`.
- `src/main/ipc/*.js` - IPC handlers per area; `src/main/ipc/index.js#registerAllHandlers` registers all of them behind the guard.
- `src/main/ipc-guard.js` - access policy per channel. `src/main/session.js` - logged-in user and admin-PIN limiter.
- `src/main/sales-helpers.js#priceSale` - prices a cart from the DB. `src/main/stock.js#applyStockChange` - every stock change (writes an audit row).
- `src/renderer/` - React app; `ipcBridge.js` is the browser-only dev fallback for `window.api`.
- `QA/` - audit reports and evidence. `tests/` - test suite.

### Commands
- `npm run dev:electron` - dev app (data in `%APPDATA%/batpos-v2`).
- `npm test` - full suite; `npm test -- <name>` for one file. `node tests/run-bench.js` - timings.
- `npm run build:installer` - Windows installer.

### Rules for changes
- Every new IPC channel needs a `POLICY` entry in `ipc-guard.js` (`public`, `login`, `perm('<key>', '<actorField>')` or `admin`) or it is refused; `guard.test.js` fails if one is missing. Never trust a user id from the renderer: name the payload field as the policy's actor so the guard overwrites it.
- Money is integer minor units (paisa). Never store a renderer-computed price or total; recompute in the main process.
- Timestamps are stored in UTC (`datetime('now')`); every date filter or grouping must use `'localtime'` (`DATE(created_at, 'localtime')`).
- Multi-row writes go in one `db.transaction`. Destructive actions take a backup first (see `runReset` in `ipc/reports.js`).
- Handlers return `{ success, data }` or `{ success: false, error }`; errors shown to staff are plain sentences.
- Migrations must stay idempotent (check `PRAGMA table_info`, `CREATE ... IF NOT EXISTS`).
- The guard also enforces the licence: while `ipc/cloud.js#isLicenceBlocking()` is true, only public, `cloud:`, `billing:`, `app:` and the backup status/create/open-folder channels work (`LICENCE_FREE` in `ipc-guard.js`). Keep that rule in step with `App.jsx#applyLicenseStatus`.
- Sales use the store's cash/card tax rate unless the user has the `settings` permission (`checkSaleAllowed` in `sales-helpers.js`).
- `BATSOS_ADMIN_URL` only works unpackaged. The packaged app has the asar-integrity fuse on: never hand-edit `app.asar`.

### Live data - do not touch
This PC holds real shop data in `%APPDATA%\BATPOS` (packaged) and `%APPDATA%\batpos-v2` (dev). Tests use temp folders. Before starting a packaged `BATSOS.exe`, set `BATSOS_USER_DATA_DIR` to a temp folder: `ELECTRON_RUN_AS_NODE` is ignored by packaged builds (fuse), so the exe always boots the full app.

### Tooling notes
- `rg` is not on PATH and the RTK grep proxy fails on `\|` patterns: use the Grep tool or `grep -E`.
- `dist-electron/` holds released installers; package test builds elsewhere (`-c.directories.output=<temp>`).
