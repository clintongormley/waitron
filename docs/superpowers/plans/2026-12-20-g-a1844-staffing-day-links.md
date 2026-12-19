# A1844 · Open saved staffing from Rota in another tab

## Reuse search

[Rollout](2026-12-04-d-a1844-dashboard-item-links.md) · At `6a03a4c8bb`, start in
`packages/staffing/src/dashboard/`. Calendar files below live in `packages/venue-service/src/dashboard/`.

- `staffing-month.ts:351–378,551–602`, `rota-path.ts` and `rota-screen.ts:170–195,342–373`
  led to `rotaPath`, `keepPainterOrigin` and `closeLinkedPainter`. Reuse all three.
  The Calendar shortcut in `index.ts` accepts departments only. Month also takes stations.
- Searching for `data-own-click`, `leftToBrowser` and `followDayLink` found Calendar’s
  day links and season chips. Use the same public helper from `packages/ui/src/app-links.ts`
  inside Month’s existing `act`. Calendar’s wrapper lives outside its package exports. Keep the
  [button style](../../developers/design-system.md#navigation-with-wt-button).
- Reuse the open calls in `rota-screen.ts:299` and `rota-view.ts:839,1031` and extend
  `rota-setup-steps.ts` where it renders Paint. Follow the deleted shift in
  `rota-screen.ts:92–106` for the one-line note using ListRefusalActions.

## Current design

- [Rota has no approved drawing](../../../DESIGN.md#screens-with-no-approved-drawing).
  Keep main’s day box (owner, 7 Dec 2026). Calendar’s 29 Nov frames cover Opening hours.
- [A1844 §2 D2.6 and §4.4](../specs/2026-12-04-items-open-as-links-design.md), owner,
  4 Dec 2026. Link the named season’s standard week and the saved special day’s staffing.
  **Rota for this week** changes the view. Keep it and the dates as buttons. Leave
  shifts, Add and day picking alone.

## Pieces used

- Calendar’s `calendar-day-box.ts`, `hours-view.ts` and `season-tint.ts` keep the pop-up,
  dates and colour. `format.ts` and `strings.ts` keep times and labels.
- Keep primary and secondary `packages/ui-core/src/components/wt-button.ts`, Calendar’s `painter-frame.ts`
  and `staffing-{season-painter,special-day-painter,painter-base}.ts` for editing and retry.

## One pull request

**Red** · Run `pnpm --filter @waitron/<package> exec vitest run <files>` for each layer.
Expect missing links and missing items to leave the editor open. Start each changed test
file with one line naming what that layer checks.

1. **Day box** · Extend the Edit and Show cases in `staffing-month.test.ts`. Check the
   inner links’ names, exact addresses and `data-own-click` on their hosts. Ctrl-click
   leaves the default and box alone without opening in place. Plain click prevents
   navigation, closes the box and opens once. Keep `pressBoxButton`’s label lookup
   and exercise the inner anchor.
2. **Other links** · Check the addresses and `data-own-click` for Staffing needs in
   `rota-screen.test.ts` and Week’s Paint, Edit or Show and setup’s Paint in the
   existing Rota view tests. Share the click checks above.
3. **Direct entry** · In `rota-screen.test.ts` mount each rendered address and check
   the requested editor, id and area. Keep the existing read-only and direct Close checks.
4. **Dashboard** · In `apps/dashboard/src/dashboard-app.search-modules.test.ts`
   check that Back after opening from a day returns to the original Month and area.

**Green** · In `staffing-month.ts` reuse `#openPainter`’s parameters for the two
`wt-button` links. Set `href` with `rotaPath("month", params)` and `data-own-click`.
For links, let `leftToBrowser` pass modified clicks through. Prevent the plain click’s
default and keep the existing open after the box closes. Only in-place opens add `back`.

- `/rota/view/month/month/2026-12/area/station%3Ast-kitchen/painter/season/season/autumn`
- `/rota/view/month/month/2026-12/painter/special-day/special-day/sd-eve`

Apply the same link handling to Staffing needs, Week and setup. Keep each action’s
month and area and use `keepPainterOrigin` for Back.

**Deleted items (§4.3)** · On an opening read that returns `season.not_found` or
`special_day.not_found`, have the painter tell Rota to replace the editor address
with Month and show the note there in English, Spanish and Galician. Keep retry for
other read failures and leave save failures alone. Check the address and note in
`rota-screen.test.ts`. List the changed opening checks in the PR under Changed test checks
(`staffing-season-painter.test.ts:689–702` and `staffing-special-day-painter.test.ts:531–541`).

Rerun with `staffing-month.a11y.test.ts`. Update `apps/server/src/guide/{en,es}/staff.md#rota`
and both A1844 entries in `docs/backlog.md` and `docs/backlog/dashboard.md`.

**PR pictures** · Check 390 and 1440 px in one language and theme. Check plain clicks
and opening in another tab. Keep captures local for lane P’s review before landing.

**Estimate** · Product +45–60/−10 lines. Tests +100–130.
