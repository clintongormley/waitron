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

1. In `widgets/station-queue.ts`, remove heading and row taps and all reads of `bumpMode`. One dish gets **Start** or **Ready** below. Several get row buttons plus **Start all** for fired Waiting dishes, otherwise **All ready** for those Preparing. Keep finished-row **Undo** outside Ready, **Back to Preparing** on Ready, Collect and Reprint. Test each button’s selection in `widgets/station-queue.test.ts` with grouped portions moving together, mixed stages, joined bills and held or requested dishes skipped. Retain focus, help and allergy checks in `widgets/station-queue.{a11y,help,allergy}.test.ts`.
2. Replace per-dish Move with one permitted **Move…** per Waiting card (k16). Open `widgets/station-choice-dialog.ts` once. Box `station-move.ts:334–354` accepts one bill. Extract the send from `screens/till-station-screen.ts` into `screens/station-card-move.ts`, keeping the till edit check per bill and the device route. Send one request per bill in turn. On refusal stop and reload the board. Earlier bills may have moved. In `screens/till-station-screen.test.ts` convert existing heading and whole-ticket cases to button presses on till and kitchen display. Check request order and refusal there.
3. Draw the shared action in `widgets/kitchen-card.ts` for Station and `widgets/pass-board.ts`. Extend Undo wrapping in `widgets/station-queue-styles.ts`. Keep `state/pass-view.ts` rules and `screens/till-pass-screen.ts` handlers. Change only button lookups in `screens/till-pass-screen.{levers,fire}.test.ts`.
4. **Timings save without changing mode** in editor `{station-editor,prep-stations-screen}.test.ts`. Remove choice and summary in `{station-editor,station-editor-timings,strings}.ts` across locales. Run editor unsaved, save-state and a11y tests. Ignore the stored mode on Station. Keep storage and API to avoid a migration and the campaign’s venue reset for a display change (§4.4).

Design rule change: Put each dish’s Start or Ready in Undo’s slot (52 × 110 px minimum). Remove “even on a Whole ticket card” from DESIGN.md:1476.

Design rule change: Both boards use one 64 px card button, outlined for Start and teal for Ready and Fire.

Design rule change: Back to Preparing is 52 px high.

Update `i18n/{strings,strings.test,strings/kitchen,help-strings,help-strings.test}.ts`, box `guide/{en,es}/kitchen-service.md`, `docs/developers/{shared-pieces,design-system}.md` and the completed part of `docs/backlog.md`. Each visual PR needs `Design rule change:` and Lane P’s comparisons in both themes at 1512, 1024 and 390, including Extra large.

## Later PRs · production/test lines

- **Station Undo · 2½ h · 190/240.** Box `working-order-kitchen-service.ts:428–511` rejects Waiting. Test and allow only fired, outstanding Preparing → queued, clearing preparingAt and retaining queue time. Keep station checks in `device-api.ts` and `till-kitchen-counter-routes.ts`. Widen both `api/kitchen-api.ts` targets. The five seconds limit the screen offer only. Undo Back stamps Ready anew. Test the latest successful card step’s changed items, expiry, partial refusal and scroll stability in `screens/till-station-screen.test.ts`. Centre the 60 px toast bar 26 px above the bottom with duration zero and a timer in `screens/station-undo.ts`.
- **Pass Undo · owner decision through watcher before build.** §3.6 includes Ready and Fire. Box `order-group-readiness.ts` and `working-order-kitchen-service.ts:341–378` can skip Preparing and reach hidden stations. Restoring prior steps needs a Pass-authorised reversal (2½ h, 230/260). Fire can queue paper and allergy notices (`pass-release.ts:122–181`). Settle what cooks and printers receive before sizing Fire.
