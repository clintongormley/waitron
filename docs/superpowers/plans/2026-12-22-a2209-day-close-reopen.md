# A2209 · Day close and reopening an overpaid bill (#6787)

## Reuse search

`rg` across `apps/server`, `apps/till`, `packages/db` and `docs` found `issueBillAtClose`, `billHasUnsent`, `unsentDishLines`, `reopenBill`, `reopenedBillMoney`, `settleReopenedBill` and `closeReopenedBill`. Extend these. Keep the existing payment, refund and correction records.

**Current design** · A2209 #6787 amendment, Lane F `questions.md`, 22 December 2026 17:04. Amend the [2 December design](../specs/2026-12-02-overpaid-bills-simpler-design.md) §§6, 11 and 13 with 22 December 2026 and the owner's two quotations. Retain `DESIGN.md:2385–2397`, 2 December frame 1-bill, 20 December Finish frame 1 and the [reopening design](../specs/2026-12-08-one-refund-window-design.md) §2.3.

**Pieces used** · `bill-money-notice.ts`, `find-tip-sheet.ts`, `wt-step-sheet`, `wt-form-actions`, existing payment rows, approval PIN and receipt delivery.

## Day close

Today an unpaid or partly paid table bill with sent dishes and an unsent draft issues for the sent dishes, leaving payment outstanding and the draft untouched. A draft alone is outside the close. An unfired order line blocks issuance. A nonzero bill paid exactly with a draft stays open, as does an overpaid one (`close-of-day.ts:118–149,217–249`).

- [ ] In `close-of-day.ts` reuse `order-drafts.ts`’s `discardBillDraft` for table drafts and check Counter lines separately. Cancel never-sent dishes on bills the close finishes, release their editor and record **Day close** as responsible. Price only sent dishes. Roll back cancellation if closing fails. No kitchen job. Preserve held kitchen courses, payment waits and existing eligibility. **Stop for watcher clearance** before extending this to draft-only, exactly paid or otherwise excluded bills. Agree attribution first. Draft events currently require a person (`order-events.ts:104`).

## Reopen and settle

- [ ] Keep the printed split refusal. Separate the undecided-money refusal in `split-after-print-money.ts` from in-place reopening. In `closed-bill-money.ts`, `reopened-bill-money.ts` and `bill-balance.ts`, count remaining held cash and card money once, after refunds. Show **Total €40.00 · Paid €50.00 · Overpaid €10.00**, Refund and Keep as tip. At €50 after removing the discount, show Paid €50, no excess. Close through `reopened-bill-settle.ts` and deliver one correction through `bill-reopen-close.ts`. At €45, retain €5 against its original payments on closing again. Update Find, alerts and refund limits together. Preserve yesterday’s takings.

- [ ] Keep payment and refund gates, revisions and earlier-day approval. Show “Waiting for the refund” or “Waiting for Keep as tip”. Use the same write transaction for the check and reopening and reject stale decisions.

**Blockers** · The till currently calls `splitAfterPrint` (`found-bill-reopen.ts:202`). Confirm who connects the till to in-place reopening. Issuance deletes pending discounts (`bill-discounts-crystallise.ts:453`). Check how to remove that discount without changing filed lines. Agree ownership with lane L before building either missing piece.

**Tests** · Red then green in `close-of-day.test.ts`, `bill-overpaid.test.ts`, `bill-reopen-settle.test.ts`, `bill-refunds.card.test.ts`, `cash-up-tender-refunds.test.ts` and `till-find-bill-screen.test.ts`. Cover unpaid, exact, excess, empty, mixed payments, partial use, repeat close, both pending decisions and two tills. Update all five `table-service.md` guides.

```text
Land-check:
product: 550-850
tests: 450-700
files:
- apps/server/src/*
- apps/till/src/*
- packages/db/*
- packages/reporting/src/cash-up*
- scripts/migration-baseline-epoch.json
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md
- docs/superpowers/plans/2026-12-22-a2209-day-close-reopen.md
```

Estimate excludes any extra till or discount work pending that decision. Watcher clearance first, fiscal review and owner landing. A2257 follows.
