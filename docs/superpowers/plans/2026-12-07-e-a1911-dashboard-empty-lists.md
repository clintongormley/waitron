# A1911 Dashboard empty lists

Finish the four dashboard candidates named in the [first cut](2026-12-07-e-a1911-shared-read-states-and-title-rows.md) (#5491). People see the shared empty sentence in the same place and can still use the same controls. The guard catches a return to the old markup.

## Current design

- [Nothing here](../../../DESIGN.md#nothing-here) follows [one-of-each Round 2 decision 3](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799). The owner approved `option-E.png` A on 2 Dec 2026. Use one muted body-size sentence centred in the existing frame.
- [Current drawings](../../../DESIGN.md#current-drawings) gives `p5` and the [Print agents spec](../specs/2026-12-01-printers-page-design.md#print-agents-p5), approved 1 Dec. The Add agent window's pending section, Email and the alerts bell use current main under the owner's 7 Dec rule for undrawn screens. Device home uses `menu-editor-mock-10.png` and `-11.png` and the [tab and tiles decisions](../specs/2026-11-24-device-home-page-design.md#decisions), approved 24 Nov.

## Pieces used

- Import `emptyReadMessage` and `emptyReadMessageStyles` from `@waitron/ui/src/empty-read-message.js`. Use its status role and each list's localized text.
- Keep the frames and controls already in use. In `packages/ui/src/components/`, these are `wt-modal.ts` and `wt-form-actions.ts` for Add agent, `wt-button.ts` for the actions, `wt-notice.ts` for Email feedback, `wt-row-actions.ts` and `wt-count-badge.ts` for the alert panel, and `wt-input.ts` for preview search. The preview results use `menuGrid` from `packages/ui/src/menu-tiles.ts`. Email's existing date format stays with `apps/dashboard/src/date-utils.ts`.

## Steps

1. Start red. Remove the four file allowances from `scripts/read-state-pieces.test.ts`. Run `pnpm exec vitest run scripts/read-state-pieces.test.ts` and expect the four paths with counts of one each, except Email with two. In the corresponding browser suites below, assert the localized empty text in a `status` scoped to its existing container. Run the new assertions against the old markup and watch them fail. Keep the existing behavioural assertions.
2. Replace the five paragraphs and remove their local empty styles. Use these source and test pairs under `apps/dashboard/src/`.

   - `screens/printers-screen.ts` and `screens/printers-screen.test.ts`. The headed `[data-test=join-panel]` in Add agent already holds the pending list. Move the empty sentence there and keep Scan, pairing, refusal and request actions.
   - `screens/email-screen.ts` and `screens/email-screen.test.ts`. Use the page's local capture area below Refresh and the headed failure section for a successful empty feed. Scope `.message` rules to `article.message` to keep its card styling off the helper. Keep the no-access, feed-off, failed-read and populated cases, including Refresh, retry and resume.
   - `widgets/alerts-bell.ts` and `widgets/alerts-bell.test.ts`. The existing `wt-row-actions` panel holds the sentence. Check the empty status and the independently rendered alert together, with See all still available.
   - `widgets/device-home-preview.ts` and `widgets/device-home-preview.test.ts`. The labelled results section already sits inside the preview frame. Check no match there and preserve the matching tiles and clear-search assertions.

3. Rerun the guard and the four browser files with `pnpm --filter @waitron/dashboard exec vitest run` for the browser files. Run `pnpm --filter @waitron/dashboard typecheck`. In an owned disposable worktree with the candidate guard and sources, replace one Email helper call with its old paragraph. Confirm the guard names `apps/dashboard/src/screens/email-screen.ts` with limit zero and one copy, then verify the untouched candidate guard passes.

## Finish line

The cut has three hours from start to open PR, excluding time waiting for clearance. Open the PR with `Design rule change: none`. Show Lane P and the owner before and after pictures of the Printers modal and Email with both empty states at 390 px and desktop, in light and dark, English and Spanish, before landing. If a frame needs a change beyond the shared sentence, keep its allowance and record why in the PR. Update only A1799 adoption in `docs/backlog.md`. Loading, failed-load feedback, the landed title work and the rest of the scan are outside this cut. Lane P owns the design rulebook and catalogue.

Estimate 30–45 product lines and 30–50 test lines changed. Build after Claude reviews the plan and the watcher clears it.
