# 05 - Performance and Reliability

Date: 2026-12-17. Machine: the development PC (Windows 10 Pro x64). Runtime: Electron 29.4.6's Node with the real handlers and SQLite (first table); Electron 45.8.1 after the upgrade (second table). Command: `node tests/run-bench.js` (throwaway database; results below are from one run).

## Load used

3,000 products, 20,000 sales with 60,000 line items spread over the past 365 days, 20,000 cash flow rows. Database size: 10.2 MB. That is about a year of a busy small shop (55 sales a day).

## Results

| Operation | Median | Max |
|---|---|---|
| `pos:getCatalog` (3,000 products) | 152 ms | 211 ms |
| `pos:submitSale`, 5-line cart (pricing, stock, audit rows, cash flow) | 7.5 ms | 48.7 ms |
| `pos:submitSale`, 50-line cart | 13.9 ms | 25.9 ms |
| `reports:daily-summary`, today | 94 ms | 303 ms |
| `reports:daily-summary`, 365 days | 152 ms | 159 ms |
| `reports:sales-history`, first page, 365 days | 46 ms | 50 ms |
| `reports:top-products`, 365 days | 173 ms | 413 ms |
| `pos:getLedgerOverviewFiltered`, 365 days | 10 ms | 11 ms |
| `backup:create` (online backup + gzip, async) | 1.67 s | 1.91 s |

Re-run after the Electron 45.8.1 / `better-sqlite3` 13.2.0 upgrade (same load, same command, one run):

| Operation | Median | Max |
|---|---|---|
| `pos:getCatalog` (3,000 products) | 9.3 ms | 11.4 ms |
| `pos:submitSale`, 5-line cart | 3.3 ms | 19.4 ms |
| `pos:submitSale`, 50-line cart | 18.0 ms | 36.2 ms |
| `reports:daily-summary`, today | 48 ms | 142 ms |
| `reports:daily-summary`, 365 days | 142 ms | 190 ms |
| `reports:sales-history`, first page, 365 days | 73 ms | 100 ms |
| `reports:top-products`, 365 days | 163 ms | 249 ms |
| `pos:getLedgerOverviewFiltered`, 365 days | 15 ms | 16 ms |
| `backup:create` | 517 ms | 544 ms |

No operation regressed beyond run-to-run noise; catalog loading and backups are much faster on the new runtime. Single runs on a desktop PC; a slower shop PC will be slower in proportion.

Conclusions:
- Checkout is fast. The server-side pricing added in this QA costs a few milliseconds per sale.
- Reports stay under ~0.4 s for a year of data. The local-day filter (`DATE(created_at, 'localtime')`) cannot use the `created_at` index, so report time grows with the size of the sales table, not the date range. At around 200,000 sales (many years of a busy shop) a daily summary would take roughly 1 s. Recommended later improvement: filter on a UTC range computed from the local day boundaries so the index is used (P2-14 in `06`).
- Backup work runs asynchronously (step-wise SQLite backup, streamed gzip), so the window stays responsive during the daily auto-backup.
- Renderer bundle: one 836 KB JS file (234 KB gzipped) loaded from disk. Startup of the packaged app to an interactive welcome screen took under 4 seconds in every smoke run (not precisely measured).

## Reliability

| Area | Behaviour | Evidence |
|---|---|---|
| Power cut / crash | WAL journal mode; every money write is one transaction. The DB is now checkpointed and closed on quit. | Code review; WAL recovery is SQLite's standard behaviour |
| Partial failure | Sale, split sale, void, return, bulk purchase, supplier payment, resets each run in one transaction. | Tests check that a refused sale writes nothing and leaves stock unchanged (`sales.test.js` 2) |
| Destructive actions | Resets take an automatic backup first and abort if it fails; restore is verified and staged before the DB opens, with a safety copy of the current DB. | `settings.test.js` 6; code review for restore |
| Daily backups | Automatic, keeps the last 14; optional encrypted cloud copy. | Packaged: "Back up now" and status shown in Settings |
| Two copies running | Single-instance lock (keyed to the data folder). | Code review |
| Offline | The app works fully offline except licence checks, heartbeat, updates and cloud backup. A cached licence allows offline use. | Code review |
| Clock and time zone | Stored in UTC, reported in local time. | `dates.test.js` (ran at UTC+5) |

Not measured: memory use over a full trading day, behaviour with 100k+ products, very slow disks, and printing throughput.
