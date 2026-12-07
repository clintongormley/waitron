# A1907 shared display dates

Staff see the same date, range or time format wherever it serves the same purpose. Each screen supplies its existing date, language and time zone to a named function in `packages/shared/src/date-time.ts`.

## Current design

- `DESIGN.md` → Formats, Month title through Business day. Owner, 7 Dec 12:07, “Use these (Recommended)” in `desk/done/20261207-1110-h-a1907-dates.md`. The approved text examples are the date-format reference, including where an older picture shows different text. For timestamps, use Round 3 decision 1 in `2026-12-02-one-of-each-ui-design.md`, approved 2 Dec and confirmed 7 Dec.
- Keep the controls from that spec’s Round 11 and the approved #5453 stepper, 7 Dec. Use the Current drawings for Calendar (`2026-11-29-calendar-colour`, Calendar spec §3, 29 Nov), My hours (till `ca`–`ce`, redesign §§7.14–7.15, 27 Nov, and `hX-dash-my-hours-1440.png`, Round 13, 2 Dec), and report filters (`option-dates-A.png`, Round 11, 2 Dec).

## Pieces used

- Move the month and week formatting from `packages/ui/src/period-title.ts` into shared. Reuse its nonbreaking range spaces in `formatDateRange(from, to, locale)` for inclusive weeks and closed filters. Keep `formatMonthTitle(month, locale)` for headings and `formatMonthInSentence(month, locale)` for prose. `period-stepper.ts` and `wt-date-range-filter.ts` still draw the controls.
- Reuse `formatAbsoluteDate`, `formatDayAndMonth`, `formatRecentMinute`, `formatRecentDate`, `formatClockTime`, `formatRelativeDay`, `formatBusinessDate` and `wt-relative-time.ts`. Exact clock, deadline and audit times keep their precision and zone. Mail retains absolute times so the words still give the same date when read later.

## Build and check

1. Move `period-title.test.ts` assertions to `packages/shared/src/date-time.test.ts`. Pin December titles, `7 – 13 Dec 2026` / `7–13 dic 2026`, New Year and dates west of UTC. All staff displays use British English for `en`/`en-US`, Spain Spanish for `es`, and the supplied Catalan or Valencian locale. Test the mapped tags and the September `Sep` / `sep` used by #5453 across date, range, business-day and relative forms. Run red then green. Move the UI exports to `packages/shared/src/index.ts` and remove their entries in `scripts/shared-ui-users.test.ts`.
2. Follow the [caller map](2026-12-07-a1907-date-caller-map.md). The watcher will settle its calendar labels and Catalan/Valencian examples before build. Remove `calendarDateFormatter`, dashboard-kit `dateTimeFormat`, venue-service `dateFormat` and workforce `dateWords`. Consolidate `formatCalendarDay` into `formatAbsoluteDate`. Preserve the camera’s saved name, native inputs, paper, exports, fiscal data and time calculations. Check single, closed and open bounds in `wt-date-range-filter.test.ts` and run affected existing tests.
3. Keep the existing raw-call scan in `scripts/display-date-time.test.ts`. Reject `Intl.DateTimeFormatOptions` outside `date-time.ts` except the map’s two named files, and in any public formatter signature. The syntax check can miss inline or inferred option types. Prove it with a temporary product caller that declares open options. Check Calendar, My hours and a range filter in English and Spanish, both themes, phone and desktop. Update the shared pieces and design-system guides and give Lane P `Design rule change:` lines.

Estimate about 600 added and 400 removed product lines and 150 added test lines, in one PR.
