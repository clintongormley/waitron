# A1907 shared display dates

Staff see the same date, range or time format wherever it serves the same purpose. Each screen supplies its existing date, language and time zone to a named function in `packages/shared/src/date-time.ts`.

## Current design

- `DESIGN.md` → Formats, Month title through Business day. Owner, 7 Dec 12:07, “Use these (Recommended)” in `desk/done/20261207-1110-h-a1907-dates.md`. The approved text examples are the date-format reference, including where an older picture shows different text. For timestamps, use Round 3 decision 1 in `2026-12-02-one-of-each-ui-design.md`, approved 2 Dec and confirmed 7 Dec.
- Keep the controls from that spec’s Round 11 and the approved #5453 stepper, 7 Dec. Use the Current drawings for Calendar (`2026-11-29-calendar-colour`, Calendar spec §3, 29 Nov), My hours (till `ca`–`ce`, redesign §§7.14–7.15, 27 Nov, and `hX-dash-my-hours-1440.png`, Round 13, 2 Dec), and report filters (`option-dates-A.png`, Round 11, 2 Dec).

## Pieces used

- Reuse `packages/ui/src/period-title.ts`’s month and week formatting in shared, including the stepper’s line breaks. Keep `period-stepper.ts` and `components/wt-date-range-filter.ts` for their controls. Use the same `formatDateRange(from, to, locale)` for inclusive weeks and closed filters, and `formatMonthTitle(month, locale)` for headings. Retain `formatMonthInSentence(month, locale)` for prose.
- Reuse `formatAbsoluteDate`, `formatDayAndMonth`, `formatRecentMinute`, `formatRecentDate`, `formatClockTime`, `formatRelativeDay` and `formatBusinessDate` in `date-time.ts`; keep `wt-relative-time.ts` for live labels. Move existing month-only, weekday and calendar cell names into named shared functions where callers need those labels. `rg -n 'calendarDateFormatter|dateTimeFormat' apps packages` finds the open-option paths.

## Build and check

1. In `packages/shared/src/date-time.test.ts` pin December’s titles, `7 – 13 Dec 2026` / `7–13 dic 2026`, a range across New Year, and date-only values west of UTC. Carry the assertions in `packages/ui/src/period-title.test.ts` to their new owner. Run these before and after the change. Export the named functions through `packages/shared/src/index.ts` and reuse its cached calendar formatting.
2. Move the `calendarDateFormatter` and `dateTimeFormat` callers to named formats, including the wrappers in `packages/venue-service/src/dashboard/hours-view.ts`, `packages/workforce/src/hours-ui/hours-view.ts` and `packages/dashboard-kit/src/date-format.ts`. Recheck Lane H’s display inventory against the current tree. Use the approved forms on ordinary dates and timestamps in dashboard, till, kitchen, Setup and mail. Keep paper, fiscal, export and stored formats, native date fields, spoken calendar names and explicit clock, deadline and audit precision. Check the filter’s single, closed and open ranges in `wt-date-range-filter.test.ts` and run affected existing tests.
3. Remove the open exports and extend `scripts/display-date-time.test.ts` to detect those imports and caller-chosen date display options. Show it red with a temporary product caller and green after removal. Keep named exceptions for the existing machine and special outputs. Check Calendar, My hours and a range filter in English and Spanish, both themes, at phone and desktop widths. Update the shared pieces and design-system guides with examples and record `Design rule change:` in the PR for Lane P.

Estimate about 600 added and 400 removed product lines and 150 added test lines, in one PR.
