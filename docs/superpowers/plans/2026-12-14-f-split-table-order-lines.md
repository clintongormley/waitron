# Move Table Order’s line lookups and labels

## Reuse search

- `rg -n 'productName|stationAllowsChange|sameSources|fallbackPortionKeys' apps/till/src` found
  the staff-name formatters, station rule and picker inputs. Keep using them, `tabLineGross`,
  `apartInSetMenus` and `pickGroups`. `table-order-sources.ts` already serves both pickers. Give
  the lookups their own file because they keep results for one screen’s current lines and products.
- `rg -n 'folding unsent dishes|Order screen, phone and wide|kitchenExtraLabel' DESIGN.md docs/developers/shared-pieces.md`
  found the existing row and quantity pieces. Keep `rowMore`, `dotParts`, `kitchenExtraLabel`,
  `optionAnswers`, nutrition icons and both picker widgets. The read-only draft summary keeps its
  markup and order of details.

## Scope

Lane F · SPLIT-TILL-APP-REST · PR 54 · Three hours to open. You can find how Table Order looks up
and names a dish in one file. Staff see the same rows, prices and choices and send the same
requests. Leave payment, Send, Split, Move, Change, pane layout, styles and copy out of this cut.
The previous split moved 259 product lines out of their old locations and used 2,445 seconds
for the first review (Lane F, 14 December, #5998). Allow 50 minutes for the move and baseline,
40 for the checks below and their controls, 45 for review and 45 for fixes, reread and push.
That leaves no allowance for a second screen’s checks. Ask the watcher to clear this smaller cut.

**Current drawings.** Order boards `b1` 1–3, `b3` 11–12, `b5`, wide `b6` 13 and dish sheets `b4`
7–9 were approved 9 December 2026. Use `till/af` 2–3 and `bi` for selection and dragging, with the
13 December rule for folding identical dishes. Set menus use `sm-ab` 2–3, `sm-ac` and `sm-ad`,
approved 27 November. [DESIGN.md](../../../DESIGN.md#current-drawings)

The corresponding specs are `2026-12-09-phone-order-screen-quieter-design.md` §§1–2, 4–5,
7 and 10 and `2026-11-24-set-menus-automatic-grouping-design.md` §2a.

**Pieces used.** Keep staff names in `widgets/product-name.ts`, quantities and extras in
`widgets/dish-format.ts`, answers in `widgets/option-snapshot.ts` and icons in
`widgets/nutrition-icons.ts`. Keep both panels in `screens/till-table-order-move-panel.ts`
and `screens/till-table-order-split-panel.ts`.

## Moves and checks

Paths below are under `apps/till/src/screens/`. Before and after each move, run its existing cases
with `pnpm --filter @waitron/till exec vitest run <files> --reporter=default` using `src/screens/`
paths. Check the reported test counts and keep the assertions.

1. **Line index.** Move only `LinesIndex` into `till-table-order-lines.ts`. Skip `shownName` until
   step 2. Import the type in the screen and re-export it. Till typecheck proves the type move.
   Removing the re-export should fail in `till-table-order-sent-dishes.ts`. Keep event types
   in place, so the control leaves `SubmitDraftDetail` available to `table-draft-rest.ts`,
   `table-draft-send.ts` and `till-table-order-draft-dishes.ts`.
   Main run 49213170409 on bb7a5ab31d passed and skipped the till tests.
2. **Lookups and labels.** Move the line, product, gross and picker group caches to
   `till-table-order-lines.ts`, with `nameForLine`/`nameFor`, `isChild`, `adjustName`, `pickContents`,
   `waitingMark`, `shownName`, `displayQty`, `nutrition` and `lineSummary`. Use one `TableOrderLines`
   per screen, constructed before its consumers with one options object. Give it live getters
   for `lines` and `products` and a lazy `draftAllergyMark: (line) => this.#draftDishes.draftAllergyMark(line)`
   so construction never reads the later field. Check for replaced line and product arrays at lookup time so clicks can read them
   before redraw. Keep recorded names before live names and the picker’s supplied bill lines.
   Keep the first match for each key and look up the offer before the product ID.
   Check those two rules separately in a disposable checkout with duplicate keys and
   different products for the two keys. Keep `dishSources` and the gross rebuild trigger
   in the screen, with the rebuild before Pay refresh.

   Run the `till-table-order-screen.*.test.ts` files for `sent-change` (a station that forbids
   changes blocks Change, including an extra’s station), `sent-actions` (retained Discount uses
   newly read lines before redraw). These two suites check the refresh when lines change.
   Also run `panel-total` (rebuild before Pay reads totals, €10 for different revisions),
   `move-dishes` (recorded extra names, raw ID fallback and measured weight, plus a discount reread
   splitting two picked portions), `split-table` (set-menu contents distinguish identical dishes
   and Held includes the course), `sent-fallback` (recorded names and nutrition on read-only rows)
   and `others` (draft summary with answers, extras and note, plus the no-longer-offered label).
   Delete the extra-station veto and expect Change to appear. Remove the fallback in
   `shownName`, then separately the extra’s fallback in `lineSummary`. Expect the first and then
   second entry at `others.test.ts` lines 162–165 to lose the unavailable label.

Run the controls one at a time in a disposable checkout under `mktemp -d`. Restore each change,
rerun its check, and remove only your scratch files. Run `pnpm --filter @waitron/till typecheck`
and `pnpm exec vitest run scripts/product-file-size.test.ts` with the new file in Git’s file list.

**Size and backlog.** Estimate screen 2,115 to 1,965 lines, lookups 0 to 210.
Product about +245/−185, net +60 against a target of 75 (half the screen’s estimated loss).
Tests +0/−0, test support +0/−0, cap and backlog about +5/−2. In
`scripts/product-file-size-limits.json`, subtract the actual screen loss from 2,140 to keep 25
lines of room (estimated cap 1,990). Record each touched file’s before and after counts in the PR.
Update `docs/backlog.md` and `docs/backlog/till.md` with the move and link the plan from the
detail entry. Keep the split item open.
