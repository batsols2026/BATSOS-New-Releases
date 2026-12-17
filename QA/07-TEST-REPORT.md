# 07 - Test Report

Date: 2026-12-17. Sections 1-6 describe the first pass (Electron 29). Section 7 describes the second pass the same day (Electron 45 upgrade, main-process licence check, tax-rate lock, restore tests); where they differ, section 7 is the current state. All results below were produced on the development PC (Windows 10 Pro x64, local time zone UTC+5) and copied from real command output. Nothing was run against live shop data on purpose; see section 5 for one accidental launch.

## 1. Automated test suite

Command: `npm test` (runs `tests/run.js`, which starts each `tests/*.test.js` file in its own Electron-as-Node process with a new temporary data folder).

What the harness does (`tests/helpers/harness.js`): replaces the `electron` module with a stub (temp `userData` folder, in-memory IPC registry), opens a fresh SQLite database through the real `database.js`, registers every real IPC handler through the real access guard (`registerAllHandlers`), and calls handlers with a trusted `file://` sender, exactly as the preload would. The auto-updater is not loaded.

Final run (after all fixes, react-router update and renderer rebuild):

| File | Tests | Pass | Fail | Covers |
|---|---|---|---|---|
| `auth.test.js` | 9 | 9 | 0 | Setup validation and one-time setup, unknown user, lockout + expiry + reset, logout, session end on failed login, user management |
| `dates.test.js` | 4 | 4 | 0 | A 00:30 local-time sale is reported on the local day (offset in this run: +300 minutes) |
| `guard.test.js` | 11 | 11 | 0 | Every channel has a policy; preload channels all registered; removed channels gone; logged-out and cashier refusals; actor override; deactivation; untrusted pages; packaged trust rules; unknown channels |
| `ledger.test.js` | 9 | 9 | 0 | Bulk purchase total and validation, partial upfront payment, supplier payment validation and notes, expenses, ledger overview, payables, khata payment limit |
| `returns-shifts.test.js` | 8 | 8 | 0 | Require-shift, shift ownership, shift attribution, refund permission, return amount and stock, over-return, void after return, return after void, shift close and variance |
| `sales.test.js` | 15 | 15 | 0 | DB pricing, tampered price/total, discount/tax bounds, decimal quantities, bad lines, cash short, credit customer, split validation and recording, deleted product, discount permission, void |
| `settings.test.js` | 7 | 7 | 0 | Partial save, logo set/clear, invalid values, ignored columns, permission sanitising, reset with backup, PIN limiter across prompts |
| **Total** | **63** | **63** | **0** | |

Test changes during the work (no check was weakened): while writing the new tests, a few of their assertions were corrected to match the app's real behaviour: `auth:get-users` returns `users`; report handlers return plain objects; the updater registers channels through `registerHandler`; the sales fixture needed credit sales switched on, which default to off. No application test existed before this QA.

Limits: the tests call handlers directly, so they do not exercise React components. The packaged checks in section 3 cover the preload and UI for the main paths. The tests were not run against the pre-fix code, so they are not proof that each test would have failed before; the matching defects were confirmed by reading the old code (see 02 and 03).

## 2. Build checks

| Check | Result |
|---|---|
| `node --check` on every main-process file | Pass |
| `vite build` | Pass. One bundle 835.7 KB (233.9 KB gzip); Vite warns about chunk size >500 KB (not an error; acceptable for a desktop app loading from disk) |
| Production CSP in `dist/index.html` | `script-src 'self'` (no `unsafe-inline` / `unsafe-eval`); bundle contains no `eval(` / `new Function(` |
| `electron-builder --win --dir` (output to a scratch folder so the existing `dist-electron` installers were not touched) | Pass; fuses applied |
| `npx @electron/fuses read` on the packaged exe | RunAsNode Disabled; EnableCookieEncryption Enabled; EnableNodeOptionsEnvironmentVariable Disabled; EnableNodeCliInspectArguments Disabled; OnlyLoadAppFromAsar Enabled |
| `npm audit --omit=dev` after the react-router update | 2 moderate (`semver` inside `electron-updater`; accepted, see 02 SEC-22) |
| Full NSIS installer build | **Not run** in this QA (the unpacked build uses the same files; the installer step itself was not re-tested) |

## 3. Packaged-app checks (final build)

The packaged `BATSOS.exe` was started with `BATSOS_USER_DATA_DIR` pointing at a new empty scratch folder and `--remote-debugging-port`, then driven over the Chrome DevTools Protocol. Raw results: `QA/evidence/smoke-report.json`, `QA/evidence/smoke2-report.json`; screenshots in `QA/evidence/`.

| Check | Result |
|---|---|
| Page loaded from `file://.../app.asar/dist/index.html` with the strict CSP | Pass |
| `window.api` present; `require` / `process` not visible to the page | Pass |
| `eval` blocked by CSP (with the DevTools bypass turned off) | Pass: "Refused to evaluate a string as JavaScript..." |
| Protected call before login | Refused: "Please log in again." |
| Setup through the preload, then a second setup | First succeeds; second refused "Setup has already been completed." |
| Login through the PIN pad UI (clicks) | Pass; PIN hash not in the response |
| Add product, cash sale (2 x Rs 120, tendered Rs 300) | Pass; INV-000001 |
| Same sale with an altered price | Refused: "The price of Smoke Soap has changed..." |
| Daily summary for today | 1 sale, Rs 240 |
| Manual backup | Pass |
| Every main screen after login (Register, Inventory, Reports, Ledger dashboard, Ledger expenses, Staff, Settings) | All render with figures matching the test data. The licence screen was bypassed for this check by changing React state on the test copy (no licence was available; see 02 SEC-15) |
| Console errors / warnings / uncaught exceptions during all runs | None |
| Ctrl+Shift+I, F12, Ctrl+Shift+J | No DevTools window |
| Same with `NODE_ENV=development` set | Still loads `file://`; no DevTools window |

## 4. Performance

See `05-PERFORMANCE-RELIABILITY.md` (`node tests/run-bench.js`).

## 5. Incident during testing (live data)

While checking the RunAsNode fuse, the packaged `BATSOS.exe` was started with `ELECTRON_RUN_AS_NODE=1` and no `BATSOS_USER_DATA_DIR`. With the fuse working as intended, the variable was ignored and the full app started, using the real shop folder `%APPDATA%\BATPOS`. It was stopped about 3 seconds later. What changed there: `batpos.db-wal` and `batpos.db-shm` were written at 04:54:31. No backup file, `license.json` or `backup-state.json` changed, and nobody logged in. In those seconds the app can only have run its startup steps: the idempotent schema migrations and the new `CREATE INDEX IF NOT EXISTS` indexes, which the updated app would also apply on its next normal start. The live database was not opened again afterwards to inspect it, as the instructions were not to touch it. Every later packaged run used `BATSOS_USER_DATA_DIR`, and the live WAL timestamp stayed at 04:54:31 throughout (checked after each run).

## 6. Not tested

Printing (no printer), barcode scanner hardware, PDF/CSV export (save dialogs), cloud backup, licence activation and heartbeat against the live admin panel, auto-update, the setup wizard UI steps, modals (void, return, shift, product edit), the light theme, the macOS build, and the full NSIS installer. Backup restore is now covered by automated tests (section 7), but not through the Settings screen of the packaged app.

## 7. Second pass: Electron 45 and remaining open items

### 7.1 Changes tested

| Change | Files |
|---|---|
| Electron 29.4.6 -> 45.8.1 (Chromium 156, Node 24.24) | `package.json` |
| `better-sqlite3` 12.11.1 -> 13.2.0. Version 13 uses Node-API and ships prebuilt binaries for every Electron version, so no compiler or native rebuild is needed; `build.npmRebuild` set to `false`; unused Linux binaries and sources left out of the package | `package.json` |
| Removed the unused, deprecated `electron-rebuild` dev dependency; `npm audit fix` (no major bumps; `electron-builder` 26.15.3 -> 26.18.1) | `package.json`, `package-lock.json` |
| CI builds with Node 22 (required by `better-sqlite3` 13) | `.github/workflows/release.yml` |
| Licence enforced in the main process: the guard refuses business channels while the last licence answer is suspended / revoked / expired / missing. Licence, billing, update, login and backup channels stay open. Same rule as the screen (`App.jsx#applyLicenseStatus`). The main process also checks the licence at startup | `ipc-guard.js`, `ipc/cloud.js`, `main.js` |
| `BATSOS_ADMIN_URL` override ignored in the installed app (it let anyone point licence checks at a fake server) | `config-loader.js` |
| Tax rate: the server uses the store's cash/card rate unless the user has the Settings permission; the till field is read-only without it | `sales-helpers.js`, `ipc/pos.js`, `CartSidebar.jsx` |
| Plan & Billing no longer crashes the whole Settings page on an incomplete server reply (found in this pass, see 7.4) | `PlanBilling.jsx` |
| Fuse `EnableEmbeddedAsarIntegrityValidation` on: the app refuses to run if its packaged code was edited | `package.json` |

### 7.2 Automated suite (final run on Electron 45.8.1)

`npm test`: 8 files, 69 tests, 69 pass, 0 fail.

| File | Tests | New in this pass |
|---|---|---|
| `auth.test.js` | 9 | - |
| `backup-restore.test.js` | 4 | New file: backup listed; bad names, damaged and non-SQLite backups refused with nothing staged; restore needs the admin PIN; full restore (stage, restart, swap) brings back the backed-up data and keeps a safety copy containing the pre-restore data |
| `dates.test.js` | 4 | - |
| `guard.test.js` | 12 | Suspended, revoked and missing licence: sale, catalog and settings refused, licence screen and backups still reachable; offline with a valid cached licence allowed |
| `ledger.test.js` | 9 | - |
| `returns-shifts.test.js` | 8 | - |
| `sales.test.js` | 16 | Cashier cannot change the tax rate (cash, card and split sales); correct store rate accepted; admin may override |
| `settings.test.js` | 7 | - |

### 7.3 Build and packaged checks (final build)

| Check | Result |
|---|---|
| `vite build` | Pass; production CSP `script-src 'self'` |
| `electron-builder --win --dir` (scratch output folder) | Pass, Electron 45.8.1, no native rebuild |
| Fuses read on the exe | RunAsNode Disabled; EnableCookieEncryption Enabled; EnableNodeOptionsEnvironmentVariable Disabled; EnableNodeCliInspectArguments Disabled; EnableEmbeddedAsarIntegrityValidation Enabled; OnlyLoadAppFromAsar Enabled |
| Tamper test: one byte of `app.asar` changed on a throwaway copy | App refused to run: "ASAR Integrity Violation: got a hash mismatch", exit code 1, nothing written to its data folder |
| Packaged smoke (fresh data folder, no licence): `QA/evidence/smoke-e45-report.json` | Chrome 156 / Electron 45.8.1; strict CSP; `window.api` present, no `require`/`process`; `eval` blocked; setup once, second setup refused; login; catalog and product save refused with "This shop's licence is not active..."; backup created; screen shows "Activate Your License"; no console errors |
| `npm audit --omit=dev` | 2 moderate (`semver` in `electron-updater`, accepted SEC-22) |
| `npm audit` (all, including build tools) | 27 -> 16 (1 critical `vite` dev server, 1 high `tar` inside `electron-builder`, 14 moderate). None ship to shops; see 09 |
| Live data | `%APPDATA%\BATPOS\batpos.db-wal` still 04:54:31 and `%APPDATA%\batpos-v2\batpos.db` still 2026-11-30 after every run |

### 7.4 Screen walkthrough with a licence (dev build on Electron 45)

The unpackaged app (`electron .` + Vite) was run with `BATSOS_USER_DATA_DIR` set to a scratch folder and `BATSOS_ADMIN_URL` pointing at a stand-in licence/billing server on `127.0.0.1` (nothing was sent to the real admin panel). Raw results: `QA/evidence/walk-e45-report.json`, screenshots `QA/evidence/e45-*.png`.

| Check | Result |
|---|---|
| Setup, licence activation against the stand-in server, product, cashier user | Pass |
| Register, Inventory, Reports, Ledger, Staff render after PIN-pad login | Pass |
| Tax field at the till | Editable for the admin, read-only for the cashier |
| Settings | **Crashed** ("Cannot read properties of undefined (reading 'filter')" in `PlanBilling`) when the billing reply had no invoice lists (`e45-16-settings-crash-before-fix.png`). Fixed; re-checked with an empty reply ("Could not load billing", rest of Settings works, `e45-18`) and with a complete reply (plan, invoice, add-ons and history shown, `e45-19`), no console errors |
| Printer list in Settings | Loaded through `getPrintersAsync` on Electron 45 (no test print sent) |

The installed app now has no way to use the stand-in server, so the licensed walkthrough could only be run on the dev build. It uses the same renderer code and Electron version; the difference is the dev CSP and loading from Vite instead of `app.asar`.

### 7.5 Not run in this pass

Full NSIS installer build; upgrade install over an existing Electron 29 installation (the data folder and schema are unchanged, so it is expected to work, but it was not run); macOS build; a real licence against the live admin panel; printing to a physical printer.
