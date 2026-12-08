# A1913 · Write attendance previews in minutes

When the shared attendance editor previews zero worked time, staff read “Worked would be 0 minutes.” or “El tiempo trabajado sería de 0 minutos.” The manager’s visible line and screen reader announcement give the same total. This cut follows the watcher’s 8 Dec 01:05 instruction for A1913.

## Current design

- The approved till attendance frames are `cc` in `cc-light.html` and `cc-dark.html`, with the [till spec §7.14–7.15](../specs/2026-11-26-till-handheld-redesign-design.md#715-pass-3-how-clocking-in-hours-the-drawer-and-floats-look), approved 27 Nov. The dashboard shares the editor under [one-of-each Round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817), approved 2 Dec. Use the dashboard manager editor on main for its frame. Apply the 7 Dec owner decision “Yes, the shared ones everywhere (Recommended)” in [Durations](../../../DESIGN.md#durations). The later format rule supplies the wording for this cut.

## Pieces used

- `packages/workforce/src/hours-ui/attendance-correction-dialog.ts` owns the worked sentence, its live region and the existing shift and reason fields. It uses `packages/ui/src/components/wt-dialog.ts` and the existing `wt-top-bar`, `wt-input`, `wt-combobox`, `wt-textarea` and `wt-button` from `packages/ui/src/components/`.
- `packages/shared/src/duration-format.ts` supplies `formatDayLength` for standalone totals and `formatDuration` for sentences. `rg -n 'formatDuration\(|formatDayLength\(' apps packages` found these two forms on the relevant screens. The existing sentence formatter defaults to seconds even at zero. Give it an optional zero unit so the form can ask for the unit it records.

## Build and checks

1. In `packages/workforce/src/hours-ui/attendance-correction-dialog.test.ts`, mount a manager request for the unpaired `automatic-out` in `hoursDay()`. Use `dayRequest` with `direction: "worker_request"` and a proposed clock-out at `2026-10-14T16:00:00.000Z`, with a 120-minute offset, on the fixture’s work date. Assert the exact zero-minute sentence on the visible line and in `.spoken-total`, in English and Spanish. Run `pnpm --filter @waitron/workforce exec vitest run src/hours-ui/attendance-correction-dialog.test.ts` and see the new cases fail on seconds. In `packages/shared/src/duration-format.test.ts`, pin the optional minute wording at zero and keep the existing cases for elapsed seconds and nonzero durations. Run `pnpm --filter @waitron/shared exec vitest run src/duration-format.test.ts` and see the new assertion fail.
2. Add `zeroUnit: "second" | "minute" = "second"` to `formatDuration` in `packages/shared/src/duration-format.ts`. Use its existing localised unit formatter at zero. In `attendance-correction-dialog.ts`, build the sentence once through a local `workedSentence` helper that passes `"minute"`. Use the helper for the worker and manager previews and reuse the manager’s sentence for its visible and spoken lines. The form’s actions and total calculation are outside this cut. The To approve list’s spoken total in `hours-approval-queue.ts` is a separate caller for the watcher to consider.
3. Re-run both files. The browser case guards the zero-minute display by failing when the old formatter call is restored. Look at the existing editor at phone and desktop widths in English and Spanish, light and dark. Name the applied Durations rule and the checks in the PR and update `docs/backlog.md` for the shared Hours work. Estimate 15 production lines and 30 test lines.
