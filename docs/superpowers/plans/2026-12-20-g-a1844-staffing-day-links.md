# A1844 · Open saved staffing from Rota Month in another tab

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

## Current design

- [Rota has no approved drawing](../../../DESIGN.md#screens-with-no-approved-drawing).
  Keep main’s day box (owner, 7 Dec 2026). Calendar’s 29 Nov frames cover Opening hours.
- [A1844 §2 D2.6 and §4.4](../specs/2026-12-04-items-open-as-links-design.md), owner,
  4 Dec 2026. Link the named season’s standard week and the saved special day’s staffing.
  **Rota for this week** changes the view. Keep it and the dates as buttons. Leave
  Staffing needs, shifts, Add and day picking alone.

## Pieces used

- Calendar’s `calendar-day-box.ts`, `hours-view.ts` and `season-tint.ts` keep the pop-up,
  dates and colour. `format.ts` and `strings.ts` keep times and labels.
- Keep secondary `packages/ui-core/src/components/wt-button.ts`, Calendar’s `painter-frame.ts`
  and `staffing-{season-painter,special-day-painter,painter-base}.ts` for editing and retry.

## One pull request

**Red** · Run `pnpm --filter @waitron/<package> exec vitest run <files>` for each layer.
Expect missing links. Keep the existing behaviour checks.

1. **Day box** · Extend the Edit and Show cases in `staffing-month.test.ts`. Check the
   inner links’ names, exact addresses and `data-own-click` on their hosts. Ctrl-click
   leaves the default and box alone without opening in place. Plain click prevents
   navigation, closes the box and opens once. Keep `pressBoxButton`’s label lookup
   and exercise the inner anchor. Native links open on Enter. Space stays with the browser.
2. **Direct entry** · In `rota-screen.test.ts` mount each rendered address and check
   the requested editor, id and area. Keep the existing read-only and direct Close checks.
3. **Dashboard** · In `apps/dashboard/src/dashboard-app.search-modules.test.ts`
   check that Back after opening from a day returns to the original Month and area.

**Green** · In `staffing-month.ts` reuse `#openPainter`’s parameters for the two
`wt-button` links. Set `href` with `rotaPath("month", params)` and `data-own-click`.
For links, let `leftToBrowser` pass modified clicks through. Prevent the plain click’s
default and keep the existing open after the box closes. Only in-place opens add `back`.

- `/rota/view/month/month/2026-12/area/station%3Ast-kitchen/painter/season/season/autumn`
- `/rota/view/month/month/2026-12/painter/special-day/special-day/sd-eve`

**Existing limit** · Missing items keep the editor’s failed-read panel and Try again
(`staffing-season-painter.test.ts:689–702`, `staffing-special-day-painter.test.ts:531–541`).
Leave §4.3’s return to Month with a reason open. Keep permissions, reads and history unchanged.

Rerun with `staffing-month.a11y.test.ts`. Update `apps/server/src/guide/{en,es}/staff.md#rota`.
In both `docs/backlog.md` and `docs/backlog/dashboard.md`, keep the missing-item case
and three other entry points under A1844. Staffing needs in the header, Week’s unpainted
area and setup’s Paint action open outside the day box and need their own return paths checked.

**PR pictures** · Compare the day box with main in English and Spanish, light and dark,
390 and 1440 px. Keep captures local, outside Git and Drive. Try Ctrl/Cmd-click, middle-click,
Open in new tab, Copy link, drag to a tab and phone hold. Keep native drag and hold.

**Estimate** · Product +10–15/−4 lines. Tests +40–60/−5.
