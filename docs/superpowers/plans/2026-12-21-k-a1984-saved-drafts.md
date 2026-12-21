# A1984 · Lane K · Keep saved dishes in order after Send

## Reuse search

- `rg 'draftLayout|submitArrangement|draftSubmissionGroups' apps/till/src` — `submitArrangement` flattens `draft-layout.ts`’s sections in display order. `table-draft-send.ts` preserves it through `sync.lineIds` and `draftSubmissionGroups`. Use those IDs directly.
- `rg 'submitDraft|positionOf|draftAddTimes|byGroupThenLine' apps/server/src` — extend the existing ID check to look up each saved dish. The filter at `order-drafts.ts:986–996` restores saved order.
- `rg 'const (item|save|submit|placed) =' apps/server/src/current-orders.test.ts` — reuse the helpers at 2039–2091, including the bill read.

- `rg 'previewDraftLines|readGivenDraftRound|toDraftLineInput' apps` — reuse the ordered preview request used during Undo and its existing server reader. Keep the saved read for unchanged order.

## Current design

[A1984 §8.3](../specs/2026-12-09-phone-order-screen-quieter-design.md) asks “Dishes reorder themselves after Send: keep the order they had.” The owner approved the design on 9 December 2026. See [Current drawings](../../../DESIGN.md#current-drawings) for Order (b1, 1–3), Send (b3, 11–12) and wide (b6, 13–14).

## Pieces used

Keep the heading in `packages/ui/src/components/wt-course-heading.ts`, dish text in `apps/till/src/widgets/dish-format.ts` and Send in `apps/till/src/screens/table-draft-send.ts`. The till changes the order it asks the box to price. No layout changes. Lane K watcher, 07:08, scoped this to saved drafts. Bill-order ties belong to the earlier PR. Mixed stations stays on the backlog.

## One PR

Build independently of #6670 (watcher 07:26). Once it lands, run its till check before requesting landing. Its `sent-sections.ts:172` breaks time ties by bill line. Reuse its fired Soup before Bread check in `sent-row-unfold.test.ts`.

- [ ] In `apps/server/src/current-orders.test.ts`, save steak then flan with `save`. Use `submit` for one fired group, flan first. Expect `placed` to return `[[1, "fired", ["flan", "steak"]]]`. Run `pnpm --filter @waitron/server exec vitest run src/current-orders.test.ts` and see steak first.
- [ ] Deliberately reverse the saved-order expectations in `order-drafts.db.test.ts:3280` with wine before beer and in `party-allergy.submit.test.ts:241` with c before a. Keep both guest checks, Sam on c and Alex on a, and the variant and unsent checks. Remove the old saved-order comment.
- [ ] Watcher 08:44 and 08:52, 21 December. In `set-menu-regroup-paths.test.ts`, quote plain soup before soup with bread, then send in that order. Compare inclusion, each charge and the €21.50 total. Use the Undo price fixture with a set menu to compare the preview with the Send button, including a later course switched to Fire. Check the order under Undo too. Share Send’s draft layout with the preview, refresh when its order changes and preserve Undo and revision checks.
- [ ] In `order-drafts.ts`, make `known` a map from ID to line. Keep unknown and duplicate checks. Read each group’s validated IDs in order before `shapeDraftRound` and `normaliseDraftLines`. Leave `positionOf`, pricing and `sourceDraftLineIds` alone.
- [ ] Run the server tests found by `rg -l submitDraft apps/server/src -g '*.test.ts'` plus the named suites and `kitchen-print.fire.test.ts`. Check the counts and repeat the till check above.

The till sorts by course and dish name. Replacing saved order with submitted order changes bill numbering and can change kitchen ticket order within a station and group (`kitchen-ticket-plan.ts:202`). HOLD slips, receipts and invoices follow bill line numbers. The watcher cleared this print order at 07:26. Add no print tests. Stop if the sent bill differs from the ordered preview in amount, tax or set-menu placement. Keep every submitted row’s `draftAddTimes`, including merged dishes. `ordered-periods.ts:21` reads distinct minutes.

Estimate 40 product lines and 110 test lines added.

Land-check:
product: 25-60
tests: 60-120
files:
- apps/server/src/order-drafts.ts
- apps/server/src/current-orders.test.ts
- apps/server/src/order-drafts.db.test.ts
- apps/server/src/party-allergy.submit.test.ts
- apps/server/src/set-menu-regroup-paths.test.ts
- apps/till/src/screens/till-table-order-draft-dishes.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/screens/till-table-order-set-menu-display.ts
- apps/till/src/state/table-draft-preview.ts
- apps/till/src/screens/till-table-order-screen.undo-price.test.ts
- docs/backlog.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-21-k-a1984-saved-drafts.md
