# 08 - Release Readiness

Date: 2026-12-17 (updated after the second pass). Version in `package.json`: 3.0.0.

## Verdict

**Ready for a controlled release to a few pilot shops once the "before any release" checks below are done. Not yet ready for a wide market release.**

What makes it much safer than before this QA:
- All four critical issues are fixed and verified:
  - staff can no longer act beyond their role through the IPC API;
  - setup cannot be re-run;
  - store details are no longer wiped;
  - DevTools are closed in the installed app.
- The app now runs on a supported Electron (45.8.1). Its packaged code is protected against editing (integrity fuse).
- The licence is enforced in the main process, not only on screen. The installed app can no longer be pointed at a fake licence server.
- The server checks every money path: prices, totals, tax rate, split payments, supplier payments, expenses, purchases, returns and shifts.
  - 69 automated tests cover these, plus backup and restore.
- Reports use the shop's local day.
- Destructive actions take a backup first and run atomically.
- The installed build was started and exercised on a fresh data folder, and the screens were walked through on Electron 45.

What still stands in the way of a wide release:
1. Some paths a shop notices first have not been tested yet:
   - printing on a real receipt printer;
   - licence activation against the live admin panel;
   - auto-update from the current public version, including the jump from Electron 29 to 45;
   - restore through the Settings screen;
   - the macOS build.
   See `07` sections 6 and 7.5.
2. The installers are unsigned, so every new shop sees a Windows SmartScreen warning.

## Before any release (pilot included)

| # | Step | Who | Done |
|---|---|---|---|
| 1 | Bump `version` in `package.json` (for example 3.1.0, since Electron changed) so installed copies receive the update | Developer | No |
| 2 | Build the real installer (`npm run build:installer`) and install it on a clean Windows 10/11 PC or VM | Developer | No |
| 3 | On that install, with a **test licence**: activate, log in, make a cash, card, credit and split sale, print a receipt on the shop's printer model, void one, return one, close a shift | QA / owner | No |
| 4 | Back up, then restore that backup from Settings; confirm the data comes back | QA / owner | No |
| 5 | Install the current public version (3.0.0, Electron 29), make a few sales, then update to this build through the in-app updater; confirm data, licence and login survive | QA / owner | No |
| 6 | Suspend the test licence in the admin panel; confirm the till stops selling, then un-suspend and confirm it works again | QA / owner | No |
| 7 | `npm test` passes on the release commit | Developer | Yes (69/69 on this working tree) |

## Before a wide release

| # | Step |
|---|---|
| 1 | Code-sign the Windows installer; sign and notarise the macOS build |
| 2 | Build and test the macOS version on a real Mac |
| 3 | Have the admin panel sign licence replies and verify them in the app (`09` item 2) |
| 4 | Bundle fonts for offline shops (`09` item 6) |
| 5 | Upgrade Vite (build tool only) and re-test the screens (`09` item 13) |

## Rollback

- The updater only moves forward. If a release is bad, publish a fixed higher version.
- Shop data is protected:
  - daily automatic backups, with the last 14 kept;
  - a backup before every reset;
  - a verified, staged restore that keeps a safety copy.
- This release changes the database only by adding indexes. An older app version can still open the database.

## Monitoring after release

- The heartbeat reports last-login time correctly, so the admin panel shows which shops are active.
- Watch the admin panel for shops whose heartbeat stops after updating: that is the first sign of a startup failure.
- The app has no crash reporting, so support depends on shop staff reporting problems.
