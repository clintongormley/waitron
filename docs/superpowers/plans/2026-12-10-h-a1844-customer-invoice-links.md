# A1844 · Open an invoice from customer search

In **Orders**, open **Find an invoice customer**. If you also have access to **Invoices**, you can
open any matching invoice from its result row. The address opens the existing preview over the
Invoices list for the venue's issue day. A plain click leaves the search and Back returns to Orders
with the search closed. Open the invoice in another tab to keep the results at hand. The owner
approved real links and the destination behaviour on 4 December 2026 in
[A1844 D1 and D2](../specs/2026-12-04-items-open-as-links-design.md).

**Current design.** Use the search dialog on main under DESIGN.md's “Screens with no approved
drawing” rule, agreed 7 December. Apply the existing Invoices row link under A1844 §4.1 and the
4 December List rows decision, confirmed for this dialog by the watcher on 10 December. The
destination uses `option-report-A.png`, `option-filters-A.png` and `option-dates-A.png` from
one-of-each Rounds 11 and 12, approved 2 December, and the invoice preview approved 8 December at
14:02, as recorded in the [saved-address plan](2026-12-09-h-a1844-linked-invoice-preview.md).

**Pieces used.** Keep `invoice-identifier-fields.ts`, `wt-dialog`, `wt-form-actions`, `wt-data-table`,
`formatRecentDate` and `formatMoney`. Use the shared `wt-data-table` row link with the existing
localized `tax_office.open_label`. Build its address with `invoicePreviewAddress` and send a plain
click through `navigationGuardFor`, as `set-menu-dishes.ts` does. Keep the download action and draft
guard.

1. Give `apps/server/src/testing/invoice-customer-fixture.ts` an optional starting time. In
   `apps/server/src/invoice-customer-data-api.test.ts`, start the existing invoice sequence near
   23:00 UTC in winter. Assert distinct stored sale IDs and literal dates on both sides of Madrid
   midnight, then observe the missing fields before the change. In
   `invoice-customer-data-api.ts`, use the `saleId` already returned by `findInvoiceCustomerSales`.
   Compute `issueDay` with `calendarDateKey` and `resolveVenueClock`, as the dated Invoices list
   does. Keep the search and download under `personal_data.export` and the preview under
   `invoice.inspect`. The data ZIP keeps its existing fields.
2. In `apps/dashboard/src/widgets/invoice-customer-dialog.test.ts`, check the row links point to
   the respective sale IDs and issue days and appear only with invoice access. In
   `dashboard-app.test.ts`, search and click a row to check that the dated preview opens without a
   draft warning. Observe red before passing `canInspectInvoices` in `screens/orders-screen.ts`.
   In `api/orders-api.ts`, add `saleId` and `issueDay` to the search rows and supply them in existing
   fixtures. In `widgets/invoice-customer-dialog.ts`, set `rowHref`, `rowClick` and `rowClickLabel`
   for people with invoice access. Keep the invoice number as text and the existing result order.
3. Run the server route and export tests, Dashboard customer-search, Orders and invoice-preview
   tests, scoped typechecks and the unchanged menu, Till refresh and fiscal gates. Inspect the
   search and preview in English and Spanish, light and dark, at 390 and 1440 px. Try Enter,
   middle-click, Back and a pasted preview address. Update both `staff.md` guides with how to keep
   the search open in another tab, and update the backlog. Send Lane P the screenshots and the
   correction to DESIGN.md's line that customer search has no invoice links. Filing-case addresses
   are a later slice.

Estimate 30–60 production lines, 75–135 test and fixture lines and up to 10 guide and backlog
lines. Two whole-branch reviews cover the search response and the preview permission boundary.
