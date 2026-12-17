# 04 - UI / UX Audit

Date: 2026-12-17. Method: every main screen captured from the packaged Windows build (isolated data folder, one product, one sale), plus a read of the checkout, ledger, settings and onboarding components. Screenshots are in `QA/evidence/`. No usability testing with real shop staff was done; findings below are an expert review, not user research.

## Screens reviewed

| Screen | Screenshot | Renders | Data shown matches test data | Console errors |
|---|---|---|---|---|
| Welcome (first launch) | `01-first-launch.png` | Yes | n/a | None |
| Login / PIN pad | `02-after-setup.png` | Yes | Owner profile listed | None |
| Licence screen | `10-after-login.png` | Yes | "Activate Your License" (no licence on test copy) | None |
| Register (checkout) | `11-checkout.png` | Yes | Smoke Soap, 8 in stock, Rs 120 | None |
| Inventory | `12-inventory.png` | Yes | 8 units, cost Rs 640, retail Rs 960 | None |
| Reports - Analytics | `13-reports.png` | Yes | Revenue Rs 240, COGS Rs 160, profit Rs 80, 2 units | None |
| Ledger - Dashboard | `14-ledger-dashboard.png` | Yes | Cash in Rs 240, recent "Cash Sale INV-000001" | None |
| Ledger - Expenses | `15-ledger-expenses.png` | Yes | Rs 0, empty state message | None |
| Staff | `16-staff.png` | Yes | Owner / Admin | None |
| Settings | `17-settings.png` | Yes | Store name, backup "last backup" time | None |

The licence screen for a cashier (`CashierLockScreen`), the setup wizard steps, modals (void, return, shift, product edit, stock adjust) and the light theme were not captured.

## Strengths

- Consistent dark theme, clear hierarchy, large touch-friendly targets on the PIN pad and payment buttons.
- Checkout is laid out in payment order (method, discount, totals) with keyboard shortcuts (F2 scan, F3 search, F10 pay).
- Empty states explain what to do ("Cart is empty - Scan a barcode or select a product", "No cash flow entries for this period").
- Error messages from the main process are written for shop staff ("Open a shift before making sales.", "The price of Soap has changed. Remove it and add it again.").

## Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| UX-01 | Medium | Settings logo hint said "max 500 KB" but 5 MB files are accepted. | Fixed (text now "max 5 MB") |
| UX-02 | Medium | The cart's tax % box is editable by every role, including cashiers. The server now limits it to 0-100%, but a cashier can still set 0% on a sale. This is a business-rule decision. | Fixed (second pass): the field is read-only without the Settings permission and the server applies the store's cash/card rate (see 07 section 7) |
| UX-03 | Low | When a held order is restored after a price change, the sale is refused with "price has changed - remove it and add it again". Safe, but the cashier must re-add the item. | Open: optional improvement, refresh held-order prices on restore |
| UX-04 | Low | Mixed icon styles: Reports uses emoji icons, every other screen uses line icons. Success toasts also include emoji. | Open (cosmetic) |
| UX-05 | Low | With no internet, Google Fonts (Inter, Noto Nastaliq Urdu) do not load and the app falls back to system fonts. Urdu text then uses a non-Nastaliq font. | Open: bundle the fonts (see 09) |
| UX-06 | Info | Inventory rows show "-" under the product name and a blank category when none is set. | Open (cosmetic) |

## Accessibility (not audited in depth)

A full WCAG review was not done. Observed: good colour contrast on primary text and buttons in dark mode; the PIN pad uses real `<button>` elements; icon-only buttons in Inventory rows (history, adjust, edit, delete) rely on icons and should get `aria-label`/`title` text. Keyboard navigation through modals was not tested.
