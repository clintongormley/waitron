# A1844 · Open a saved period from Calendar in another tab

## Reuse search

Start in `packages/venue-service/src/dashboard/`.

- `rg -n 'PeriodEditing|periodPath|paintRow' packages/venue-service/src/dashboard` found
  `season-painter.ts` and `special-day-painter.ts` share `PeriodEditing.pots`. Extend it.
  Reuse `opening-hours-paths.ts` and `periods-list.ts` for the address and editor.
- Follow **Edit courses…** in `apps/dashboard/src/widgets/course-list.ts`. Click to edit
  over your week or special day. Open the pencil in another tab to edit on **Periods**
  without losing unsaved hours.
- Reuse `data-own-click` as in `season-chips.ts` and `followDayLink` from
  `opening-hours-day.ts`. This keeps the Calendar link handler, title and
  accessible name together without extending the shared menu link `itemEditLink`
  (it has no title input and its label sets swatch styling).

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · The owner approved [Calendar §3,
  s4 and h1](../specs/2026-11-29-calendar-redesign-design.md) on 29 Nov 2026 and
  [period editor §2, e-*](../specs/2026-11-30-a1712-period-editor-cards.md) on 30 Nov.
  [One of each, round 10](../specs/2026-12-02-one-of-each-ui-design.md), approved 2 Dec,
  replaces the older paint rows with choice tiles. Keep the pencil and all formats.
- [A1844 §§2 and 4.4](../specs/2026-12-04-items-open-as-links-design.md), owner, 4 Dec 2026 ·
  “all edit-items should be actual links”.

The Periods destination and unchanged Back behaviour need watcher clearance.
If cleared, record the decision in [§2](../specs/2026-12-04-items-open-as-links-design.md)
with the other exceptions and link it here.

## Pieces used

- Keep `painter-frame.ts`, `paint-row.ts`, `period-colour-styles.ts` and `paint-grid.ts`
  for controls, swatches and hours, `packages/ui/src/components/wt-choice-tile.ts`
  for selection and `period-dialog.ts` for the window and page.
- Both screens require `venue.configure` to edit (`index.ts:165–197`).
  Saving a period calls `gated` at `../routes.ts:1110` (permission at line 356). With only `venue.view` you get no pencil.

## One pull request

1. **Test both painters first.** In `season-painter.test.ts` and `special-day-painter.paint.test.ts`
   expect links to `/periods/period/p1` and `/periods/period/p2` respectively. Use
   `captureAppLinks` as in `season-chips.test.ts`. Click and Enter open the right period
   once. Ctrl-click reaches the browser without opening it here. Check Calendar’s
   address, selection and draft stay put. Cancel returns focus to the pencil.
   Check the special-day zone has no edit link. In `special-day-painter.test.ts` expect a
   disabled button during the offer to add dates and a link afterwards.
   Run `pnpm --filter @waitron/venue-service exec vitest run season-painter.test.ts special-day-painter.paint.test.ts special-day-painter.test.ts`.
   Expect the missing links to fail.
2. **Link only saved periods.** In `period-editing.ts`, pair `periodPath(period.id)`
   with the existing open action in `pots`. In `paint-row.ts` use that pair for
   `PaintPot.edit`. Draw one `<a href>` without an underline using `followDayLink`
   and `data-own-click`. Keep the translated label, title, focus ring, tap size and test id.
   Only the special-day painter disables the pencil during loading, failed reads or
   an offer. Keep its disabled button without an address. Leave zones, Closed,
   New period, day selection and special-day links alone.
3. **Check navigation.** Rerun the tests with `opening-hours-paths.test.ts` for encoding,
   `opening-hours-screen.{painter,special-day}.test.ts` for Back and unsaved hours,
   and `periods-list.editing.test.ts` for direct entry, missing or forbidden periods,
   and return to the list. Check pass counts. Keep Back guarded in Calendar with no
   extra history step. Back from a list edit and Save or Cancel on a fresh link
   return to Periods.
4. **Show both routes.** Try Ctrl/Cmd-click, middle-click, right-click → Open in new tab
   and Copy link. Inspect English and Spanish, light and dark, desktop and 390 px.
   Show one example per painter beside **Periods** in the PR, one per width. Keep pictures local.
   Update `apps/server/src/guide/{en,es}/opening-hours.md` under `#periods` and record
   this slice in `docs/backlog.md` and `docs/backlog/dashboard.md`. Leave A1844 open.

**Estimate** · Product code +25–35/−12–18 lines. Tests +45–65/−0–5 lines.
