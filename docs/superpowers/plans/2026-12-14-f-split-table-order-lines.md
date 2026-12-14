# Move Table Order’s line lookups, labels and types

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
About 300 original lines belong together here. A 1,000-line cut would pull in those separate flows.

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

1. **Types.** Move the exported type declarations from `SubmitDraftDetail` through `LinesIndex`
   to `till-table-order-types.ts`. Leave element registration and `HTMLElementTagNameMap` in
   `till-table-order-screen.ts`, and re-export the same types there. Keep every caller’s import
   path. Run `till-table-order-screen.arranged-send.test.ts` (two new groups of the same course
   keep a held anchor) and `till-table-order-screen.others.test.ts` (take over once at the shown
   revision, with Confirm disabled while waiting). For the deletion control, drop the
   `SubmitDraftDetail` re-export and expect Till typecheck to report the missing export in
   `till-table-order-draft-dishes.ts`.
2. **Lookups and labels.** Move the line, product, gross and picker group caches to
   `till-table-order-lines.ts`, with `nameForLine`/`nameFor`, `isChild`, `adjustName`, `pickContents`,
   `waitingMark`, `shownName`, `displayQty`, `nutrition` and `lineSummary`. Use one `TableOrderLines`
   per screen. Check for replaced line and product arrays at lookup time so clicks can read them
   before redraw. Keep first-match product selection, offer before product ID, recorded names
   before live names, and the picker’s supplied bill lines. Keep `dishSources` and the gross
   rebuild trigger in the screen, with the rebuild before Pay refresh. Pass the existing draft
   allergy-mark function as a callback.

   Run the `till-table-order-screen.*.test.ts` files for `sent-change` (a station that forbids
   changes blocks Change, including an extra’s station), `sent-actions` (retained Discount uses
   newly read lines before redraw), `panel-total` (different revisions show the lines’ €10 total),
   `move-dishes` (recorded extra names, raw ID fallback and measured weight, plus a discount reread
   splitting two picked portions), `split-table` (set-menu contents distinguish identical dishes
   and Held includes the course), `sent-fallback` (recorded names and nutrition on read-only rows)
   and `others` (draft summary with answers, extras and note, plus the no-longer-offered label).
   Delete the extra-station veto and expect Change to appear. Drop the draft’s unavailable-name
   fallback and expect the assertion for the “not offered” label to fail.

Run the controls one at a time in a disposable checkout under `mktemp -d`. Restore each change,
rerun its check, and remove only your scratch files. Run `pnpm --filter @waitron/till typecheck`
and `pnpm exec vitest run scripts/product-file-size.test.ts` with both new files in Git’s file list.

**Size and backlog.** Estimate screen 2,115 to 1,845 lines, types 0 to 165, lookups 0 to 200.
Product about +420/−325, net +95 against a limit of 135 (half the screen’s estimated loss).
Tests +0/−0, test support +0/−0, cap and backlog about +5/−2. In
`scripts/product-file-size-limits.json`, subtract the actual screen loss from 2,140 to keep 25
lines of room (estimated cap 1,870). Record each touched file’s before and after counts in the PR.
Update `docs/backlog.md` and `docs/backlog/till.md` with the move and link the plan from the
detail entry. Keep the split item open.
