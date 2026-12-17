# 03 - Functional QA

Date: 2026-12-17. Build under test: 3.0.0 from this working tree, Windows 10 x64.

How each area was checked:
- **Auto**: automated test in `tests/` (real handlers, real SQLite, throwaway database). Run with `npm test`.
- **Packaged**: driven on the packaged `BATSOS.exe` (fuses applied) with an isolated data folder, through the real preload and IPC guard (`07-TEST-REPORT.md`, section 3).
- **Review**: code read only.
- **Not tested**: not exercised in this QA. Listed so nobody assumes it was.

## Data and money defects found and fixed

| ID | Severity | Defect | Fix | Evidence |
|---|---|---|---|---|
| DATA-01 | Critical | Finishing the first-run tutorial erased the store name, address, phone, NTN/STRN, receipt footer and printer. The tutorial saved only `{onboarding_completed: 1}`, and the save handler rewrote every column. | Settings save is now partial and whitelisted: only keys sent are written, each value is validated. | Auto: `settings.test.js` 1, 3, 4 |
| DATA-02 | High | Sale and split-sale stored the prices, discount, tax and totals sent by the screen. | Server prices the cart from the database: product must be active, price must match, quantity > 0 (whole units unless sold by weight or length), discount 0..subtotal, tax 0-100%. Cash received must cover the total; change is computed by the server. | Auto: `sales.test.js` 1-8, 13. Packaged: altered price refused. |
| DATA-03 | High | Split payment did not check that cash + card + credit equals the total. | Parts must be whole, non-negative and add up exactly. | Auto: `sales.test.js` 10-12 |
| DATA-04 | High | Supplier payment, expense and bulk purchase accepted zero, negative, fractional or text amounts and unknown suppliers. A negative supplier payment increased the debt and recorded negative cash out. Bulk purchase trusted the screen's total. | Amounts validated; supplier must exist; payment cannot exceed what is owed; bulk purchase total recomputed from items; upfront payment must be within the total. | Auto: `ledger.test.js` 1-6 |
| DATA-05 | High | Reports, exports, dashboards and statements grouped sales by UTC date. In Pakistan (UTC+5), sales from midnight to 05:00 appeared on the previous day, and the hourly chart was shifted by 5 hours. | Every date filter and hour grouping converts to local time. | Auto: `dates.test.js` (ran at UTC+5, a 00:30 local sale). Packaged: today's sale shows in today's summary. |
| DATA-06 | High | Data resets were not atomic and took no backup. A failure part-way left half-deleted data. | Admin PIN check, then automatic backup (`batsos-before-...`); if the backup fails, nothing is deleted. The wipe runs in one transaction. | Auto: `settings.test.js` 6 |
| DATA-07 | Medium | Expense, cash flow list, cash flow summary and ledger overview returned raw values, and the Expenses screen treated any reply (including a refusal) as success. | Standard `{success, data}` result; screens updated. | Auto: `ledger.test.js` 6-7. Packaged: Ledger dashboard and Expenses render with correct figures. |
| DATA-08 | Medium | Payables report always failed (queried a non-existent `suppliers.phone` column). | Uses `contact AS phone`. | Auto: `ledger.test.js` 8 |
| DATA-09 | Medium | Supplier payment notes from the Ledger screen were dropped (screen sent `details`, handler read `notes`). | Accepts either. | Auto: `ledger.test.js` 5 |
| DATA-10 | Medium | Store logo could not be removed. | Partial save writes an explicit empty value. | Auto: `settings.test.js` 2 |
| DATA-11 | Medium | Logging in with an unknown user id failed with "FOREIGN KEY constraint failed". | Returns "User not found." and logs nothing. | Auto: `auth.test.js` 3 |
| DATA-12 | Low | Bulk Buy partial payment used `parseInt` (Rs 1,500.50 became 1,500), and the Save button stayed disabled if the call threw. | `Number()`; button re-enabled in `finally`. | Review |
| DATA-13 | Low | Heartbeat read a non-existent column, so last-login time was never reported. Month start used UTC. | Correct column; local month start. | Review |
| DATA-14 | Low | Settings said "max 500 KB" for the logo while the app accepts up to 5 MB. | Text corrected. | Review |

## Coverage by feature

| Area | Flows | How checked | Result |
|---|---|---|---|
| First-run setup | Validation, one-time only, categories kept | Auto, Packaged (API) | Pass. The wizard UI itself was not clicked through: setup was completed through the same IPC call the wizard uses. |
| Login | Correct/wrong PIN, lockout and expiry, unknown user, logout, hash never returned | Auto, Packaged (PIN pad clicked) | Pass |
| Access control | Role permissions per channel, actor override, deactivation, untrusted sender | Auto | Pass |
| Checkout | Cash / card / credit / split, discount, tax, change, decimal units, stale cart | Auto, Packaged (cash sale) | Pass |
| Void | Reason required, PIN required, stock restored, PIN limiter | Auto | Pass |
| Returns | Refund amount, stock back, over-return, permission, voided sale, credit refund without customer, no void after return | Auto: `returns-shifts.test.js` 4-7 | Pass. Return screen UI not clicked through. |
| Shifts | Require-shift setting, open (session user), sales attributed, close others refused, expected cash and variance | Auto: `returns-shifts.test.js` 1-3, 8 | Pass |
| Inventory | Add product, stock change audit, delete (soft) | Auto (via setup of other tests), Packaged (screen renders) | Pass for exercised paths; stock adjust / count screens **not tested** |
| Customers (khata) | Credit sale, payment within balance | Auto | Pass |
| Suppliers, bulk buy, expenses | Validation, balances, cash flow | Auto, Packaged (screens) | Pass |
| Reports | Daily summary, sales history, local dates | Auto, Packaged (figures match the test sale) | Pass. Top products, staff sales and tax report screens rendered but their numbers were not asserted. |
| Exports (CSV / PDF) | - | Review only | **Not tested** (needs save dialog) |
| Settings | Partial save, logo, validation, permissions sanitising, resets | Auto, Packaged (screen renders) | Pass |
| Backups | Create (local, verified), PIN-gated delete/restore | Auto (create via reset), Packaged (create) | Pass. Restore (stage, restart, swap, safety copy, refusal of damaged files) covered by `backup-restore.test.js` in the second pass; restore through the Settings screen of the installed app **not tested**. Cloud backup **not tested** (needs a licence with Cloud Backup). |
| Staff and payroll | - | Packaged (screen renders) | Screen renders; flows **not tested** |
| Printing | Receipt, barcode labels | Review only | **Not tested**: no printer on the test machine |
| Licence, heartbeat, billing, auto-update | - | Review only | **Not tested**: needs the live admin panel and a test licence. Not called with fake keys on purpose. |
| macOS build | - | - | **Not tested**: no Mac available |
