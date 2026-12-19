# A1844 · Open saved staffing from Rota Month in another tab

## Reuse search

[Rollout](2026-12-04-d-a1844-dashboard-item-links.md) · At `6a03a4c8bb`, start in
`packages/staffing/src/dashboard/`. Calendar files below live in `packages/venue-service/src/dashboard/`.

- `staffing-month.ts:351–378,551–602`, `rota-path.ts` and `rota-screen.ts:170–195,342–373`
  led to `rotaPath`, `keepPainterOrigin` and `closeLinkedPainter`. Reuse all three.
  The Calendar shortcut in `index.ts` accepts departments only. Month also takes stations.
- Searching for `data-own-click`, `leftToBrowser` and `followDayLink` found Calendar’s
  day links and season chips. Share their handler and keep the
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

1. **Day box** · `staffing-month.test.ts` · “Edit and Show link to the saved staffing”.
   Check native link names and addresses. On Christmas Eve a writer gets one editor link,
   a viewer both, special day first. Cover no season, no area and 30 November in December’s
   grid. Ctrl-click leaves the box open and the browser free to act. Click or Enter closes
   it, restores day focus and opens once, even during refresh. Keep Week’s Monday and area checks.
2. **Direct entry** · `rota-screen.test.ts` · Extend “shows a linked %s painter beside Month”
   with both copied links. Check id, month, area, viewing with `venue.view` and editing
   with `schedule.manage` too. Close or Escape replaces the address with that Month and area.
3. **Dashboard** · `apps/dashboard/src/dashboard-app.search-modules.test.ts` · “Back closes
   staffing opened from a day”. Supply a week of dates. Check one `pushState` with the
   original address in `back`, Back to that Month and Forward to the editor. Check Keep
   preserves a draft and Discard lets Back finish.

**Green** · Move `followDayLink` from Calendar’s private `opening-hours-day.ts` to the shared
`opening-hours-paths.ts`. Update both Calendar callers, including `season-chips.ts`.
In `staffing-month.ts` reuse `#openPainter`’s parameters for the two `wt-button` links.
Set `href` with `rotaPath("month", params)` and `data-own-click`. Wrap `act` in `followDayLink`
so only in-place opens add `back` through `open("staffing", params)` after the box closes.

- `/rota/view/month/month/2026-12/area/station%3Ast-kitchen/painter/season/season/autumn`
- `/rota/view/month/month/2026-12/painter/special-day/special-day/sd-eve`

**Existing limit** · Missing items keep the editor’s failed-read panel and Try again
(`staffing-season-painter.test.ts:689–702`, `staffing-special-day-painter.test.ts:531–541`).
Leave §4.3’s return to Month with a reason open. Keep permissions, reads and history unchanged.

Rerun to green with `staffing-month.a11y.test.ts` and venue-service’s
`season-chips.test.ts` and `opening-hours-screen.week.test.ts`.
Update `apps/server/src/guide/{en,es}/staff.md#rota`,
A1844 in `docs/backlog{,/dashboard}.md` and the helper location in
`docs/developers/{shared-pieces,design-system}.md`.

**PR pictures** · Show both roles and opened editors in English and Spanish, light and dark,
390 and 1440 px. Keep captures local, outside Git and Drive. Try Ctrl/Cmd-click, middle-click,
Open in new tab, Copy link, drag to a tab and phone hold. Keep native drag and hold.

**Estimate** · Product +25–40/−15–25 lines. Tests +80–120/−5–10.
