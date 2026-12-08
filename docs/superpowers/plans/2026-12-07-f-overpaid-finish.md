# Overpaid bills during service · Finish table

When you finish a table, settle each ordinary overpayment in the same window and then press **Finish table**. This is the Finish part of [PR 2](2026-12-03-f-overpaid-bills-simpler.md). Print, Handed over, cancel, last-dish moves, advance corrections and later settlement have their own slices. Allow about 350 product and 190 test lines and three hours to open the PR.

**Current design.** Use `5a-finish` and `2-refund`, approved on 2 December in [DESIGN.md](../../../DESIGN.md#current-drawings) and the [simpler design §§3, 5, 8, 9 and 12](../specs/2026-12-02-overpaid-bills-simpler-design.md). Replace the old Overpaid Finish strip.

**Pieces used.** In `widgets/finish-overpaid-sheet.ts`, reuse the modal `wt-step-sheet` form layout and the `wt-form-actions` footer from `widgets/bill-refund-dialog.ts`. Put Back and Finish table in that footer and pass the refusal to its `.error`. Render paid bills with `wt-menu-row` (label and total on the left, Paid and its check on the right). Wrap the exported sentence and action block in `wt-card` in Finish. Handed over reuses the content as shown in approved frame `5b-handed-over`. Share the existing secondary buttons from `screens/bill-money-notice.ts` with that block. Use `state/bill-state.ts` for bill names and `formatMoney` for amounts. Keep the existing unserved-dish form in `widgets/finish-table-dialog.ts`. Till paths here are relative to `apps/till/src`.

**Open and answer.** In both `party.bill_outstanding` handlers in `screens/finish-table.ts`, keep the existing unpaid flow first when a bill still owes money. When overpayments block Finish, load the balances of those bills. In `till-app.ts`, hold the question by API, operator and party visit, independent of the selected bill. Reuse the leave guard and draft-flushing bill switch, checking the selected bill and party again before using `#openRefund(excess, order)` with the live table order or `#onKeepAsTip`. Suspend the question while Refund is open and restore it on Back or after acknowledgment. Preserve the existing permission and PIN checks. Offer live Refund for eligible ordinary payments. If the live path would need a separate receipt or finds no eligible payment, keep the question open with the reason and Back. Advance corrections belong to PR 3. Offer Keep as tip at a tips venue when the bill total is positive and eligible ordinary untendered money covers the displayed amount.

**Reread and finish.** Read the money and party again on return, using `#retakePartyFromFloor`, the floor read in `#rereadAmounts`, to check that the revision was read successfully. Derive Paid and remaining Overpaid from successful reads. During a pending refund or reserved payment, show its existing status wording and disable both money actions for that bill. Reread through the existing bill refresh or Retry, and keep Finish disabled until the reread allows it. Use the existing Finish command with the current party revision. Delete `finishOverpaidRefusal` and `table.finish_overpaid` from the order screen, totals and strings. The box checks the open bills before unserved dishes (`readFinishState`). Show the overpaid sheet first. The existing unserved-dish form follows only if the next Finish request returns that refusal. The move slice owns the empty bill still holding money. Update both table-service guides and `docs/backlog.md` for this part.

**Words.** “Finish Table 7” / “Cerrar la Mesa 7”. “This refund is unavailable here.” / “Esta devolución no está disponible aquí.” “There is no payment to refund.” / “No hay ningún pago que devolver.”

**Tests.** In `till-app-parties-closing.test.ts`, start red with two overpaid bills and two eligible payments on the off-screen bill. Assert direct Refund for its id, Back to Finish, the smaller amount after a partial refund, and Finish only after the remaining balances settle. Pin a pending reply, a later floor revision and no tip when tips are off or the total is zero. In `screens/till-table-order-screen.parties.test.ts`, keep the unpaid refusal assertions and replace the old overpaid strip assertions with the Finish question checks. Run those two files and `till-app-bill-payments.test.ts` with `pnpm --filter @waitron/till exec vitest run <files>`.

Design rule change: in Finish and on the bill, cash-only excess or a zero-total bill shows the overpayment and Refund. When an advance makes Refund unavailable, its reason appears in a muted line.

Finish table uses the `5a-finish` rows and shared form footer. The shared footer places Back at the left and Finish table at the right, matching Refund (watcher, 7 December 18:18, change 2 and DESIGN.md Button row).

After watcher clearance, run two Claude run-it reviews and the unedited fiscal golden and immutability tests. Show 5a alongside the build at 390 and 1024 px in EN/ES and both themes. Lane P reviews first and the owner lands the feature PR.

## Owner review amendment, 7 December

At 19:26 the owner said payments and receipts are independent and a refund does not require reopening the bill. For ordinary day-close excess, use the existing payment refund and its approval. Settle card excess kept as a tip against the same issued bill, under the usual Keep as tip permission. The watcher cleared this at 20:40 and confirmed at 20:45 that only card excess can become a tip before or after day close. Cash excess offers Refund. The advance correction is still in §7’s own slice.

The watcher’s 19:31 direction uses Lane P’s muted status line inside each card for a reason already known when Finish opens. The footer retains request failures. The 20:49 clearance covers the extra card and cash checks, the earlier refund routes, and the updated pictures.

At 21:08 the watcher asked for direct Refund on ordinary issued bills during the day too. For cash-only excess and advances, use the same muted reason on the bill and in Finish. Keep Refund visible for cash. The advance reason names the advance and the unavailable Refund button is hidden.

At 21:30 the watcher confirmed one rule for eligible card excess regardless of when the bill was issued. Use the existing Keep as tip settlement against the original invoice, before or after day close. Check both cases preserve its number, issue time and fiscal record count.

At 21:56 the owner replaced the cash part of the 21:08 instruction and removed the zero-total tip explanation. On the bill and in Finish, show the overpaid amount and Refund in those two cases. When an advance makes Refund unavailable, show the advance reason.

The 8 December card-tip rule in the [simpler design](../specs/2026-12-02-overpaid-bills-simpler-design.md) also applies in Finish. When cards can hold only part of the excess, offer that amount as a tip and leave the rest available to refund.

While a card refund waits, the bill shows a disabled Refund button and the waiting message. Finish shows both choices disabled and the waiting message. The watcher confirmed these two states on 8 December at 10:29.
