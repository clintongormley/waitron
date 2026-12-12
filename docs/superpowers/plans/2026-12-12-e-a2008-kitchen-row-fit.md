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
  quantity sizing and the existing narrow-card layout.
  Keep `rowQuantity` (`widgets/row-text.ts`) and `dishLineParts` (`widgets/dish-format.ts`), including
  localized decimal marks, measured units and the spoken order of quantity and name.
- **Undo and dish status.** Keep Station’s `wt-button` and row wrapping in `widgets/station-queue{,-styles}.ts`.
  Use the Pass caption derived in `state/pass-view.ts` and rendered in `widgets/pass-board.ts`.
  Keep the localized Held and Waiting for the pass labels and the card’s dashed divider.

## Build and verify in the watcher’s order

1. Extend the existing 944 px board fixture in `widgets/station-queue.test.ts` at a 1024 px viewport
   with `HAMBURGUESAS` beside a weighed dish. Add the same combination to `widgets/pass-board.dishes.test.ts`.
   Assert the actual glyph rectangles stay inside the card and the next short row still lines up.
   After the failing runs, let the name track shrink with `minmax(0, 1fr)` in both shared layouts.
   Keep emergency wrapping on the name and check that Undo still drops below an ordinary long name.
   Avoid measurement code. Ask the watcher to clear a long word breaking where the column leaves
   too little room, since Lane P proposed changing the whole card to inline quantities instead.
2. In the same browser suites, check a narrow row with `2 × HAKE`, including a finished Station row
   with Undo. Assert that the count and first word share a line and keep the existing plain-text
   assertions. After the failing runs, render the first word separately inside `kitchenDishName`.
   In the inline layout only, suppress the break at the space before it. Let text within the name
   reflow and a weighed quantity break before its unit. Keep ordinary inter-word breaks.
   On 12 December at 07:30 the watcher replaced the separator rule with room for the counted
   title on a narrow finished Station row, bounded by the card.
3. In `state/pass-view.test.ts`, move the actionable Requested companion from the uncaptained table
   to a case that expects `{ kind: "held" }` on the held row and `waitingForPass` on the requested one.
   Keep the negative rows for no work, hidden and reference-only work, including Requested companions.
   After the failing run, expand the existing visible, actionable check in `state/pass-view.ts` to
   accept `phase === "requested"` alongside sent work. Keep the dashed divider and Pass display reuse.

Run the three focused till files with `pnpm --dir apps/till exec vitest run <paths>` and run Till
`typecheck`. Update the A2008 backlog and shared piece guides, plus the English and Spanish
`apps/server/src/guide/{en,es}/kitchen-service.md` Pass wording, and run Server `guide-content.test.ts`.
Compare the affected Station and Pass cards with the frames at 1512, 1024 and 390 px, light and dark,
English and Spanish. Open the reviewed draft against #5834 and send pictures to Lane P through the
watcher. Retarget and rebase once #5821 and #5834 land, then verify the newly selected PR checks.

Estimate 20–45 changed product lines and 50–90 changed test lines, plus the guide and backlog edits.

On 12 December at 08:05 the watcher cleared a flexible text block for finished Station rows.
The quantity still uses the shared sizing. Undo stays beside a finished name when each word can
fit beside the button. A word that needs more room can use the card without crossing its edge.
