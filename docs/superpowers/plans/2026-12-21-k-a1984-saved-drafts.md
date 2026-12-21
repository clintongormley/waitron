# A1984 · Lane K · Keep saved dishes in order after Send

## Reuse search

- `rg 'draftLayout|submitArrangement|draftSubmissionGroups' apps/till/src` — `submitArrangement` flattens `draft-layout.ts`’s sections in display order. `table-draft-send.ts` preserves it through `sync.lineIds` and `draftSubmissionGroups`. Use those IDs directly.
- `rg 'submitDraft|positionOf|draftAddTimes|byGroupThenLine' apps/server/src` — reuse `submitDraft`’s position map. The filter at `order-drafts.ts:986–996` restores saved order.
- `rg 'const (item|save|submit|placed) =' apps/server/src/current-orders.test.ts` — reuse the helpers at 2039–2091, including the bill read.

## Current design

[A1984 §8.3](../specs/2026-12-09-phone-order-screen-quieter-design.md) asks “Dishes reorder themselves after Send: keep the order they had.” The owner approved the design on 9 December 2026. See [Current drawings](../../../DESIGN.md#current-drawings) for Order (b1, 1–3), Send (b3, 11–12) and wide (b6, 13–14).

## Pieces used

Keep the heading in `packages/ui/src/components/wt-course-heading.ts`, dish text in `apps/till/src/widgets/dish-format.ts` and Send in `apps/till/src/screens/table-draft-send.ts`. No till or layout changes. Lane K watcher, 07:08, scoped this to saved drafts. Bill-order ties belong to the earlier PR. Mixed stations stays on the backlog.

## One PR

- [ ] **Fail first** in `current-orders.test.ts` with “keeps a saved group in Send order”. Use `setupVenue`, `seated`, `save` and `item` to save steak then flan for Alex. With `submit`, send both IDs in one `fire` group, flan first. Expect `placed` to return `[[1, "fired", ["flan", "steak"]]]`. From `apps/server` run `pnpm exec vitest run src/current-orders.test.ts -t "keeps a saved group in Send order"` and confirm steak comes first instead.
- [ ] In `order-drafts.ts`, move `positionOf` up to replace `known`. Keep the unknown and duplicate ID checks. Map each group’s validated `lineIds` to `lines` by saved index before `shapeDraftRound` and `normaliseDraftLines`. Keep the saved index for `draftPricingLine`’s set-menu position. Derive `sourceDraftLineIds` from the same merged rows as pricing so allergy ticks follow their dishes. Leave unsent rows alone.
- [ ] Rerun the case, then run `pnpm exec vitest run src/current-orders.test.ts src/order-drafts.db.test.ts src/set-menu-send.test.ts src/kitchen-print.fire.test.ts` from `apps/server`. Check passing counts, including partial sends, refusals, allergy ticks, periods, set menus and tickets.

`placeGroups` calls `priceTabRound` and `expandPortionRows` to number lines in Send order. Both the bill (`order-group-reads.ts:602–607`) and kitchen tickets within one station and group (`kitchen-ticket-plan.ts:202`) follow those numbers. Flan can print first. Routing and grouping stay unchanged.

Keep `draftAddTimes` for every submitted saved row, even when dishes merge. `ordered-periods.ts` uses distinct add minutes, independent of line order.

Estimate about 5 product lines and 12 test lines added.

Land-check:
product: 2-8
tests: 9-18
files:
- apps/server/src/order-drafts.ts
- apps/server/src/current-orders.test.ts
- docs/superpowers/plans/2026-12-21-k-a1984-saved-drafts.md
