# Lane K · A2008 · Kitchen card controls and Undo

## Reuse search

Paths start in `apps/till/src/`, **box** in `apps/server/src/`, **editor** in `packages/venue-service/src/dashboard/`.

- `rg -n 'headingStage|dishesAt|bumpMode|advance-dishes' apps packages` found `state/kitchen-cards.ts`. Reuse its fired-dish selection and both events in `widgets/station-queue.ts`. Till and device send one item at a time until refusal, then reload (`screens/till-station-screen.ts:551–611`).
- `rg -n 'variant="bar"|advanceTicketItem|bumpGroupReady|bumpBillReady|releasePassItems|recallLine' apps packages` found the limits below. Reuse `widgets/served-toast.ts`’s bar pattern. Its action undoes serving. `screens/draft-undo.ts` holds unsaved edits.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) and [A2008](../specs/2026-12-11-a2008-kitchen-boards-design.md) §§3.6, 3.9, 4.2, 4.4–5. Owner decisions on 11 December 2026 cover Station k3/k5/k15, Undo k4, Pass k1/k6/k8/k9/k19 and the dish buttons. The watcher accepted redrawn k16 without a further showing. Follow DESIGN.md:1477–1480 for finished rows. A1913 landed in #5736.
- [Prep stations §3](../specs/2026-11-29-prep-stations-design.md) f1/f2, approved 29 November 2026. A2008 answer 12 removes **Done on the screen**.

## Pieces used

Keep heading, age and footer in `widgets/kitchen-card.ts`. Share one action there using `kitchenCardStyles` and `packages/ui-core/src/components/wt-button.ts`. Keep `widgets/{kitchen-board-parts,kitchen-allergy-block,refusal-box}.ts` for dishes, notes, warnings and refusals. Use `packages/ui/src/components/wt-toast.ts` directly for Undo.

## PR 1 · Visible Station and Pass buttons · under 3 h

Allow 250–310 production and 370–470 test lines. Run each named case first, see it fail on the old behaviour, then rerun each changed file with `pnpm --filter @waitron/<package> exec vitest run src/<file>`.

1. **Only buttons move dishes** in `widgets/station-queue.test.ts`. Remove heading and row taps in `widgets/{kitchen-card,station-queue}.ts`. Count grouped portions as one dish moving together. One row gets **Start** or **Ready** below. Several get row buttons plus **Start all** for fired Waiting dishes, otherwise **All ready** for those Preparing. Skip held and requested dishes. Keep finished-row **Undo** outside Ready. Ready cards get **Back to Preparing**. Keep Collect and Reprint. Flag temporary per-row Move beside Start for Lane P at 390.
2. **Both stored modes target the same portions** in `screens/till-station-screen.test.ts`. Check groups, mixed stages, joined bills and station scope on till and device. Extend Undo wrapping in `widgets/station-queue-styles.ts` (52 × 110 px minimum rows, 52 px Back). Retain focus, help and allergy checks in `widgets/station-queue.{a11y,help,allergy}.test.ts`.
3. Use the same 64 px action (outlined Start, teal Ready and Fire) in `widgets/pass-board.ts`. Keep `state/pass-view.ts` rules and `screens/till-pass-screen.ts` handlers. Check view-only, waiter-held and retry cases in `screens/till-pass-screen.{levers,fire}.test.ts`.
4. **Timings save without changing mode** in editor `{station-editor,prep-stations-screen}.test.ts`. Remove choice and summary in `{station-editor,station-editor-timings,strings}.ts` across locales. Run editor unsaved, save-state and a11y tests. Ignore the stored mode on Station. Keep storage and API because removing a column would require a venue reset for a display change (§4.4).

Update `i18n/{strings,strings.test,strings/kitchen,help-strings,help-strings.test}.ts`, box `guide/{en,es}/kitchen-service.md`, `docs/developers/{shared-pieces,design-system}.md` and the completed part of `docs/backlog.md`. Each visual PR needs `Design rule change:` and Lane P’s comparisons in both themes at 1512, 1024 and 390, including Extra large.

## Later PRs · production/test lines

- **Station Undo · 2½ h · 190/240.** Box `working-order-kitchen-service.ts:428–511` rejects Waiting. Test and allow only fired, outstanding Preparing → queued, clearing preparingAt and retaining queue time. Keep station checks in `device-api.ts` and `till-kitchen-counter-routes.ts`. Widen both `api/kitchen-api.ts` targets. The five seconds limit the screen offer only. Undo Back stamps Ready anew. Test the latest successful card step’s changed items, expiry, partial refusal and scroll stability in `screens/till-station-screen.test.ts`. Centre the 60 px toast bar 26 px above the bottom with duration zero and a screen timer.
- **Move · 2 h · 120/150.** One permitted Waiting-card **Move…** opens `widgets/station-choice-dialog.ts`. Box `station-move.ts:334–354` accepts one bill. Propose one request per bill in turn, stopping on refusal and refreshing.
- **Pass Undo · owner decision through watcher before build.** §3.6 includes Ready and Fire. Box `order-group-readiness.ts` and `working-order-kitchen-service.ts:341–378` can skip Preparing and reach hidden stations. Restoring prior steps needs a Pass-authorised reversal (2½ h, 230/260). Fire can queue paper and allergy notices (`pass-release.ts:122–181`). Settle what cooks and printers receive before sizing Fire.
