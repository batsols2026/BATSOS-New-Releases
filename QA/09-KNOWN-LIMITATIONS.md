# 09 - Known Limitations and Open Items

Everything here was found and deliberately not changed in this QA pass. Each item says why, and what would close it.

## Needs a decision or a larger change

Items closed in the second pass (Electron 45 upgrade, main-process licence check, tax-rate lock, restore tests) are listed in `06` and `07` section 7.

1. **Electron 45 rollout (follow-up to SEC-16).** The upgrade from Electron 29 is done and tested (`07` section 7), but two things were not run: installing the new version over an existing Electron 29 install, and the macOS build. Do both on a test PC before shipping. Electron supports each major for about six months; plan the next upgrade by mid-2027. Because `better-sqlite3` 13 uses Node-API, future upgrades need no native rebuild.

2. **Licence check: remaining gaps (SEC-15, SEC-18).** The main process now refuses business actions when the licence is not active, using the same rule as the screen. Gaps that remain:
   - Until the startup licence check finishes (at most a few seconds), nothing is blocked. This is on purpose, so a slow network never locks out a paying shop.
   - `license.json` is plain JSON. Someone who edits it and goes offline keeps working until the cached expiry date plus 7 days. Closing this needs the admin panel to sign its replies and the app to check the signature.
   - The "offline grace" rule lets a shop with a previously active licence keep working for 7 days after expiry when the server can't be reached. This is a business rule, not a defect.

3. **Tax rate override.** Only users with the Settings permission (admin by default; managers only if you give it to them) can change the tax % at the till. Everyone else gets the store's cash or card rate. Split payments use the cash rate, as the till already did.

4. **Licence server responses are not signed (SEC-18).** See item 2.

5. **Installers are not code-signed (SEC-19).** Windows SmartScreen warns on install; macOS users cannot auto-update (the updater already sends them to a download page). Needs a code-signing certificate (Windows) and an Apple Developer ID.

## Smaller items

6. Google Fonts load from the internet (SEC-21, UX-05). Offline shops get system fonts; Urdu text loses the Nastaliq font. Fix: ship the font files with the app and drop the Google URLs from the CSP.
7. The catalog sends cost prices to every role; the UI hides them from cashiers (SEC-20).
8. Split-payment receipts print "Cash tendered" as cash + card combined.
9. Restoring a held order after a price change makes the cashier re-add the item (UX-03).
10. Report date filters cannot use the `created_at` index (P2-14). Fine for several years of data (see 05).
11. Unused files `src/main/electron-api.js`, `src/main/ledger/engine.js`, `src/renderer/components/ledger/CashFlowTab.jsx` are not loaded by anything and can be deleted.
12. Moderate `semver` advisory inside `electron-updater` (SEC-22). Accepted: it only parses versions from the vendor's own update feed.
13. Build-time tooling advisories: after `npm audit fix` and removing `electron-rebuild`, 16 remain (1 critical in the Vite 5 dev server, 1 high `tar` inside `electron-builder`, 14 moderate). None ship to shops; the Vite one only matters while `npm run dev:renderer` is running. Fixing Vite needs a major upgrade (5 -> 8, with `@vitejs/plugin-react`) and its own UI re-test.
15. Fuse `GrantFileProtocolExtraPrivileges` is still on (Electron default). The app loads from `file://`; turning it off was not tested.
14. The database is not encrypted at rest; anyone with Windows access to the PC can read it (SEC-23).

## Not tested in this QA

See `07-TEST-REPORT.md` sections 6 and 7.5. The most important gaps before a wide release are: a real receipt printer, a restore through the Settings screen of the installed app, licence activation and renewal against the live admin panel, auto-update from one version to the next (including 3.0.0 on Electron 29 to the new Electron 45 build), and the macOS build.

## Testing caveats

- First pass: the licence screen was bypassed on the isolated test copy to capture the screens behind it. Second pass: a stand-in licence server on `127.0.0.1` was used with the dev build instead; the installed app can no longer be pointed at one.
- One accidental 3-second start of the packaged app against the live shop folder happened during testing; details and impact in `07` section 5.
