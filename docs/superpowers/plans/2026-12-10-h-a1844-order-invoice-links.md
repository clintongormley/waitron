# A1844 · Open an invoice from Order details

From the Invoices section of a Dashboard order, a person who can see Invoices can open a document
by its number, including in another tab. The existing preview opens over the Invoices list for the
venue's issue date. This is the invoice example in [A1844 D1 and D2.6](../specs/2026-12-04-items-open-as-links-design.md),
approved by the owner on 4 December 2026. A plain click follows the link in the current tab.

**Current design.** Use Order details on main under DESIGN.md's “Screens with no approved drawing”
rule, agreed 7 December. Use the existing teal, underlined link from DESIGN.md's action styles and
A1844 §4.4. The destination uses the approved Reports and date-filter frames from 2 December
and the 1440 and 390 invoice preview in Lane H's `receipts/a1844-invoice-preview/owner-preview/`,
approved 8 December at 14:02. The saved-address slice records the newer r7b and r16 notice drawings.

**Pieces used.** Keep `order-detail-dialog.ts` and its `wt-dialog`, existing localized invoice
numbers, amounts and dates. Use `wt-button` with `variant="link"` and `href`, and the shell's
`captureAppLinks`. Reuse the `tax-office-screen.ts` preview address, list, filter and missing-item
notice. Calculate the venue's issue day with `calendarDateKey` from `@waitron/shared`.

1. Begin in `apps/server/src/orders-api.test.ts` with one existing order-detail case. Assert that an
   invoice and its corrective carry their respective stored sale IDs and issue days. Use an issue
   time where UTC and the venue calendar date differ. Watch those assertions fail. In
   `orders-detail.ts`, keep the sale ID already selected for each original, replacement and
   corrective. In `orders-api.ts`, use the clock already resolved for the request to give each
   document its venue calendar date, with midnight as in the Invoices filter. Keep `issuedAt`
   for the existing time display. Leave the existing Orders scope and preview authorization in place.
2. Add the sale ID and issue day to `apps/dashboard/src/api/orders-api.ts`. In
   `widgets/order-detail-dialog.test.ts`, first prove that two different document numbers point to
   their own dated preview addresses with the Invoices permission, while the numbers are readable
   as text without it. Use a slash in a display number. Bind `invoice.inspect` through
   `dashboard-app.ts` and `screens/orders-screen.ts` to `widgets/order-detail-dialog.ts`, then render
   the links in the Invoices section. Use `/invoices/from/<day>/to/<day>/invoice/<saleId>` for each.
   The existing preview GET stays the only preview read. Leave the row's Orders destination, the
   print and download actions, the reissue summary and filing cases for their existing paths.
3. Run the focused Orders server, Orders detail and Invoices preview files and Dashboard/Server
   typechecks. Keep the queue's menu Review Focus, Till refresh and unchanged fiscal gates. In the
   isolated demo open a link with Enter and middle-click, check Back returns to the source order
   and verify a historical invoice opens with its issue day selected. Inspect English and Spanish,
   light and dark, at 390 and 1440 pixels. Update the paired `table-service.md` guides and backlog.
   Put the screenshots in the PR and keep them outside Git.

Estimate 45–75 production lines, 50–95 test lines and up to 12 guide and backlog lines. Two
whole-branch review seats cover the Orders contract and the existing permission boundary.
