# O10c · Paid after a later card result and at Counter

After paying for selected dishes, staff see what was paid and what remains when a phone reads a
later card approval, a till gets approval through **Check again**, or Counter confirms payment.
Use [the O10c split](2026-12-02-e-o10-items.md#o10c--paid-after-a-later-card-result-and-at-counter)
and [the design §§7.6–7.11](../specs/2026-11-26-till-handheld-redesign-design.md#76-at-the-reader).
Build on O10b (#5045). Keep O11’s options and O16’s guest tip screen in their own slices.

1. **Table.** Extend the pending and slip cases in `apps/till/src/till-app-pay-for-items.test.ts`
   first. A phone still reads the paid bill while pending. A settled approval opens Items Paid with
   the right dishes, tip, remaining bill and actions. Its slip uses the paid bill and payment IDs.
   Cover **Check again** on the till using the original submission ID and the same Paid view.
   Keep the existing decline and already-moved-on cases asserting their current outcomes.
   In `till-app.ts` use `#onPendingEnded` and the existing `#onBillPaid` replay path. Capture paid
   dishes before the pending answer clears the selection. Put the late ticket read and Items data in
   `state/items-paid.ts`. Reuse `#showPaidTicket` only while the same Pay visit still shows that payment.
   Retry a failed ticket read through the existing poll. Use the Pay window’s current source bill
   after a printed bill reopens. Preserve the existing late approval’s owed-receipt request and
   O10b’s receipt step on close, with one original queued for the paid bill.
2. **Counter and dish rows.** Extend the sent Items case in
   `apps/till/src/till-app-counter-payment-window.test.ts` to assert **Dishes paid** and **Still on
   this order**, their amounts and rows, and Waiting’s two updated entries. Keep the existing basket,
   change, slip and receipt checks. Render the shared `widgets/items-paid.ts` content in
   `widgets/bill-pay-dialog.ts` from the confirmed payment and refreshed source lines. For both views
   group the paid and remaining rows with the picker’s `portionGroups` and `portionKey`, summing
   remaining row prices in decimal money. Assert one row for two identical portions and separate rows
   for distinct keys. Localize the two Counter labels in `i18n/strings.ts`.
3. **Source read.** Compare the fresh `PartyBill` and `BillBalance` for the same source, including
   a reopened bill, a settled source with another bill owing and an outstanding card reservation.
   In `state/paid-settlement.ts`, use the party list’s amount and keep the open-lines read only if
   the figures and source identity agree across those cases. Keep the existing Retry behaviour if a
   read fails. Otherwise keep the balance read and record the reason in the PR.

Run the named browser cases red before edits, then both files, Paid accessibility, Till types, the
size and guide guards, Server Items cases, and the unchanged fiscal and published-menu gates. Update
both table-service guides, `design-system.md` and the O10c dependency in `docs/backlog/menu.md`.
Compare `bb` 3 and `k` 4 from the HTML frames at 390 px and till width, in both languages and themes.
Lane P reviews the pictures before the owner sees them. Use two Claude run-it reviews. Keep both
payment files within their caps and keep `till-app.ts` at or below its starting line count. Budget
180 added product lines and 160 added test lines, plus the guide and backlog edits. The box’s payment,
receipt, and filing paths stay in scope only as regression checks.
