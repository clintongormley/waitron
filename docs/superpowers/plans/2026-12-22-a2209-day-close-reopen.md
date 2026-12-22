# A2209 · Day close and reopening an overpaid bill (#6787)

## Reuse search

`rg` in apps, packages and docs found two ways to reopen. The till’s `found-bill-reopen.ts:202` calls `splitAfterPrint`. It restores removable discounts but requires a placed bill and credits the whole invoice (`working-order-counter.ts:381`, `split-after-print.ts:142,571`). Use the in-place routes (`bill-reopen-api.ts:51,88`) for settled bills. Keep the split unchanged.

**Current design** · Lane F questions, 22 Dec 2026 17:04. Owner “no, dishes that were never sent get cancelled” and “no, it's fine to open it. it doesn't change what has been paid. maybe the waiter wants to remove an incorrect discount which will use the overpaid amount up”. Amend [§§6, 11 and 13](../specs/2026-12-02-overpaid-bills-simpler-design.md) with both quotes and date. Reuse 2 Dec 1-bill, 20 Dec Finish and [8 Dec §2.3](../specs/2026-12-08-one-refund-window-design.md).

**Pieces used** · `find-tip-sheet.ts`, `bill-money-notice.ts`, `wt-step-sheet.ts`, `wt-button.ts` busy state, `wt-form-actions.ts`, existing PIN, discount removal and delivery.

## Proposed scope for the watcher

- [ ] **Day close.** An unpaid table’s sent dishes get invoiced and its draft survives today (`close-without-paying-api.test.ts:2487`). In `close-of-day.ts` discard that basket without kitchen work after pricing succeeds, also on overpaid bills including paid baskets with no sent lines before empty settlement. Keep drafts on every refusal or failed close. Adapt `order-drafts.ts` to release the editor and record Day close, proposing a null actor only for this marked discard in `order-events.ts:102`. No new eligibility. Draft alone without money, exactly paid nonzero bills and unfired Counter or held lines currently stay out (`close-of-day.ts:120–138,217–243`). **Stop for scope and attribution decisions.**
- [ ] **Reopen.** Agree the till connection and discount work with the watcher first. Include both before shipping. From Find, reopen in place with earlier-day approval. Reuse `giveDiscountsAgain`’s allocation logic to offer Remove for a written discount on the editable bill only. Keep the filed sale unchanged. Separate the split refusal in `split-after-print-money.ts`. Preserve payment and refund waits and show which action is pending. Recheck under the write lock so two tills cannot spend the same excess.
- [ ] **Count remaining cash and card money once** after refunds in `reopened-bill-money.ts` and `bill-balance.ts`. Show Total €40, Paid €50, Overpaid €10 with Refund and Keep. Remove the €10 discount and settle at €50 with one delivered correction through `reopened-bill-settle.ts`. At €45 show €5 over until printed or emailed. On closing, Find, alerts and refunds must offer only that €5. Preserve prior takings. Automatic day close of reopened bills stays separate (`close-of-day.ts:289`).

**Checks** · Red then green for these cases in close-without-paying-api, bill-overpaid, bill-reopen-settle, bill-refunds.card, cash-up-tender-refunds and till-app-find-bill tests. Include both pending decisions, stale Keep and two tills. Update all five table-service guides. Two fiscal reviews, unchanged golden checks, Lane P and owner landing.

Estimate for this amendment including the till and Remove, subject to the watcher’s split.

Land-check:
product: 700-1100
tests: 500-850
files:
- apps/server/src/*
- apps/till/src/*
- packages/db/*
- packages/reporting/src/cash-up*
- scripts/migration-baseline-epoch.json
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md
- docs/superpowers/plans/2026-12-22-a2209-day-close-reopen.md
