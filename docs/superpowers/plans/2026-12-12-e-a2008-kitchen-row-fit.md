# A2008 PR C · Keep kitchen dish names within their cards

Cooks can read a long name on a weighed-dish card, see a short name beside its count on narrow cards,
and distinguish a held dish from one waiting for the pass. Start from #5834 at `2d3e998c736d22ff1262a722b15a3c9a846b9cc9`,
per the watcher’s 12 December 06:56 note. The header, new actions and station settings are later cuts.

## Current design

Use k1 Pass, k3 Station, k6 Pass display, k8 tablet, k9 phone and k16 row Undo, approved 11 December
2026. Use §3.5 for wrapping, §3.6 for Undo, §3.9 for Pass display and §3.12 for narrow screens.
[Current drawings](../../../DESIGN.md#current-drawings) · [A2008 spec](../specs/2026-12-11-a2008-kitchen-boards-design.md)

## Pieces used

- **Card, dish name and count.** Keep `kitchenCard` in `apps/till/src/widgets/kitchen-card.ts` and
  `kitchenDishName` and `kitchenBoardStyles` in `widgets/kitchen-board-parts.ts`. Reuse the per-card
  quantity sizing and the existing narrow-card layout when the longest word needs its room.
  Keep `rowQuantity` (`widgets/row-text.ts`) and `dishLineParts` (`widgets/dish-format.ts`), including
  localized decimal marks, measured units and the spoken order of quantity and name.
- **Undo and dish status.** Keep Station’s `wt-button` and row wrapping in `widgets/station-queue{,-styles}.ts`.
  Use the Pass caption derived in `state/pass-view.ts` and rendered in `widgets/pass-board.ts`.
  Keep the localized Held and Waiting for the pass labels and the card’s dashed divider.

## Build and verify in the watcher’s order

1. In `widgets/station-queue.test.ts`, fit a fresh 1024 px Station layout with `HAMBURGUESAS`
   beside a weighed dish. Assert that the word occupies one line inside the card and the rows use
   inline quantities on that card. A neighboring card with short names keeps aligned columns.
   After the failing run, extend the shared narrow layout by comparing the longest dish word at
   the board’s current type size with the card’s available name width after the quantity column.
   Use the whole row’s budget before Undo takes space. When even the full card is too small, allow
   the word to wrap at the edge instead of clipping it. Check the choice updates on resize.
2. In the same browser suite, give a saved 1024 px layout a narrow card with a finished `2 × HAKE`
   row. Assert that the count and first word share a line and that Undo can wrap below. After the
   failing run, keep the count and first word together in the shared inline layout. Leave breaks
   between the name’s other words and allow a weighed quantity to break before its unit.
3. In `state/pass-view.test.ts`, assert `{ kind: "held" }` for a held row beside a visible, actionable
   Requested dish with no fire time. After the failing run, include that phase alongside sent work
   in the existing caption check. Keep its own Waiting for the pass caption and the uncaptained
   all-held, hidden-companion and reference-only cases. Run `widgets/pass-board.dishes.test.ts` too.

Run the three focused till files with `pnpm --dir apps/till exec vitest run <paths>` and run Till
`typecheck`. Update the A2008 backlog and shared piece guides, plus the English and Spanish
`apps/server/src/guide/{en,es}/kitchen-service.md` Pass wording, and run Server `guide-content.test.ts`.
Compare the affected Station and Pass cards with the frames at 1512, 1024 and 390 px, light and dark,
English and Spanish. Open the reviewed draft against #5834 and send pictures to Lane P through the
watcher. Retarget and rebase once #5821 and #5834 land, then verify the newly selected PR checks.

Estimate 55–100 changed product lines and 50–95 changed test lines, plus the guide and backlog edits.
