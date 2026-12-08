# Move Counter Tender Pay’s card flow together

**Lane F · SPLIT-TILL-APP-REST · PR 37 · Plan for approval**

The owner asked for smaller till files after the redesign. Lane F’s 8 December `questions.md` notes
set the selection rules at 06:19 and 08:00, keep Card and Retry in Pay for PR 36 at 08:14, and put
the next split after #5520’s Floor fixes at 11:50. Claude reviews the plan before watcher clearance.
[Backlog](../../backlog.md#the-till-devices-and-table-service) · [Till detail](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

- [ ] In `apps/till/src/widgets/`, mechanically move the connected and separate-machine card flow
  from `tender-pay.ts` to `tender-pay-card.ts` as `TenderPayCard`. Move card buttons, shared tip and
  keypad logic, manual restore and confirmation, reader picker and simulator choice, collecting and
  Stop, outcome and Retry, with their actions and attempt state. Reuse `tipEntry`, `outsideCardFields`,
  `outsideCardValues`, `till-reader-picker` and `readerStopControl`. Keep markup, strings, CSS, tax and
  charges as they are. Cash, Hold, weighing, the payment window and retained confirmation stay in Pay.
  [Current Payment drawings](../../../DESIGN.md#till), frames `ba`–`bd` and till redesign §7.9–7.11,
  were approved on 26 November. The moved templates keep their existing `wt-button`, `wt-input`,
  `wt-segmented-control`, amount formatting and status announcements. [Shared pieces](../../developers/shared-pieces.md)
- [ ] Pass one stable `TenderPayCardOptions` object directly to `TenderPayCard`. Keep Lit properties
  and reactive fields on Pay, with live access to view, reference, machine details, tip, simulator
  choice, chosen reader and picker visibility. Pay owns store/resize hooks, the leave coordinator,
  shared entry scope, Cancel, owed reads and `check-before-tender`. Pass callbacks to those shared
  actions, draft changes and tender-event selection. Preserve the card extras scope’s host, restore,
  reset and disconnect behavior. In `willUpdate`, delegate card outcome/attempt and per-order tip
  updates after owed invalidation and before weighing/draft/Cash sync. Render the picker after Hold
  and before dish options. Compare moved bodies and bindings, including Retry’s live view/order
  checks and `cardRetryDetail ?? lastCollectDetail`. Preserve host events and `restoreManualCard`.
- [ ] Keep every assertion. Before and after the move, run from `apps/till`:
  `pnpm exec vitest run src/widgets/tender-pay src/widgets/reader-picker.test.ts src/screens/till-counter-screen.test.ts src/till-app-counter-payment-window.test.ts --reporter=default --maxWorkers=2`.
  Retain the exact manual `confirm-payment` body (amount, trimmed reference, provider and machine),
  `collect-order`’s amount and `owed`, manual `addedTip`, picker and Retry `readerId: "r2"`, and
  `collect-card`’s tip of `"0.30"`. In a disposable candidate worktree with a frozen install, drop
  Retry’s second order-ID check inside the question’s answer callback. Run `tender-pay.test.ts` with
  `-t 'Retry collects nothing when the answer comes after the pay card moved to another declined order'`.
  Expect one unexpected `collect-card` call. Restore the check and rerun for zero. Keep the
  Cancel-during-question and timeout Retry cases.
- [ ] Aim for about 1,000 diff lines in three hours. The supplied inventory (19 open PRs, 134 unmerged
  refs, translations excluded) leaves only Tender Pay available above 1,000 lines. Till app, Table
  Order, Floor and Bill Pay are active. If smaller, cite that inventory and stop at the flow boundary.
  Report measured before/after counts for every file. Estimate Pay 1,419 → ~980, card module 0 → ~540,
  `scripts/product-file-size-limits.json` 62 → 61, `docs/backlog.md` 1,596 → ~1,597,
  `docs/backlog/till.md` 2,213 → ~2,215, and this plan 0 → final. Test and support churn is zero.
  Limit net product growth to half Pay’s measured reduction. Remove Pay’s 1,477 cap at 1,000 lines
  or below, otherwise subtract the reduction to preserve 58 lines of headroom. Record completion in
  both backlog entries and the measured size and cap in Till detail. Stage the new module and run
  `pnpm exec vitest run scripts/product-file-size.test.ts` and `pnpm --filter @waitron/till typecheck`.
  Use two Claude run-it reads for the delayed payment callbacks, then the normal push hook and current-head CI.
