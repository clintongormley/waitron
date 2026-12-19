# A1844 · Open a season’s standard week in another tab

## Reuse search

For the [rollout](2026-12-04-d-a1844-dashboard-item-links.md) at `a2a055e5ce` (#6444),
start in `packages/venue-service/src/dashboard/`. Run searches from the root.

- `rg -n 'season-chips|season-week-open|openPainter|seasonHref' packages/venue-service/src/dashboard apps/dashboard/src`
  found both buttons in `season-chips.ts:167,237`. Extend `opening-hours-screen.ts:1276`
  to share `openPainter`’s URL (1051–1063). The path alone loses the return address.
- `rg -n 'itemEditLink|leftToBrowser|data-own-click' packages/{ui,venue-service}/src`
  found `itemEditLink` for the menu. Pass a Lit template to avoid adding a pencil.
  Use a plain `<a href>` as in `opening-hours-day.ts:274` for the viewer’s `aria-label`.
  The helper’s `swatchLabel` adds photo styles.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), 29 Nov 2026 ·
  [Seasons b1 §4.1](../specs/2026-11-29-seasons-and-periods-design.md) and
  [Calendar s3 §4.6](../specs/2026-11-29-calendar-redesign-design.md).
  Keep the Year, Month and Week chips, tints, dates, current mark and focus ring as on main.
- [A1844 §§2, 4.4, 6](../specs/2026-12-04-items-open-as-links-design.md), owner, 4 Dec 2026 ·
  “all edit-items should be actual links”.

## Pieces used

- `index.ts` keeps `venue.configure` and `venue.view`. Reuse `opening-hours-paths.ts` and
  `season-painter.ts` for the address, standard week and return to Calendar.
- `packages/ui/src/{item-edit-link,app-links,components/wt-row-actions}.ts` handle link
  clicks, menu focus and dismissal. Keep `season-tint.ts` and the existing labels.

## One pull request

**Finish line** · Ctrl/Cmd-click **Set hours** as a manager or the season chip as a viewer.
The saved week opens in another tab with your usual rights. Your calendar stays put.
A plain click opens the week once in place.

1. **Red** · In `season-chips.test.ts` add “Both week links leave new tabs to the browser”.
   Check one named link per season, one `season-week-open` on click, Enter or Space,
   and native Ctrl/Cmd/Shift/Alt-click and middle-click with no event sent to the screen.
   Check menu order across links and buttons, Tab, Escape, focus return, the 44 px target,
   disabled Delete for the last season and no controls in the colour key.
2. In `opening-hours-screen.painter.test.ts` add “A copied week returns to its exact Month”.
   For each role, start on Month with Bar selected (`withBar()`). Check Spring’s link
   before clicking for `/opening-hours/view/season/season/spring/department/d3` and the
   full Month address in `back`. Mount that link fresh. Check Spring in Bar, no Save for
   viewers and the exact Month on close. Keep the guarded single push and Back checks. Run
   `pnpm --filter @waitron/venue-service exec vitest run season-chips.test.ts opening-hours-screen.painter.test.ts`.
   See both fail on missing links.
3. **Green** · In `opening-hours-screen.ts` share `withCalendarOrigin(painterUrl(…))`
   between `openPainter` and each chip’s `href`. Keep the active department and empty
   zone. In `season-chips.ts` both links use `data-own-click` and
   `leftToBrowser`. Keep plain activation through `openSeasonWeek`, guarded `writeAddress`
   and `markPushedPainter`. Preserve Space locally and centre the viewer label without
   an underline. Leave the menu trigger, Add, Delete, day selection and day box alone.
   **Edit name, colour and dates** stays a button pending a separate dialog address.
4. Rerun to green with `season-chips.a11y.test.ts` (supply real links) and
   `opening-hours-screen.week.test.ts` (Edit still opens its dialog). Update
   `apps/server/src/guide/{en,es}/opening-hours.md#seasons` and the
   [A1844 backlog](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).

**PR pictures** · Show the menu, viewer chip and opened week in English and Spanish,
light and dark, on phone (390 px) and desktop (1440 px). List local screenshot paths
in the PR. Keep pictures out of Git and Drive. Try Ctrl/Cmd-click, middle-click,
right-click → Open in new tab and Copy link, drag to a tab and phone hold on both links.

**Estimate** · Product +35–50/−20–30 lines. Tests +65–90/−6–12. Guides and backlog +3–6.
