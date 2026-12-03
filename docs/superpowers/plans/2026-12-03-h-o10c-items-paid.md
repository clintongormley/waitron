# O10c · Paid after a later card result and at Counter

After paying for selected dishes, staff see what was paid and what remains when a phone reads a
later card approval, a till gets approval through **Check again**, or Counter confirms payment.
Follow [the O10c split](2026-12-02-e-o10-items.md#o10c--paid-after-a-later-card-result-and-at-counter)
and [the design §§7.6–7.11](../specs/2026-11-26-till-handheld-redesign-design.md#76-at-the-reader).
Build on O10b (#5045). O11 adds options and O16 adds the guest tip screen. The watcher cleared
this slice at 19:03 on 3 December. This does not change how a receipt or invoice is issued or
filed; the print request only moves to Close, as in O10b; lane H lands it after the Counter wording
decision.

1. **Table.** In `apps/till/src/till-app-pay-for-items.test.ts`, cover a pending phone card whose
   approval arrives after the printed source reopens, and **Check again** after a lost reply using
   the original submission ID. Start with the visible Paid and paid-bill slip assertions. Keep
   pending, decline and moved-on outcomes covered. In `till-app.ts`, widen `#onPendingEnded`’s
   settled-ticket branch to table Items, read the ticket from `reread.billId`, and use the Pay
   window’s current bill as its source. Use `state/items-paid.ts` for the late ticket and context
   read, with the existing pending retry and same-window check after the await. Capture selected
   dishes before the send clears or refreshes the source lines. Keep them with the existing
   retained submission or pending entry in `state/till-app-types.ts`, where replay needs them, including Counter’s immediate answer before it clears the selection.
   Reuse `#onBillPaid` for **Check again** and change it only if the replay check fails.
2. **Receipt choice.** When the late approval opens table Items Paid, use O10b’s receipt step on
   Close so staff can email first. Keep the current owed-print request when Pay has moved on or
   Counter stays open. Run the pending read to completion, then check the receipt requests before
   and after Close. Deliberately restore the early request once and record the failing assertion.
   The existing receipt route supports one original.
3. **Counter and grouping.** Extend the sent Items case in
   `apps/till/src/till-app-counter-payment-window.test.ts` to assert **Dishes paid** and **Still on
   this order**, their figures and Waiting’s two updated entries. An approval arriving later on a
   Counter phone uses the same content. Add it through `widgets/payment-taken.ts` in the existing
   Pay panel and reuse `widgets/items-paid.ts` for the content. Keep the basket, change, slip and
   receipt behaviour. Share read-only portion grouping with `widgets/items-pay.ts`, using the
   picker’s `portionKey` via `portionGroups` and preserve it in `paidDishes`. Check shared grouping
   once in a widget test with identical and distinct keys and exact decimal row totals. The table
   and Counter browser cases check their own labels and figures. Localize Counter’s labels in
   `i18n/strings.ts`.

**Changed test checks.** The two handheld approval cases now assert Items Paid in place of the old
Pay confirmation. Keep the pending paid-bill read and slip IDs. Assert the owed request after Close.
Keep the source balance read. The party list leaves pending card amounts in `outstanding`
(`apps/server/src/parties.test.ts:1561`), while the balance read subtracts them
(`apps/server/src/bill-payments.card.test.ts:153`). Both existing cases passed on the base.

Run the named browser cases red before edits, then both files, Paid accessibility, Till types, the
size and guide guards, Server Items cases, and the unchanged fiscal and published-menu gates. Update
both table-service guides, `design-system.md` and the O10c dependency in `docs/backlog/menu.md`.
Compare `bb` 3 and `k` 4 from the HTML frames at 390 px and till width, in both languages and themes.
Compare the Counter pictures, get Lane P’s read and post READY FOR THE OWNER with the pictures
and wording decision before landing. Use two Claude run-it reviews. Keep both file caps. Move the
late ticket fetch and its failure handling, and the construction of the settled Pay panel outcome,
from `till-app.ts` into `state/items-paid.ts`. Budget 110 product
and 130 test lines for O10c, plus about 20 product and 5 test lines for shared grouping. Payment,
receipt issuance and filing on the box are covered by existing tests.
