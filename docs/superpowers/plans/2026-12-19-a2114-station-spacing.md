# A2114 · Wait for both station messages before measuring the space they release

## Reuse search

- `rg -n 'keeps both station|expect\.poll|scrollHeight' apps/till/src/screens/till-station-screen.test.ts`
  found the existing 390 × 844 case at line 5514. Reuse its two banners, `.screen` and
  `expect.poll` to check the space the browser actually reserves.
- `rg -n -- '--board-messages|--opening-messages' apps/till/src` found `boardRoom` in
  `widgets/refusal-box.ts` and the padding rule in `screens/kitchen-screen-layout.ts`.
  The board measurement alone positions the opening banner. Each banner independently
  adds its height and one `--wt-space-2` to the screen’s bottom padding.
- `rg -n 'A2114|A2037|A placement check' docs/backlog.md docs/backlog docs/developers/testing-guide.md`
  found A2037 in `docs/backlog.md` and no A2114 entry. Follow the [testing guide](../../developers/testing-guide.md#a-placement-check-measures-a-box-at-its-final-size-with-room-for-cis-fonts)
  and measure after the content has set the size.

## A2114 finish line

“keeps both station messages visible when a bump and reopening fail” passes whether you
press **Open** immediately or let the board render first. In lane F’s reproduction on
`92b0441c05`, the queue and control tops stayed at 148 px and scroll stayed at 0 while
`scrollHeight` grew from 390 to 459 px. The early measurement reproduced the −8 px drop
from #6457, job 155928532643. The 8 px gap already matched because the board had
rendered. At 390 px the opening stack’s ResizeObserver had yet to set
`--opening-messages`. From 452 to 459 the opening measurement grew from 46 to
53.59375 px while the board measurement held at 53.59375 px. This changed the room
below the queue. We saw no movement of the queue or control on this unscrolled screen.
At 390 × 340, all 30 samples kept the document scrolled 50 px and both tops at 98 px.
The test can read the height before the opening stack reports its size. The browser
runs the ResizeObserver after layout and before painting, so the first frame with the
message already has room for it, scrolled or not. The banner inserts its message on
the second animation frame so screen readers can announce it
(`packages/ui/src/components/wt-banner.ts:96–109,149`). The text can make each banner taller.

## Change and controls

- [ ] Run `pnpm --filter @waitron/till exec vitest run src/screens/till-station-screen.test.ts -t 'keeps both station messages'`
  with one temporary render frame before **Open**. Confirm the 8 px gap passes and
  the dismissal check fails with −8 px against the measured opening height
  (46 px in CI, 53.59375 px in the repeated local run).
- [ ] After the unchanged gap check, wait for both message slots, then poll
  `getComputedStyle(screen).paddingBottom` in
  pixels. On each attempt subtract the live heights of both banners’ closest
  `[data-local-refusals]` stacks. Compare the remainder with the computed value of
  `--wt-space-4` plus twice `--wt-space-2` using `toBeCloseTo(expected, 0)` for fractional
  pixels. Only then record
  `scrollHeight` and `openingHeight`.
- [ ] Rerun with the extra frame, then remove it and run the whole file without `-t`.
  Keep every dismissal assertion unchanged. Only the opening banner disappears,
  the height drops by at least its full measured height, and focus returns to **Open**.

## Files and exclusions

Change the existing case in `apps/till/src/screens/till-station-screen.test.ts`. Estimated lines added/removed
are production +0/−0, test +12/−0 and support +0/−0, excluding this plan. No fixed delay, shared helper or layout change. Keep the fix in its own PR and land after CI passes.
