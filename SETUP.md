# BATSOS - Developer Setup

BATSOS desktop app: Electron 45 + React (Vite) + SQLite (`better-sqlite3` 13).

Requirements: Node.js 22 or newer (`better-sqlite3` 13 needs it). No C++ compiler or Visual Studio is needed:
`better-sqlite3` 13 ships prebuilt Node-API binaries that work in every Electron version, so there is no native rebuild
(`build.npmRebuild` is `false` in `package.json`).

## Run in development

```bash
npm install
npm run dev:electron
```

Development data lives in `%APPDATA%/batpos-v2`. Installed apps use `%APPDATA%/BATPOS`.
Both folder names are kept on purpose so existing shops keep their data after the BATPOS -> BATSOS rename.

To run against a separate data folder (QA, support, testing a packaged build), set `BATSOS_USER_DATA_DIR` first.
Always do this before starting a packaged `BATSOS.exe` on a machine that also holds real shop data:

```powershell
$env:BATSOS_USER_DATA_DIR = "$env:TEMP\batsos-test"; .\BATSOS.exe
```

Note: `ELECTRON_RUN_AS_NODE` is ignored by packaged builds (the RunAsNode fuse is off), so the packaged exe always starts the full app.

## Tests

```bash
npm test                 # all tests (each file in its own Electron-as-Node process, throwaway database)
npm test -- sales        # only test files whose name contains "sales"
node tests/run-bench.js  # timing check with 3,000 products and 20,000 sales
```

Tests live in `tests/`. `tests/helpers/harness.js` stubs the `electron` module, opens a fresh database in a temp folder and
registers every real IPC handler behind the real access guard. Call handlers with `h.invoke(channel, payload)`.
They run under the Electron binary from `node_modules` (the same runtime as the app), so run them through `npm test`, not plain `node --test`.
The licence check is off in tests until a test sets it: use `h.req('src/main/ipc/cloud').recordVerdict(...)` and reset it to `null` afterwards (see `guard.test.js`).

## Build

```bash
npm run build:installer      # Windows -> dist-electron/BATSOS-Setup-<version>.exe
npm run build:mac            # macOS dmg (on a Mac)
```

The production build gets a strict Content-Security-Policy (set by the `strict-csp-in-build` plugin in `vite.config.js`)
and Electron fuses (`package.json` > `build.electronFuses`). Check them with `npx @electron/fuses read --app <path-to-BATSOS.exe>`.
The `EnableEmbeddedAsarIntegrityValidation` fuse makes the installed app refuse to start if `resources/app.asar` was changed
after the build, so never patch a built app by hand: rebuild it.

## Release an update

Bump `version` in `package.json`, push, then GitHub > Actions > **Release installers** > Run workflow.
It builds the Windows and macOS installers and uploads them to the public release repo.
Then open the admin panel > App Updates and press **Make live** for each platform.
Full steps: `BATPOS Admin Panel/DEPLOYMENT.md`.

## Configuration

`src/main/config.json` > `licensing.adminPanelUrl` is the admin panel address built into every install.
For testing against a local admin panel set `BATSOS_ADMIN_URL=http://localhost:3000` before starting the app. This works in the dev app only; the installed app ignores it.

## First use in a shop

1. Install and open BATSOS; the setup wizard creates the store and the owner login.
2. Settings > Licence: paste the key from the admin panel. The key binds to that computer.
3. If the licence has an unpaid invoice: Settings > Plan & Billing > pay and upload the payment screenshot.
