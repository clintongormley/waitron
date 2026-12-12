# A1912 shared refusal on the Purchases list

When a live update closes a refused delete question, staff see the same sentence at the top of the purchase cards. They can close it or carry on with another purchase. This is the Purchases list work named in [the editor plan](2026-12-12-a1912-editor-field-messages.md) and the A1912 backlog. Saving, deleting and wording keep their existing rules. The failed-load panel belongs to A1915. Other Dashboard forms, Setup and Till stay in their own cuts.

## Current design

- Purchases has no screen drawing in [Current drawings](../../../DESIGN.md#current-drawings). The cards and delete question on main govern under the [7 December fallback](../../../DESIGN.md#screens-with-no-approved-drawing). For the refusal, apply the existing owner-approved [floating-panel drawing and decisions](2026-12-08-a1912-floating-refusals.md#current-design), from 8 December and reaffirmed on 10 December, and [Refusal line](../../../DESIGN.md#refusal-line). The delete question keeps the existing 5 and 6 December form feedback.

## Pieces used

- Keep `widgets/title-row.ts`, `widgets/purchase-list.ts` and `widgets/purchase-form.ts`, with their current date and money output, `wt-card`, `wt-button` and empty state. Keep `widgets/first-list-read.ts` for loading and the existing read message until A1915.
- Keep `wt-delete-dialog` and its `wt-form-actions` refusal while the question is open. Reuse `packages/ui/src/list-refusal-actions.ts` and its floating `wt-banner` at the cards' boundary just after the heading, including when the last card vanished. The shared sticky wrapper positions the panel over the cards. Add, Edit, Delete and Close clear the list refusal through the controller. No new shared piece or format.

## Build and verification

1. In `apps/dashboard/src/screens/purchases-screen.test.ts`, extend the existing refused-delete-after-renumbering case first. Wait for the dialog to close, then require the localized refusal in the shared floating panel, over the top of the list without moving the first card. A later successful list read leaves the panel visible. Close clears it. Cover the empty-state boundary by following the same flow when the live list loses its last invoice. Run the new assertions against the current renderer and record the expected failure. Keep the tests for an open delete question and recovering reads.
2. In `apps/dashboard/src/screens/purchases-screen.ts`, give the failed read and the action separate state. The live update's existing delete-question check passes its refusal to `ListRefusalActions` when it closes the question. A read may clear only its own error and never replace the visible action refusal. Keep one visible list message at a time, the existing localized read alert and the existing form and delete semantics. Mount the shared wrapper before the cards or empty state. Preserve the delete dialog's focus behaviour.
3. Run `pnpm --filter @waitron/dashboard exec vitest run src/screens/purchases-screen.test.ts src/screens/purchases-screen.a11y.test.ts src/screens/purchases-screen.unsaved.test.ts` and `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. The counted local rule still serves the failed read, so its allowance stays. Inspect before and after pictures of the open delete question and the resulting list, with and without a remaining card, at 390 and 1440 px, English and Spanish, light and dark. Send the pairs to Lane P and follow the watcher's landing clearance. Record `Design rule change: none`. Update `docs/backlog.md` to leave the read panel under A1915 and remove the finished Purchases action from A1912.

Estimate 45–75 changed product lines and 35–65 test lines. Use the existing browser fixtures and the normal finish-branch checks. Allow three hours to open the PR once the watcher clears the plan.
