# A2334 · Did the guest pay for this collection on the old box?

## Reuse search

- `rg 'staffOpenOrder|requireOrderBillEditor|listCounterWaiting' apps/server/src` · Held reads exclude unsold guest orders. Waiting excludes open orders. The answer fails the edit check at `bill-editing.ts:217–221`. Keep ordinary editing closed.
- `rg 'listBills|find-bill-open|askCopiedBill' apps/till/src` · Extend **More → Find a bill or receipt → bills still open → Counter orders**. `till-find-bill-screen.ts:381` requests owed and Counter rows together. `find-bill-bills.ts` excludes unsold guest orders from both list and detail.
- `rg 'copied_bill.unanswered|copied guest order' apps/server/src docs` · Keep `collectionPaymentWriter`, signed keys and [§7’s ten-minute deadline](../specs/2026-12-22-online-ordering-design.md#7-paying-online).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · More `m1a–h`, sheets `m2b/m2e/m3a–f` (10 Dec 2026), Find `be` (till redesign §§7.12–13, 26 Nov, single list 7 Dec).
- [A1660 frame 2, C1/C3–5](../specs/2026-11-30-a1660-bills-after-emergency-switch-design.md#the-owners-answers) (30 Nov), [collection §5](../specs/2026-12-22-online-ordering-design.md#5-collection) (22 Dec). No collection-specific question drawing. Keep main’s two steps under the 7 Dec rule.

## Pieces used

- `screens/find-bill-sheets.ts` · `findBillStrip`, `findBillSheetRow`, `billLines`, `formatMoney`. `state/counter-paid-settlement.ts` · `orderLabelFor`.
- `widgets/copied-bill-dialog.ts` · `wt-step-sheet`, `wt-button`, `wt-input`, `formMessage`, invoice number or **Not known**.

## One PR · fix/j-a2334-copied-collection

- [ ] **Server** · In `online-payment.test.ts` add “Not paid lets the guest pay once” and “Paid closes without another sale”. With `scheduledOrder` and `leaveOpenBillsForStaffTx`, expect a missing list row and `working_order.not_open` on POST. Keep line 1189’s refusal because that fixture lacks the collection schedule used by the signed key (collection-key.ts:53–54). Assert one attributed answer, revision increase and row removal. Guest Pay stays blocked until `normal`, then starts once within time. Test a late Not paid separately. Pay stays refused and the expiry sweep releases the order. Paid saves the reference and abandons the copy without another payment, invoice or kitchen ticket. Check the guest state is expired in both closed cases when the collection view lands (43f0ae4cef, collection-view.ts:49–55).
- [ ] Share the condition in `copied-bill-mark.ts` for open, marked customer orders with a schedule, no party and no sale. Only these skip `requireOrderBillEditor` in `answerCopiedBill`. Keep both branches and transaction checks. Add `copiedCollectionRevision?: number` to both BillRow types for the zone-filtered Counter list on take-orders devices only. Test stale revision, denied access, pending checkout and continued refusal of detail reads, edits and cash.
- [ ] **Till** · In `till-app-find-bill.test.ts` add “Counter orders opens the copied collection question”. Watch `chooseBill` at revision zero miss the sheet. Test both answers, Back without writing and no basket or Pay.
- [ ] Redirect the row handler in `found-bill-opening.ts` (1,000 lines) through `found-bill-refresh.ts`. Unflagged rows keep `onFindBillOpen`. Extend `CopiedBillQuestion` in `state/copied-bill-question.ts` with a Find entry that passes the row’s id, label, revision and null edit into `#ask`. Reuse its session, abort, dialog and POST handling. Refresh the list on answer or stale reply without reading the basket. Use collection wording throughout both steps in five languages. Identify the order, refer to the SumUp payment and distinguish the optional old invoice number. Guides should give the Find path after restore and explain the deadline and kitchen outcome. Date the §7 pointer.
- [ ] Run named files red then green, serially, with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2 src/<file>`. Recheck copied bills, Find and guides. Inspect phone and wide in both themes. No new window, route, schema or checkout logic. Ask before exceeding 120 product lines. Lane L reviews money. After lane P passes, request owner landing.

## 24 December 2026 · Review corrections

The watcher cleared the corrections at 02:50 and the size at 02:55 in Lane J’s questions. These supersede the two closed states and the row shape above. Find passes the venue time zone and a copiedCollection object with revision, guest name, pickup time, payment deadline and dishes. The row opens the question through the till app. The kitchen warning stays above the scrolling list of dishes. The collection reader groups portions and choices using staff names for the till. After Paid the signed order read shows received and a fresh Pay reports paid. A late Not paid still expires.

At 03:10 the watcher cleared a single scrolling sheet with the warning pinned above the list and the day shown for pickup outside today.

At 04:34 the watcher requested conditional SumUp wording, a warning on a late answer, a second SumUp check in the guides and a fix under ten lines for a missing deadline. Only a copied collection without a confirmed opening time starts its ten minutes at Not paid, once the clock is confirmed. Record the late refund limit separately.

Land-check:
product: 65-290
tests: 100-310
files:
- docs/backlog/till.md
- apps/server/src/collection-key.ts
- apps/server/src/collection-view.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/online-payment.ts
- apps/till/src/widgets/order-preview.ts
- apps/till/src/screens/till-find-bill-screen.ts
- apps/server/src/copied-bill-mark.ts
- apps/server/src/copied-bill-answer.ts
- apps/server/src/find-bill-api.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/find-bill-types.ts
- apps/server/src/online-payment.test.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/screens/find-bill-sheets.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/state/copied-bill-question.ts
- apps/till/src/till-app.ts
- apps/till/src/widgets/copied-bill-dialog.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor.ts
- apps/till/src/i18n/strings/pay-gl.ts
- apps/till/src/till-app-find-bill.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/servers.md
- docs/superpowers/specs/2026-12-22-online-ordering-design.md
- docs/superpowers/plans/2026-12-24-j-a2334-copied-collection.md
