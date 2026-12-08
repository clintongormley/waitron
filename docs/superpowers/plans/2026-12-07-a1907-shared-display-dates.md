# A1907 shared display dates

Staff see the same date, range or time format wherever it serves the same purpose. Each screen supplies its existing date, language and time zone to a named function in `packages/shared/src/date-time.ts`.

## Current design

- `DESIGN.md` → Formats, Month title through Business day. Owner, 7 Dec 12:07, “Use these (Recommended)” in `desk/done/20261207-1110-h-a1907-dates.md`. The approved text examples are the date-format reference, including where an older picture shows different text. For timestamps, use Round 3 decision 1 in `2026-12-02-one-of-each-ui-design.md`, approved 2 Dec and confirmed 7 Dec.
- Keep the controls from that spec’s Round 11 and the approved #5453 stepper, 7 Dec. Use the Current drawings for Calendar (`2026-11-29-calendar-colour`, Calendar spec §3, 29 Nov), My hours (till `ca`–`ce`, redesign §§7.14–7.15, 27 Nov, and `hX-dash-my-hours-1440.png`, Round 13, 2 Dec), and report filters (`option-dates-A.png`, Round 11, 2 Dec).

## Pieces used

- Move the month and week formatting from `packages/ui/src/period-title.ts` into shared. Reuse its nonbreaking range spaces in `formatDateRange(from, to, locale)` for inclusive weeks and closed filters. Keep `formatMonthTitle(month, locale)` for headings and `formatMonthInSentence(month, locale)` for prose. `period-stepper.ts` and `wt-date-range-filter.ts` still draw the controls.
- Reuse `formatAbsoluteDate`, `formatDayAndMonth`, `formatRecentMinute`, `formatRecentDate`, `formatClockTime`, `formatRelativeDay`, `formatBusinessDate` and `wt-relative-time.ts`. Exact clock, deadline and audit times keep their precision and zone. Mail retains absolute times so the words still give the same date when read later.

## Build and check

The watcher cleared this plan on 7 Dec at 21:40, with the sizing follow-up at 22:01, inside the owner’s 12:07 choice. Each pull request works on its own.

1. **PR 1, common formats and guard.** Move `period-title.test.ts` cases to `packages/shared/src/date-time.test.ts` and move the title functions to shared. Use `en-GB` for `en`/`en-US`, `es-ES` for `es`, and the selected Catalan or Valencian locale. Pin the December titles, inclusive ranges across New Year, civil dates west of UTC and `Sep` / `sep` across the named displays. Apply the [caller map](2026-12-07-a1907-date-caller-map.md) except the label work listed for PR 2. Keep absolute dates, times and existing zones in email. Keep saved image names, native inputs, paper, exports, fiscal data and time calculations as today. Check the range filter’s closed, single and open bounds and run the affected tests. The guard keeps its raw-call scan and also catches explicit `Intl.DateTimeFormatOptions` and the old formatter imports. List the deferred sources by path and count. Prove the new check with a temporary product caller. Check My hours and a range filter in English and Spanish, both themes, phone and desktop. Update the shared pieces and design-system guides and give Lane P `Design rule change:` lines, including the email rule. Estimate 400 added and 400 removed production lines, 120 added and 70 removed test lines.
2. **PR 2, calendar and attendance.** Keep weekday column labels, day-number cells, stand-alone months where the year is already shown, cell names read aloud and VAT’s month name under the year. Use the trading-day form for whole-day headings, including the phone split, Calendar, Hours day and attendance. See the [deferred caller rows](2026-12-07-a1907-date-caller-map.md#pr-2-calendar-and-attendance-labels). Remove the open formatter and the temporary guard entries. Run the affected tests. Give Lane P before-and-after pictures of Calendar, Hours day and attendance, then get the owner’s decision on the pictures before landing. Estimate 210 added and 210 removed production lines, 65 added and 35 removed test lines.

On 8 Dec at 01:05, the watcher asked for the whole phone Calendar date to be one title and one button. This replaces the phone heading split in the caller map. The date still opens the same day.
