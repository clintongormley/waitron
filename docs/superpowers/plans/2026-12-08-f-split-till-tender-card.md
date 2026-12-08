# Move Counter Tender Pay’s card flow together

**Lane F · SPLIT-TILL-APP-REST · PR 37 · Plan for approval**

The owner asked for smaller Till files after the redesign. Lane F’s 8 December `questions.md` notes
set the selection rules at 06:19 and 08:00 and put this split after #5520’s Floor fixes at 11:50.
The 08:14 decision kept Card and Retry with Pay for PR 36’s weighing move. This cut awaits watcher
clearance. [Backlog](../../backlog.md#the-till-devices-and-table-service) · [Till detail](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

- [ ] Move the connected and separate-machine card views and actions from `tender-pay.ts` to
  `tender-pay-card.ts` in `apps/till/src/widgets/`. Include card buttons, tip and keypad, reader
  picker, simulator, manual confirmation, collecting and Stop, outcomes, and Retry. Cash, Hold,
  weighing, the payment window and retained confirmation stay in Pay. Keep the existing markup,
  wording, styles, and event bodies. Current Payment drawings are `ba`–`bd` and till redesign
  §7.9–7.11, approved 26 November. Reuse the same buttons, fields, amount formatting and live
  status, `tipEntry`, `outsideCardFields`, `till-reader-picker` and `readerStopControl`.
  [Current drawings](../../../DESIGN.md#till) · [Shared pieces](../../developers/shared-pieces.md)
- [ ] Give the plain `TenderPayCard` class one stable options object with `host: TillTenderPay` for
  live public reads and event dispatch, getters/setters only for private state used from both files,
  and callbacks for shared Pay actions. It renders in Pay’s existing shadow root. Move the last
  connected collection detail and outcome’s order identity together with their actions. Pay keeps
  its reactive fields, `#tipTyped`, `#resetTip`, `restoreManualCard` and the exported event/reader
  types (type-only imports in the new module). Both draft scopes stay registered and disposed in
  their current Pay hooks, including extras after entry in `#syncScopes`. Card collection uses
  Pay’s extras cleanup, preserving its current order and scope id. Pay keeps `willUpdate` ordering,
  owed reads, `check-before-tender`, Cancel, event selection, and the collecting and picker render
  positions. Keep the original shadow-root focus calls and lifecycle hooks.
- [ ] Compare the moved bodies with `git diff --color-moved=zebra --color-moved-ws=ignore-all-space`.
  Check that `onCardTap`, `retryCard`, `startCard` and `confirmCard` differ only in accessing the host
  and its callbacks. Inside the callbacks, keep the current order and view checks and fresh reads
  of provider, tip, reader, simulator and retry detail where they run today. Capture the outcome’s
  order id at render time. Read the refusal and timeout before asking. Build the manual event body
  before resetting tip.
- [ ] Keep all assertions. Before and after, run `pnpm --filter @waitron/till exec vitest run
  src/widgets/tender-pay src/widgets/reader-picker.test.ts src/screens/till-counter-screen.test.ts
  src/till-app-counter-payment-window.test.ts --reporter=default --maxWorkers=2`. Also run
  `src/till-app-fingerprint-refusal.test.ts` and `src/till-app-menu-refresh.test.ts` with
  `-t 'manual tip details after'`. These checks cover separate-machine fields, owed, tip, reader
  identity, timeout and Retry. In a disposable candidate under `mktemp -d` with a frozen install,
  drop the second order-id check in Retry’s answer callback. The existing “Retry collects nothing
  when the answer comes after the pay card moved to another declined order” case must see one
  unexpected collection. Restore the check and rerun for zero.
- [ ] Target about 1,000 diff lines within three hours. Tender Pay is the only untouched product file
  above 1,000 in the PR and branch inventory. Expect Pay 1,419 → ~1,015 and Card 0 → ~540, zero test
  and support changes, plus this plan and short updates to both backlog entries. Measure every file.
  Limit total product growth to half Pay’s reduction. Reduce its 1,477 cap by the measured shrink
  or remove the entry at 1,000 lines or below. Stage the new file and run
  `pnpm exec vitest run scripts/product-file-size.test.ts` and `pnpm --filter @waitron/till typecheck`.
  Run both Claude run-it reads for the delayed payment callbacks, the normal push hook and current-head CI.
