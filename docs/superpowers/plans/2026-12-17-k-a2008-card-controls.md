# Lane K · A2008 · Kitchen card controls and Undo

## Reuse search

Paths start in `apps/till/src/`, **box** in `apps/server/src/`, **editor** in `packages/venue-service/src/dashboard/`.

- `rg -n 'headingStage|dishesAt|bumpMode|advance-dishes' apps packages` found `state/kitchen-cards.ts`. Reuse its fired-dish selection and both events in `widgets/station-queue.ts`. Till and device send one item at a time until refusal, then reload (`screens/till-station-screen.ts:551–611`).
- `rg -n 'variant="bar"|advanceTicketItem|bumpGroupReady|bumpBillReady|releasePassItems|recallLine' apps packages` found the limits below. Reuse `widgets/served-toast.ts`’s bar pattern. Its action undoes serving. `screens/draft-undo.ts` holds unsaved edits.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [A2008](../specs/2026-12-11-a2008-kitchen-boards-design.md) §§3.6, 3.9, 4.2, 4.4–5. Owner approved Station k3/k5/k15/k16, Undo k4 and Pass k1/k6/k8/k9/k19 on 11 December 2026. Keep 12 December’s dish Undo layout.
- [Prep stations §3](../specs/2026-11-29-prep-stations-design.md) f1/f2, approved 29 November 2026. A2008 answer 12 supersedes **Done on the screen**.

## Pieces used

- Keep `widgets/kitchen-card.ts` for heading, age and footer, `widgets/kitchen-board-parts.ts` for dishes and notes, `widgets/kitchen-allergy-block.ts` for warnings and `widgets/refusal-box.ts` for refusals.
- Use `packages/ui-core/src/components/wt-button.ts` and `packages/ui/src/components/{wt-disclosure,wt-toast}.ts`.

## PR 1 · Cook one dish or the whole card on every Station · 2½ h

Allow 180–240 production and 280–380 test lines. Run each named case first, see it fail on the old behaviour, then rerun each changed file with `pnpm --filter @waitron/<package> exec vitest run src/<file>`.

1. **Only buttons move dishes** in `widgets/station-queue.test.ts`. Remove heading and row taps in `widgets/{kitchen-card,station-queue}.ts`. One row gets **Start** or **Ready** below. Several get row buttons plus **Start all** for fired Waiting dishes, otherwise **All ready** for those Preparing. Skip held and requested dishes. Keep **Undo** on each finished row outside Ready. Ready cards get **Back to Preparing**. Preserve Move per row, Collect and Reprint.
2. **Both stored modes target the same portions** in `screens/till-station-screen.test.ts`. Check grouped rows, mixed stages, joined bills and station scope on till and device. Extend Undo’s wrapping in `widgets/station-queue-styles.ts` for outlined Start and teal Ready (64 px card, 52 × 110 px minimum row, 52 px Back). Retain focus, help and allergy checks in `widgets/station-queue.{a11y,help,allergy}.test.ts`.
3. **Timings save without changing mode** in editor `{station-editor,prep-stations-screen}.test.ts`. Remove the choice and summary words in `{station-editor,station-editor-timings,strings}.ts`. Leave storage and API unchanged.

Update `i18n/{strings,strings/kitchen,help-strings,help-strings.test}.ts`, box `guide/{en,es}/kitchen-service.md`, `docs/developers/{shared-pieces,design-system}.md` and the completed part of `docs/backlog.md`. Each visual PR needs `Design rule change:` and Lane P’s side-by-side pass in both themes at 1512, 1024 and 390, including Extra large.

## Remaining PRs · estimates in production/test lines

- **Station Undo · 2½ h · 190/240.** Box `working-order-kitchen-service.ts:428–511` allows Ready → Preparing for outstanding kitchen work and Preparing → Ready, but rejects Waiting. Add and test Undo Start for still-Preparing kitchen work through both `api/kitchen-api.ts` paths. Keep station checks and original queue time. In `screens/till-station-screen.test.ts` check only the latest successful card step’s changed items, expiry, partial refusal and scroll stability. Centre the 60 px bar 26 px above the bottom (`variant="bar"`, `duration="0"`, five-second screen timer).
- **Move · 2 h · 120/150.** One permitted Waiting-card **Move…** opens `widgets/station-choice-dialog.ts`. Box `station-move.ts:334–354` accepts one bill. **Decision** — For joined bills, may cooks pick the bill first? Recommend yes.
- **Pass buttons · 1½ h · 70/90.** Size Ready and Fire in `widgets/pass-board.ts`. Keep `state/pass-view.ts` rules and `screens/till-pass-screen.ts` handlers. Check view-only, waiter-held and retry cases in `screens/till-pass-screen.{levers,fire}.test.ts`.
- **Pass Ready Undo · 2½ h · 230/260.** Box `order-group-readiness.ts` and `working-order-kitchen-service.ts:341–378` can skip Preparing and reach hidden stations. Neither returns prior states. Plan and test a Pass-authorised reversal restoring only changed items to their actual steps before offering Undo.

**Fire decision** — May Fire stay immediate without Undo? Recommend yes. Box `pass-release.ts:122–181` records release and can queue tickets and allergy notices. `line-recall.ts:147–155` moves dishes into a draft. Neither restores **To fire**. Otherwise settle what cooks and printers receive before sizing that PR.
