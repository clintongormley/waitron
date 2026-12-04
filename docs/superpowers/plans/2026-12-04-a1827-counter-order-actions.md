# A1827 · Counter order actions

At the Counter, open **Full invoice** from the ticket's ⋮ or choose **Full invoice instead** in Pay.
The order drops the standalone button and the available-printer line. The owner's 3 December
“Land now, remove both next” choice is recorded under A1827 in Lane I’s queue. The two places to
choose an invoice follow sections 6 and 7.2 of the [Till redesign](../specs/2026-11-26-till-handheld-redesign-design.md).

- Write the failing Counter browser checks first. In `till-app-invoice-screen.test.ts`, open ⋮ and
  tap Full invoice, then keep the assertions that Back and Use full invoice restore focus to the
  opener, now ⋮. In `till-counter-cleanup.layout.test.ts`, a configured available printer produces
  no line on Counter. Keep the table's line and the three Counter statuses for unknown, missing and
  unavailable printers. Run both files and observe the failures before touching product code.
- Move the action into the existing basket menu in `bill-note-menu.ts` and `basket.ts`. In
  `till-counter-screen.ts`, use the existing invoice setting and order total including set menus;
  keep the choice off an empty or zero-total order and disabled during the existing busy states.
  In `till-app.ts`, route it to the same `choose-invoice` handler and restore focus to ⋮ after
  closing the same details screen. Remove the standalone renderer from `tender-pay.ts` and its
  now-unused inputs from its callers, including the table's suppressed input. Keep Pay’s existing
  invoice link and the over-limit refusal's Full invoice shortcut. Invoice saving and issuing use
  their existing paths.
- In `till-counter-screen.ts`, omit `receiptStatus` when the resolved Counter printer is available.
  The wide Table order still uses `servicePeriod` and its shared printer line. Record both surfaces
  in the PR. Update the English and Spanish `guide/*/table-service.md` Counter instructions, the
  Counter contract in `docs/developers/design-system.md` and the Counter redesign line in `docs/backlog.md`.
- Run all affected browser files. Point the existing feature-on/off, positive and zero set-menu,
  over-limit walk-up and retrieved-order checks at the menu entry, preserving their assertions.
  Keep the tender layout checks for the remaining controls and verify the unaffected Pay route with
  `till-app-pay-invoice.test.ts`. Run `guide-content.test.ts` and `guide-links.test.ts`. Open the
  Counter in English and Spanish at 390 px and desktop, in both themes. Send the owner one
  before/after pair and wait for their approval in questions.md before landing.

Expected diff · about 70 product lines added and 35 removed, 110 test lines added and 90 removed,
and 15 documentation lines changed. Record each deliberately changed assertion in the PR.
