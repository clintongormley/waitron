# A1844 · Open an invoice from Order details

From Dashboard Order details, a person who can see Invoices can open each document by its number,
including in another tab. The existing preview opens over the Invoices list for the venue's issue
date. A plain click follows the link in the current tab. This is the invoice example in
[A1844 D1 and D2.6](../specs/2026-12-04-items-open-as-links-design.md), approved on 4 December 2026.

**Current design.** Use Order details on main under DESIGN.md's “Screens with no approved drawing”
rule, agreed 7 December. Use DESIGN.md's teal, underlined link style and A1844 §4.4. The destination
uses the Reports and date-filter frames approved 2 December and the invoice preview approved on
8 December at 14:02, “Build it as drawn (Recommended)”, recorded in the watcher's archived
questions and desk `done/20261208-1234-h-a1844-invoice-preview.md`. The saved-address plan names
its 1440 and 390 drawings and the newer r7b and r16 notice drawings.

**Pieces used.** Keep `order-detail-dialog.ts` and its `wt-dialog`, localized numbers, amounts and
dates. Use an inline anchor with the shared text-colour token and the focus ring from `baseStyles`,
and leave navigation to `captureAppLinks`. A search of the shared pieces list and `wt-button` link
styles found the button-styled link adds 44 px of block height. Inline links sit in existing text,
following the inline-target precedent for `wt-relative-time` in the design system. Reuse the
`tax-office-screen.ts` preview address, list, filters and missing-item notice. Use `calendarDateKey`
from `@waitron/shared` for the issue day.

Design rule change: invoice numbers within Order details are inline links in the existing text.

1. Start with the existing departed and part-credited case in `apps/server/src/orders-api.test.ts`.
   Assert separate stored sale IDs and issue days, including an issue time whose UTC and venue days
   differ. Reuse the credit-replacement case in `orders-list.test.ts` to assert the stored IDs of
   all three reissue documents while preserving its number and customer assertions. Observe red
   before a fix. In `orders-detail.ts`, keep the sale ID already selected for each invoice and
   carry the ID and issue instant for the reissued invoice, its credit and the credit's replacement.
   In `orders-api.ts`, map those issue instants to the venue calendar date using the request clock.
   Retain `issuedAt` for the existing time display. Keep the Orders scope and preview authorization.
2. In `apps/dashboard/src/api/orders-api.ts` carry each document's sale ID and issue day. Extend
   `widgets/order-detail-dialog.test.ts` so different numbers with slashes, including the reissue
   line, point to their own dated preview addresses. Keep its description and customer assertions.
   In `dashboard-app.test.ts`, mount an order with and without `invoice.inspect` to prove the shell
   passes the permission through `screens/orders-screen.ts`. In `widgets/order-detail-dialog.ts`,
   use `/invoices/from/<day>/to/<day>/invoice/<saleId>` for each link. Substitute links into the
   existing reissue translations as parts, following `menu-preview-changes.ts`. The wire values
   stay text. Keep the numbers as plain text when the person lacks permission. Customer search,
   the Orders table and filing cases are separate follow-ups. Print and Download keep their paths.
3. Run focused Orders server, Dashboard shell, Order details and Invoices preview checks and both
   typechecks. Keep the unchanged menu, Till refresh and fiscal gates. In the demo use Enter and
   middle-click on an old order's invoice. Check its issue day and Back to the order. Inspect
   English and Spanish, light and dark, at 390 and 1440 pixels. Update the paired `table-service.md`
   guides and backlog. Put screenshots in the PR and keep them outside Git.

Estimate 85–135 production lines, 95–155 test lines and up to 12 guide and backlog lines. Two
whole-branch review seats cover the Orders contract and the existing permission boundary.
