# A1827 · Counter order actions

At the Counter, open **Full invoice** from the ticket's ⋮ or choose **Full invoice instead** when
Pay opens. The order drops the standalone button and the available-printer line. The owner chose
“Land now, remove both next” on 3 December at 12:56 (desk record `20261203-0023-c-12c-4980.md`). The
invoice entry points follow sections 6 and 7.2 of the [Till redesign](../specs/2026-11-26-till-handheld-redesign-design.md).

- In `till-app-invoice-screen.test.ts`, first write a failing test that taps ⋮ → Full invoice and
  checks that Back and Use full invoice return focus to ⋮. In `till-counter-cleanup.layout.test.ts`,
  first assert that only Counter loses the available-printer line. Run the tests and observe the
  failures before changing product code.
- Give only the Counter's `basket.ts` instance the invoice action. Add it to the existing
  `bill-note-menu.ts` menu with `billActionRow`. In `till-counter-screen.ts`, offer it with full
  invoices enabled, a nonempty basket, and a positive `paymentTotal` including set menus. Preserve
  the order-stage rule (`prepay` also uses the order controls). Keep the action disabled during
  the Counter's busy state, held Pay, weighing and in-flight work. The payment overlay keeps its
  existing priority. Remove the standalone renderer from `tender-pay.ts` and its now-unused inputs.
- In `till-app.ts`, take the ⋮ opener from the existing `choose-invoice` event and return focus
  to it after Back or Save, under the existing session and connection checks. Keep Pay’s invoice
  link, the over-limit refusal shortcut and the existing invoice save and issue paths. Remove
  stale references to the Counter button in the comments there and in `state/pay-invoice-choice.ts`.
- Suppress `receiptStatus` in `till-counter-screen.ts` only when the printer is available. The
  wide Table order still uses `servicePeriod` for its printer status. The three Counter states
  for unknown, missing and unavailable printers remain. Name those surfaces in the PR and in the
  before/after picture note. Update both English and Spanish `guide/*/table-service.md` paragraphs
  that give the old Counter and Table payment-area directions, the matching design-system text and
  the Counter redesign status at `docs/backlog.md` (“Counter orders use the table ticket's dish rows and action bar”).
- Retain the feature, empty, zero-total, set-menu, collect and busy checks in the Counter screen
  suites. Repoint real taps in `till-app{,-boot-and-counter,-counter-adjustments,-over-limit-walkup}.test.ts`
  and `test/invoice-choice-requests-app.ts`. In `till-app-menu-refresh.test.ts`, assert the status
  disappears on Counter when the printer recovers and updates on Table as before. In the layout
  and picture suites, keep the remaining controls and row alignment under test. Run all affected
  files plus `till-app-pay-invoice.test.ts`, `guide-content.test.ts` and `guide-links.test.ts`.
  Open Counter at 390 px and desktop, in English and Spanish and both themes. The queue's picture
  rule requires the owner's approval of the before/after pair before landing.

Expected diff · about 80 product lines added and 40 removed, 150 test and test-support lines added
and 120 removed, and 20 documentation lines changed. Record each deliberately changed assertion in the PR.
