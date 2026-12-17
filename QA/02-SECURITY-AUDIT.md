# 02 - Security Audit

Scope: BATSOS desktop app 3.0.0 (this repository). Date: 2026-12-17.

Threat model used: a single shop terminal shared by staff with different roles (admin, manager, cashier). The main risks are (1) a lower-privileged staff member raising their own access or altering money records, (2) code running in the renderer (for example injected through data shown on screen) using the IPC API, (3) loss or corruption of the shop database, (4) leaking licence or customer data. A person with full Windows access to the machine can always read or edit the SQLite file directly; that is outside what the app can prevent and is listed as accepted.

Evidence levels used below:
- **Verified (test)**: an automated test in `tests/` exercises it (see `07-TEST-REPORT.md`).
- **Verified (packaged)**: checked on the packaged Windows build with an isolated data folder.
- **Code review**: fixed in code and read back, but not executed.

## Vulnerability register

| ID | Severity | Finding | Status | Evidence |
|---|---|---|---|---|
| SEC-01 | Critical | No authorization in the main process. Any renderer code could call every IPC handler: create or delete admins, change settings and permissions, edit products, record supplier payments, reset data. User ids were taken from the payload. | Fixed | Verified (test): `guard.test.js` 4-8. Verified (packaged): protected call before login returns "Please log in again." |
| SEC-02 | Critical | `setup:complete` could be called again after setup, creating a new admin and deleting all categories. | Fixed | Verified (test): `auth.test.js` 2. Verified (packaged): second call refused. |
| SEC-03 | High | Developer tools reachable in the installed app through the default menu (Ctrl+Shift+I). Combined with SEC-01 this gave any cashier full control. | Fixed | Verified (packaged): Ctrl+Shift+I, F12, Ctrl+Shift+J open nothing. |
| SEC-04 | High | Login lockout never triggered: the check compared an ISO timestamp string with SQLite's `YYYY-MM-DD HH:MM:SS` text, so same-day failures were never counted. 4-digit PINs could be brute forced. | Fixed | Verified (test): `auth.test.js` 4-6 (locks after 5, unlocks after 5 minutes, success resets count). |
| SEC-05 | High | No limit on wrong PINs in the admin/manager PIN prompts (void, backup restore and delete, both resets). | Fixed: shared limiter, 5 wrong PINs per 5 minutes across all prompts | Verified (test): `settings.test.js` 7. |
| SEC-06 | High | Main window ran with `sandbox: false`; no Electron fuses. | Fixed: `sandbox: true`, `webviewTag: false`; fuses RunAsNode off, NODE_OPTIONS off, inspect arguments off, cookie encryption on, load app only from asar | Verified (packaged): `@electron/fuses read` output; `require`/`process` not visible in the page. |
| SEC-07 | Medium | IPC accepted calls from any frame or URL. | Fixed: guard only trusts `file://` pages (and the Vite dev origin when unpackaged) | Verified (test): `guard.test.js` 9-10. |
| SEC-08 | Medium | Dev HTTP bridge (127.0.0.1:9173) accepted "simple" cross-site POSTs, so a website open in the developer's browser could drive handlers. Never started in the installed app. | Fixed: needs JSON content type, `/api/ipc`, and the dev origin | Code review. |
| SEC-09 | Medium | Licence code printed licence-cache contents, response headers and full admin-panel responses to the console. | Fixed: those log lines removed | Code review. |
| SEC-10 | Medium | Production CSP allowed `unsafe-inline` and `unsafe-eval` scripts. | Fixed: production build gets `script-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`, `frame-src 'none'`, `connect-src 'self'` (dev keeps the relaxed policy Vite needs) | Verified (packaged): `eval` refused by CSP; built `index.html` inspected. |
| SEC-11 | Medium | Hidden print and PDF windows ran JavaScript from generated HTML. | Fixed: `javascript: false`, `sandbox: true` | Code review (no printer available; PDF export not exercised). |
| SEC-12 | Medium | Setting `NODE_ENV=development` before starting an installed copy re-enabled DevTools and the default menu and loaded `http://localhost:5173` into the app window. | Fixed: dev mode now means "not packaged" only | Verified (packaged), see 07. |
| SEC-13 | Medium | Unused channel `pos:createLedgerTransaction` let any caller change any customer or supplier balance. Debug channel `auth:check-db` exposed DB details. | Fixed: both removed | Verified (test): `guard.test.js` 3. |
| SEC-14 | Medium | Sale and split-sale handlers stored prices, discount, tax and totals exactly as sent by the renderer. | Fixed: server prices the cart from the database and refuses stale or altered carts | Verified (test): `sales.test.js` 2-7; Verified (packaged): altered price refused. |
| SEC-15 | Medium | Licence is enforced only in the renderer. Anyone able to attach a debugger (for example by starting `BATSOS.exe --remote-debugging-port=...`) can skip the licence screen. IPC authorization still applies, so this does not give extra staff permissions. | Fixed (verified), second pass: the IPC guard refuses business channels while the licence is not active | `guard.test.js` 11; packaged smoke (07 section 7). Remaining gaps in 09 item 2. |
| SEC-16 | High | Electron 29.4.6 is end of life and no longer receives Chromium security fixes (npm audit: high). Exposure is reduced because the window only loads the app's own files under a strict CSP, but it remains the largest residual risk. | Fixed (verified), second pass: Electron 45.8.1 | 07 section 7. |
| SEC-17 | High (npm) / Low (here) | `react-router` 7.x advisories (SSR route-manifest DoS, turbo-stream prototype pollution). The app uses client-side `HashRouter` only, so neither path is reachable. | Fixed: patched minor release installed | `npm audit --omit=dev` after update, see 07. |
| SEC-18 | Low | `license.json` cache is plain JSON; editing it can extend offline use until the next online check. | Open | Code review. See 09. |
| SEC-19 | Low | Installers are not code-signed (SmartScreen / Gatekeeper warnings; macOS cannot auto-update). | Open | Build config. |
| SEC-20 | Low | Catalog sends `cost_price` to every role; the UI hides it from cashiers. | Open | Code review. |
| SEC-21 | Low | Google Fonts are loaded from the internet (offline shops fall back to system fonts; font requests reveal the shop's IP to Google). | Open | `index.html`. |
| SEC-22 | Low | `semver` ReDoS advisory inside `electron-updater`. Versions parsed come from the vendor's own update feed. | Accepted | `npm audit`. |
| SEC-23 | Info | The SQLite database is not encrypted at rest; a Windows user with file access can read or edit it. | Accepted (inherent to an offline single-file POS) | - |
| SEC-24 | Medium | Found in the second pass: the `BATSOS_ADMIN_URL` environment variable redirected licence checks in the installed app too, so a fake local server could report any licence as active. | Fixed (code review): only honoured in unpackaged runs | `config-loader.js` |
| SEC-25 | Medium | Found in the second pass: the packaged JavaScript in `app.asar` could be edited to remove checks (for example the licence check). | Fixed (verified): fuse `EnableEmbeddedAsarIntegrityValidation` on | Tamper test, 07 section 7.3 |

Build-time and dev-only advisories: after the second pass (`npm audit fix`, `electron-rebuild` removed) 16 remain, led by the Vite 5 dev server; see 09 item 13. They are not shipped in the installer and do not affect shops.

## How the new access control works

- `src/main/session.js` holds the logged-in user id. Only `auth:login` sets it; `auth:logout`, a failed login, a deactivated account and a factory reset clear it.
- `src/main/ipc-guard.js` has one `POLICY` entry per IPC channel: `public`, `login`, `perm(<permission>)` or `admin`. A channel without an entry is refused, and a test fails if a registered channel has no policy.
- The guard reads the user's role from the database on every call, so permission changes and deactivation apply at once.
- Where a payload names the acting user (`cashierId`, `userId`, `actorId`), the guard overwrites it with the session user. The renderer can no longer act as someone else.
- Denied calls return `{ success: false, error, denied: true }` and are not run.

## Checks with no finding

- SQL injection: every query uses bound parameters. The only interpolated SQL is fixed column lists, whitelisted `ORDER BY` columns, and the settings column list built from a fixed whitelist.
- XSS: React escapes rendered text; the printed receipt HTML escapes store and item text.
- Secrets in the repository or bundle: none found (`src/`, `index.html`, `package.json`, built `dist/`).
- PIN storage: bcrypt (cost 10); the hash is never returned to the renderer (verified in tests and on the packaged build).
- Backups: verified before restore; cloud copies AES-256-GCM encrypted client-side.
