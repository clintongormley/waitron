# A1844 · Open payment invoices from Bookings

## Reuse search

- `rg -n 'invoicePreviewAddress|canInspectInvoices' apps/dashboard/src` found the dated preview
  address used by Order details and customer search. Use that address in the Dashboard shell and
  its existing `#canOpenScreen("invoices")` check. Give the Bookings module the resulting link
  through an optional function in its existing `DashboardModuleContext`.
- `rg -n 'documentSaleId|describeAdvances' apps/server/src/booking-advance.ts packages/{bookings,module}/src`
  found `currentDocuments` already selects the sale for the number shown after a receipt becomes a
  full invoice. Carry that id through the existing booking payment read. Keep using the original
  payment sale for Email, as the same code does today.
- `rg -n 'tableTextLinkStyles|plain .<a>.' docs/developers/shared-pieces.md apps/dashboard/src`
  found the plain sentence link and the shared table colour and focus rules. Use a native anchor
  and move the table styles to `@waitron/ui` so Bookings can use them. Let the existing
  app link handler take an ordinary click. The browser handles Ctrl, Cmd, middle click and Copy link.

## Current design and pieces used

- Booking payments frames `B4`, `B4-menu` and `B4-receipt`, approved 7 December 2026 in
  [Current drawings](../../../DESIGN.md#current-drawings) and described in the
  [booking payments plan](2026-12-05-adviser-advances-piece4.md). The inline item link rule in
  [Patterns](../../../DESIGN.md#patterns) applies the owner's 4 December approval in
  [A1844 §§2, 4.4](../specs/2026-12-04-items-open-as-links-design.md).
- Keep the Bookings phone `wt-data-table` row, desktop payment line, formatting and Email controls
  in `packages/bookings/src/dashboard/bookings-screen.ts`. The desktop anchor uses the plain link
  treatment from Order details. The phone anchor uses `tableTextLinkStyles` inside the existing
  no-wrap word. The existing Invoices page and preview draw the destination.

## Build and checks

Staff who can open Invoices can open the number shown on a booking payment, including in another
browser tab. The tab opens the preview over Invoices on the issue date shown in Bookings. Use
`payment.issuedOn`, the document’s recorded local date. If the venue changes time zone later, that
date can differ from the date Invoices uses to filter its list. The preview loads by document id
independently. Other staff can read the number and use their existing booking actions.

1. In `apps/server/src/booking-advance.test.ts`, first assert that the booking list supplies
   `documentSaleId` for a full invoice and for a receipt made into a full invoice. Convert the
   receipt on 8 December via `venue.appAt(clockAtIso(...))` and assert that the list gives the new
   id, `issuedOn: "2026-12-08"` and the original `saleId` still used by the Email assertion. Then
   return `documentSaleId` from `describeAdvances`, declare it in `packages/module/src/booking-seats.ts`
   and the Bookings `dashboard/client.ts`, and update the booking fake and typed fixtures.
2. In `bookings-screen.payments.test.ts`, first check the linked number on wide and phone layouts.
   On a booked phone row the invoice number opens the invoice and a click beside it opens Edit.
   A seated row still has its invoice link. In `dashboard-app.test.ts`, first check the linked
   document id and date from Bookings with Invoices access, and plain text with Bookings access
   alone. Then add `invoicePreviewHref?(issueDay: string, saleId: string): string | undefined` to
   `packages/dashboard-kit/src/contract.ts`. Build it beside `invoicePreviewAddress` in
   `navigation.ts` and pass it in one line from `dashboard-app.ts` each time the app rebuilds the
   module context after permissions refresh. Use the existing Invoices permission check. Pass it
   through `packages/bookings/src/dashboard/index.ts` to `bookings-screen.ts` and put the link
   colour in `bookings-screen-styles.ts`. Move
   `tableTextLinkStyles` out of `apps/dashboard/src/widgets/table-text-link.ts` and update its seven
   screen imports in Alerts, Device profiles, Devices, Menus, Printers, Servers and Set menus.
3. Run the changed test files, the existing dated preview tests and Lane H's fiscal and menu gates.
   Update the two `apps/server/src/guide/{en,es}/modules.md` guides, shared-pieces and design-system
   pointers and the A1844 backlog. Compare at 390 and 1024 px in both languages and themes. Try the
   link in a new tab and check the preview and list. Send the pictures to Lane P. Expected additions
   are 55–95 production (including the style move and imports), 95–155 tests and fixtures, plus
   guides and plan. Finish-branch gets two
   Claude run-it reads because this crosses a package boundary and uses the existing permission gate.
