# A1911 Dashboard empty lists

Use the shared empty sentence in the alerts bell and Device home preview. People can read the same feedback and still use See all or change their search. Also adopt the shared sentence in the till lists from the [first cut](2026-12-07-e-a1911-shared-read-states-and-title-rows.md) (#5491) where it fits. The watcher reviewed the scope at 18:08 on 7 Dec and cleared this wider cut after #5497 was pushed.

## Current design

- [Nothing here](../../../DESIGN.md#nothing-here) follows [one-of-each Round 2 decision 3](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799). The owner approved `option-E.png` A on 2 Dec 2026. Use one muted body-size sentence centred in the existing frame.
- Device home uses `menu-editor-mock-10.png` and `-11.png` and the [tab and tiles decisions](../specs/2026-11-24-device-home-page-design.md#decisions), approved 24 Nov. The alerts bell uses current main under the owner's 7 Dec rule for [undrawn screens](../../../DESIGN.md#screens-with-no-approved-drawing).
- The Printers [Print agents spec](../specs/2026-12-01-printers-page-design.md#print-agents-p5) and `p5` were approved 1 Dec. The Add agent waiting section puts a line between a heading and Scan, outside the list. Email's capture card exists only with messages, and its failure sentence sits directly in the failure section. Keep those three copies on their existing allowances and record the missing list frames in the PR.

- Till references from [Current drawings](../../../DESIGN.md#till) are the floor and join frames (26 Nov and 1 Dec), the floor zone sheet (1 Dec), table/bill sheets and the payment reader frame (26 Nov), and station navigation and notes (26 and 29 Nov). Use the till redesign §§6, 7, 9 and the two-layer floor menu spec. Held orders and the kitchen boards use their existing frames where there is no drawing. Round 2 decision 3 supplies the same empty sentence for all of them.

## Pieces used

- Import `emptyReadMessage` and `emptyReadMessageStyles` from `@waitron/ui/src/empty-read-message.js`. Use its status role and each list's localized text.
- The bell keeps the existing `wt-row-actions.ts` popup, `wt-count-badge.ts` and `wt-button.ts`. The preview keeps `wt-input.ts` for search and `menuGrid` from `packages/ui/src/menu-tiles.ts` for results. The components are in `packages/ui/src/components/`.

- On the till keep the existing list, queue and dialog bodies and controls. The empty sentence goes in the same position in held orders, station queue, station chooser, bill and table targets, spare and taken-off tables, readers, portions and joining. The Pass message stays in its board slot with its tested quiet behavior on a failed refresh. The station read failure stays with failed-load adoption.

## Steps

1. Start red. In `scripts/read-state-pieces.test.ts`, remove the adopted copies' allowances and count standalone paragraphs using their translation keys regardless of class. Keep the existing rules for other source. Count each paragraph once. Run `pnpm exec vitest run scripts/read-state-pieces.test.ts` and expect a copy for each adopted line. This catches new `.empty` paragraphs and alternate markup for these adopted messages. Other empty-word keys also name allergy summaries, units in use and other states beyond these lists.
2. In `apps/dashboard/src/widgets/alerts-bell.test.ts`, replace the empty selector with the popup's status and assert the translated no-alerts copy. In `apps/dashboard/src/widgets/device-home-preview.test.ts`, use the labelled results section's status to check the no-match copy. Keep the existing actions, alert errors, matching tiles and clearing-search assertions. Run both cases red with `pnpm --filter @waitron/dashboard exec vitest run` on those files. In `alerts-bell.ts` and `device-home-preview.ts` replace the empty paragraphs in place and drop their local `.empty` rules.
3. Assert the existing empty copy through its status role in the till's held orders, station queue and station screen, table-order screen, floor-zone menu, reader and portion pickers and join dialog suites. Keep the populated and failed-read assertions. After these fail, replace the local empty lines and their styles with the shared piece. Run the changed browser files and guard green and typecheck both apps. In a disposable checkout under `mktemp -d`, restore the old bell paragraph, changing its class to `muted`. The guard must name `alerts-bell.ts` with limit zero and one copy. Run the clean guard again.

Show before and after pictures of the bell popup and preview's no-match state at 390 px and desktop, in English and Spanish, light and dark. Keep the shared spacing and send the pictures to Lane P, then to the owner for the landing decision. Record any difference from till search in the PR. Use `Design rule change: none` and update A1799 adoption in `docs/backlog.md`. Package title rows and failed-load feedback stay in their own cuts.

Estimate 100 product and 75 test lines changed, including deletions. Allow three hours from cut start to open PR, excluding time waiting for clearance.
