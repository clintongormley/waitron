# Reuse search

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
from #6457, job 155928532643. The measured controls stayed put.

## Change and controls

- [ ] Run `pnpm --filter @waitron/till exec vitest run src/screens/till-station-screen.test.ts -t 'keeps both station messages'`
  with one temporary render frame before **Open**. Confirm the 8 px gap passes and
  the dismissal check fails with −8 px against the measured opening height
  (46 px in CI, 53.59375 px in the repeated local run).
- [ ] After the unchanged gap check, poll `getComputedStyle(screen).paddingBottom` in
  pixels. On each attempt subtract both live banner heights and expect the remainder
  to match `--wt-space-4` plus twice `--wt-space-2` (16 + 8 + 8 px). Only then record
  `scrollHeight` and `openingHeight`.
- [ ] Rerun with the extra frame, then remove it and run the whole file without `-t`.
  Keep every dismissal assertion unchanged. Only the opening banner disappears,
  the height drops by at least its full measured height, and focus returns to **Open**.

## Files and exclusions

Change only `apps/till/src/screens/till-station-screen.test.ts`. Estimated lines added/removed
are production +0/−0, test +9/−0 and support +0/−0, excluding this plan. Link this plan from A2037 in
`docs/backlog.md`. No fixed delay, shared helper or layout change. Keep the fix in its own PR and land after CI passes.
