# A1844 · Open an invoice from customer search

In Orders → Find an invoice customer, a person who can see Invoices can open a matching invoice
by its number, including in another tab. The saved address opens the existing preview over the
Invoices list for the venue's issue day. A plain click opens in the current tab and Back returns
to Orders. [A1844 D1, D2.6 and §4.4](../specs/2026-12-04-items-open-as-links-design.md)
were approved on 4 December 2026.

**Current design.** Use the customer search dialog on main under DESIGN.md's “Screens with no
approved drawing” rule, agreed 7 December. Use its “An item named inside text” pattern for the
invoice number. The destination uses `option-report-A.png`, `option-filters-A.png` and
`option-dates-A.png` from one-of-each Rounds 11 and 12, approved 2 December, and the invoice
preview approved 8 December at 14:02, as recorded in the [saved-address plan](2026-12-09-h-a1844-linked-invoice-preview.md).

**Pieces used.** Keep `invoice-identifier-fields.ts`, `wt-dialog`, `wt-form-actions`, `wt-data-table`,
`formatRecentDate` and `formatMoney`. Use an inline anchor with the Order details link colour and
the table's `part` styling and focus ring, as in `set-menus-screen.ts`. The shared pieces list
offers `wt-button` for button-sized link actions. Use `captureAppLinks` for navigation and
`invoicePreviewAddress` for the preview address. Keep the existing download and draft guard.

1. In `apps/server/src/invoice-customer-data-api.test.ts`, extend the existing search assertion
   to check distinct stored sale IDs and the venue issue day, including an issue near midnight
   whose UTC day differs. Observe the missing fields before the change. In
   `invoice-customer-data-api.ts`, use the `saleId` already returned by `findInvoiceCustomerSales`.
   Compute `issueDay` with `calendarDateKey` and `resolveVenueClock`, as the dated Invoices list
   does. Keep the search and download under `personal_data.export` and the preview under
   `invoice.inspect`. The data ZIP keeps its existing fields.
2. In `apps/dashboard/src/widgets/invoice-customer-dialog.test.ts`, check two invoice numbers
   link to their respective sale IDs and issue days, and become plain text without invoice access.
   In `screens/orders-screen.test.ts`, check the existing invoice-access flag reaches the dialog.
   Observe red before passing the flag in `screens/orders-screen.ts`. In `api/orders-api.ts`,
   add `saleId` and `issueDay` to the search rows and supply them in existing fixtures. In
   `widgets/invoice-customer-dialog.ts`, render the anchor only in the invoice-number cell when
   permitted. Keep the other cells, the result order and the download action.
3. Run the server route and export tests, Dashboard customer-search, Orders and invoice-preview
   tests, scoped typechecks and the unchanged menu, Till refresh and fiscal gates. Inspect the
   search and preview in English and Spanish, light and dark, at 390 and 1440 px. Try Enter,
   middle-click, Back and a pasted preview address. Update both `staff.md` guides and the backlog.
   Put the screenshots in the PR and hand them to Lane P. Apply the existing inline-link design
   rule. Filing-case addresses are a later slice.

Estimate 30–60 production lines, 60–110 test lines and up to 10 guide and backlog lines. Two
whole-branch reviews cover the search response and the preview permission boundary.
