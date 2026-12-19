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
  Share that file’s `followDayLink` for the viewer. The helper’s `swatchLabel` adds photo styles.
- `rg -n 'seasonHref|season.not_found|namePainterTarget' packages/venue-service/src/dashboard`
  found the day box’s week link and the Calendar’s existing season notice. Reuse both.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), 29 Nov 2026 ·
  [Seasons b1 §4.1](../specs/2026-11-29-seasons-and-periods-design.md) and
  [Calendar s3 §4.6](../specs/2026-11-29-calendar-redesign-design.md).
  Keep the Year, Month and Week chips, tints, dates, current mark and focus ring as on main.
- [A1844 §§2, 4.3–4.4, 6](../specs/2026-12-04-items-open-as-links-design.md), owner, 4 Dec 2026 ·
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

1. **Red** · Extend `season-chips.test.ts` at 55, 129, 153, 171 and 207. Include anchors
   in the control counts, order and target sizes. Check both links’ names and destinations,
   one open per click or Enter, and keep Escape, Delete and key-only checks.
   Check one Ctrl-click per link here. Shared link tests cover the other modifiers.
   Check no screen event, native default intact and menu focus after Ctrl-click.
2. Extend “Close after reload returns to the exact Month” in `opening-hours-screen.painter.test.ts`
   for both roles. Start on Month in Bar (`withBar()`). Check Spring’s link before clicking,
   `/opening-hours/view/season/season/spring/department/d3` and the full Month in `back`.
   Compare the clicked address, mount the link fresh, check Spring in Bar, no Save for
   viewers and the exact Month on close. Keep the guarded single push and Back checks.
   At 260 expect missing Autumn to leave Calendar with a notice and a clean address
   instead of opening Winter (§4.3). Keep the department and zone corrections for Spring.
   Run `pnpm --filter @waitron/venue-service exec vitest run season-chips.test.ts opening-hours-screen.painter.test.ts`.
   Expect missing anchors and Winter opening.
3. **Green** · In `opening-hours-screen.ts` extract `seasonWeekUrl(seasonId)` from
   `openPainter`. Reuse it for plain clicks, the day box’s `seasonHref` in
   `opening-hours-day.ts` and a `weekHref` property on `season-chips.ts`. Keep active
   department, empty zone, return address, guarded writes and Back. Both links use
   `data-own-click` and `leftToBrowser`. Keep native Enter and centre the viewer label
   without an underline. Leave Add, Delete, day selection and the menu trigger alone.
   **Edit name, colour and dates** stays a button pending a separate dialog address.
   On arrival with an explicit missing season, return to Calendar before showing another
   week. Use the existing `#seasonRefusals` and `strings.ts`’s `season.not_found` in both
   languages. Keep default selection for unnamed weeks and live removal handling.
4. Rerun to green with `season-chips.a11y.test.ts` (supply real links) and
   `opening-hours-screen.week.test.ts` (Edit still opens its dialog). Update `docs/backlog.md`,
   `apps/server/src/guide/{en,es}/opening-hours.md#seasons` and the
   [A1844 backlog](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).

The chips tests check gestures and focus. The painter tests check navigation and rights.
The accessibility test checks link names and the week tests keep Edit separate.
In both backlogs leave **Edit name, colour and dates** open. List the changed checks
in the PR (chips lines 71, 137–140 and 161, painter line 260) and log each in the lane.

**PR pictures** · Show the menu, viewer chip and opened week in English and Spanish,
light and dark, on phone (390 px) and desktop (1440 px). List local screenshot paths
in the PR. Keep pictures out of Git and Drive. Try Ctrl/Cmd-click, middle-click,
right-click → Open in new tab and Copy link, drag to a tab and phone hold on both links.

**Estimate** · Product +45–65/−25–40 lines. Tests +55–80/−12–25. Guides and backlog +3–6.
