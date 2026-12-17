# 06 - Remediation Plan and Status

Status values: **Fixed (verified)** = an automated test or a recorded packaged-build check exercised the fix (see `07-TEST-REPORT.md`). **Fixed (code review)** = changed and read back, not executed. **Open** = not done; reason and owner decision in `09-KNOWN-LIMITATIONS.md`.

## P0 - Critical

| ID | Issue | Fix | Status | Evidence |
|---|---|---|---|---|
| P0-1 | Any renderer code could create/modify admins, change settings, edit products, pay suppliers, reset data (SEC-01) | Main-process session (`session.js`) + one access policy per IPC channel (`ipc-guard.js`); acting-user ids taken from the session | Fixed (verified) | `guard.test.js`; packaged: protected call refused before login |
| P0-2 | `setup:complete` could be re-run to create an admin and wipe categories (SEC-02) | Refused once setup is done or any user exists | Fixed (verified) | `auth.test.js` 2; packaged |
| P0-3 | Finishing the tutorial erased store details (DATA-01) | Whitelisted partial settings save | Fixed (verified) | `settings.test.js` 1-4 |
| P0-4 | DevTools reachable in the installed app (SEC-03), also via `NODE_ENV=development` (SEC-12) | Menu removed and DevTools off in packaged builds; dev mode = unpackaged only | Fixed (verified) | Packaged: shortcuts open nothing, with and without `NODE_ENV=development` |

## P1 - High

| ID | Issue | Fix | Status | Evidence |
|---|---|---|---|---|
| P1-1 | Login lockout never triggered (SEC-04) | SQLite-side time comparison; count failures since last success | Fixed (verified) | `auth.test.js` 4-6 |
| P1-2 | No limit on wrong admin/manager PINs (SEC-05) | Shared limiter, 5 per 5 minutes | Fixed (verified) | `settings.test.js` 7 |
| P1-3 | Sales stored renderer prices and totals (DATA-02) | Server-side pricing (`sales-helpers.js#priceSale`) | Fixed (verified) | `sales.test.js` 1-8; packaged |
| P1-4 | Split payment not checked (DATA-03) | Parts must sum to the total | Fixed (verified) | `sales.test.js` 10-12 |
| P1-5 | Ledger money handlers accepted bad amounts (DATA-04) | Validation; bulk total recomputed | Fixed (verified) | `ledger.test.js` 1-6 |
| P1-6 | Reports used UTC dates (DATA-05) | `'localtime'` in every date filter | Fixed (verified) | `dates.test.js` at UTC+5 |
| P1-7 | Resets not atomic, no backup (DATA-06) | Backup first, one transaction | Fixed (verified) | `settings.test.js` 6 |
| P1-8 | `sandbox: false`, no fuses (SEC-06) | Sandbox on; fuses set in `package.json > build.electronFuses` | Fixed (verified) | Fuse read-out; packaged page has no `require`/`process` |
| P1-9 | IPC accepted any frame (SEC-07) | Sender URL check | Fixed (verified) | `guard.test.js` 9-10 |
| P1-10 | Electron 29 is end of life (SEC-16) | Electron 45.8.1; `better-sqlite3` 13.2.0 (Node-API, prebuilt, no rebuild); CI on Node 22 | Fixed (verified) | 07 section 7: 69/69 tests on Electron 45, packaged smoke, dev walkthrough. Upgrade over an existing install not run |

## P2 - Medium

| ID | Issue | Status | Evidence |
|---|---|---|---|
| P2-1 | Logo could not be removed | Fixed (verified) | `settings.test.js` 2 |
| P2-2 | Payables report queried a missing column | Fixed (verified) | `ledger.test.js` 8 |
| P2-3 | Heartbeat read a missing column; UTC month start | Fixed (code review) | - |
| P2-4 | Unknown user login hit a foreign key error | Fixed (verified) | `auth.test.js` 3 |
| P2-5 | Supplier payment notes dropped | Fixed (verified) | `ledger.test.js` 5 |
| P2-6 | Missing indexes | Fixed (code review; created idempotently at startup) | Benchmark in 05 |
| P2-7 | Dev HTTP bridge accepted cross-site posts | Fixed (code review) | - |
| P2-8 | Licence data logged to console | Fixed (code review) | - |
| P2-9 | Raw ledger write channel and debug channel exposed | Fixed (verified) | `guard.test.js` 3 |
| P2-10 | DB not closed on quit | Fixed (code review) | - |
| P2-11 | Bulk Buy `parseInt`, stuck Save button | Fixed (code review) | - |
| P2-12 | Loose production CSP | Fixed (verified) | Packaged: `eval` refused |
| P2-13 | Print/PDF windows ran JavaScript | Fixed (code review) | No printer available |
| P2-14 | Report date filters cannot use the `created_at` index | **Open** (fine for years of data; see 05) | Benchmark |
| P2-15 | Ledger handlers returned raw values; Expenses treated refusals as success (DATA-07) | Fixed (verified) | `ledger.test.js` 6-7; packaged screens |
| P2-16 | Licence enforced only in the renderer (SEC-15) | Fixed (verified): the IPC guard refuses business channels while the licence is suspended, revoked, expired or missing (same rule as the screen) | `guard.test.js` 11; packaged smoke in 07 section 7 |
| P2-17 | react-router advisories (SEC-17) | Fixed (verified): 7.18.8; `npm audit --omit=dev` shows only the accepted `semver` item | 07 |
| P2-18 | `BATSOS_ADMIN_URL` could point the installed app at a fake licence server (SEC-24) | Fixed (code review): honoured only in unpackaged runs | - |
| P2-19 | An incomplete billing reply crashed the whole Settings page (found in the second pass) | Fixed (verified) | 07 section 7.4 |
| P2-20 | Packaged code could be edited to skip checks (SEC-25) | Fixed (verified): `EnableEmbeddedAsarIntegrityValidation` fuse | Tamper test in 07 section 7.3 |
| P2-21 | Backup restore had no test | Fixed (verified): `backup-restore.test.js` | 07 section 7.2 |

## P3 - Low

| ID | Issue | Status |
|---|---|---|
| P3-1 | Google Fonts loaded from the internet | Open (09) |
| P3-2 | Licence cache editable | Open (09); needs signed responses from the admin panel |
| P3-3 | Installers not code-signed | Open (09) |
| P3-4 | Cost prices sent to every role | Open (09) |
| P3-5 | Split-payment receipt shows "Cash tendered" as cash + card | Open (09) |
| P3-6 | Cashier can change the tax % at the till (UX-02) | Fixed (verified): store rate enforced on the server unless the user has the Settings permission; field read-only otherwise (`sales.test.js` 15, walkthrough in 07 section 7.4) |
| P3-7 | Logo size hint wrong (UX-01) | Fixed |
| P3-8 | Unused modules `src/main/electron-api.js`, `src/main/ledger/engine.js`, `src/renderer/components/ledger/CashFlowTab.jsx` | Open: not loaded by anything; left in place, safe to delete |
