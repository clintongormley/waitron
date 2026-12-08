# A1907 caller map

8 Dec follow-up. The watcher’s 01:05 ruling makes the whole phone Calendar date one button.
The 01:19 ruling adds the month to each finished day in To approve. Both use
`formatBusinessDate`. These rulings supersede the phone split and the weekday-and-day-only
finished row below.

This supplements the one-page plan. The base is `522bbac5ce54a8ec2ff5425965ab2b818cb33c73`, including #5453 and #5511. Lane H’s `receipts/a1907-dates/sources.md` covers the broader display inventory. The current search includes calls through the local wrappers.

`rg -n 'DateTimeFormatOptions|\bdateWords\(|\bcalendarDateFormatter\(|\bdateTimeFormat\(' apps packages -g '*.ts' -g '!*.test.ts'`

`rg -n '\bdateFormat\(|\bdateAroundDay\(' packages/{venue-service,staffing}/src/dashboard -g '*.ts' -g '!*.test.ts'`

| Caller on the base | Format to use |
| --- | --- |
| `packages/ui/src/period-title.ts` and its users in Hours, My hours, Rota, Calendar, `calendar-selection.ts` and `hours-record.ts` | Move all three existing formatters to shared. Use `formatDateRange` for the same inclusive dates and `formatMonthTitle` or `formatMonthInSentence` in the same context. Preserve the week title's wrap after the dash. |
| `packages/ui/src/components/wt-date-range-filter.ts` | Closed range uses `formatDateRange`. Equal bounds show one `formatAbsoluteDate`. Keep the shared absolute date and existing words on open bounds. Invalid inputs keep the preset text. |
| `apps/dashboard/src/hours-format.ts` `requestedPeriodLabel` | `formatAbsoluteDate` on its ordinary date branch. The current week and month branches use the shared range and title. |
| `apps/dashboard/src/screens/cloud-billing-day.ts` | `formatAbsoluteDate` for the last included UTC calendar date. Keep the existing subtraction of one calendar day, including at a month or year boundary. |
| `apps/dashboard/src/tax-office-download.ts` | `formatMonthInSentence` for the month inside Invoices actions and notices. |
| `apps/dashboard/src/screens/vat-return-screen.ts` | Use the existing month-only format from Calendar for its month picker, which already shows the year separately. Watcher decision below. |
| `apps/dashboard/src/widgets/my-hours-panel.ts` `#questionStrip` | `formatBusinessDate` for the automatic clock-out notice, which supplies the question’s `businessDay`. |
| `apps/dashboard/src/widgets/recovery-pack-words.ts` | `formatDayAndMonth` for `packDate`, projecting the instant into the existing venue zone first. `formatAbsoluteDate` for `longDate` in the same zone. The saved pack’s text is separate. |
| `apps/dashboard/src/widgets/recovery-pack-dialog.ts` `#body` | `formatAbsoluteTime` for the verified backup’s timestamp in the existing display zone. The watcher confirmed on 7 Dec at 23:22 that the sentence names an exact event. |
| `apps/till/src/i18n/codes.ts` `soldInvoice`, `apps/till/src/widgets/bill-payments-list.ts` `advanceTicket` | `formatAbsoluteDate` on the till text using the same issue day and validation. The latter is also named in `docs/superpowers/plans/2026-12-05-adviser-advances-piece4.md:309`. |
| `apps/till/src/screens/find-bill-row.ts` `rowTime` | `formatClockTime` today and `formatRecentDate` for earlier days. Retire the separate one-to-six-day weekday path so yesterday reads “Yesterday” or “Ayer”. |
| `packages/workforce/src/hours-ui/time.ts` | Keep the long weekday/date caption used in the existing Hours view through the fixed calendar heading, subject to the watcher decision below. Keep stored offset formatting for time audit. |
| `packages/workforce/src/hours-ui/attendance-correction-dialog.ts` | Keep the short weekday/day title and the long weekday/day Back label through fixed shared labels, subject to the watcher decision below. |
| `packages/workforce/src/hours-ui/hours-day-dialog.ts` | Same long weekday/day/month heading as the existing Calendar and Hours day views, subject to the watcher decision below. |
| `packages/workforce/src/hours-ui/hours-approval-queue.ts` | `formatBusinessDate` for the full trading day caption. The in-week weekday/day caption uses the same fixed short label as My hours and Rota, subject to the watcher decision below. |
| `packages/workforce/src/hours-ui/hours-view.ts` | Shared weekday label, `formatDayAndMonth` where Dashboard shows the month, and the same day-number label as Rota where the till’s week already shows it. Payroll closed-through date uses `formatAbsoluteDate`. Remove `dateWords`. |
| `packages/venue-service/src/dashboard/hours-view.ts` | `formatBusinessDate` for `formatDayHeading`, `formatAbsoluteDate` for an ordinary day with year, and `formatDayAndMonth` where the year is in view. Delete the unused `formatDayMonthYear`. Keep the leap-day anchor for recurring month/day. Share month-only and weekday labels with VAT and Rota. Keep full spoken dates, day-number parts for Calendar cells and split heading parts for the phone, subject to the watcher decision below. Notices with weekday and date use the approved Single day format when they refer to one civil date. |
| `packages/venue-service/src/dashboard/opening-hours-day.ts`, `opening-hours-month.ts`, `opening-hours-year.ts`, `packages/staffing/src/dashboard/staffing-month.ts` | Use the fixed calendar heading and cell-part converters. Remove the date options argument from `dateAroundDay` and the staffing calendar cell; the existing contexts still choose weekday form through their named label. |
| `packages/staffing/src/dashboard/format.ts`, `rota-view.ts`, `rota-day.ts`, `rota-by-area.ts`, `staffing-season-painter.ts` | `formatBusinessDate` for the full trading day. Use fixed weekday and day-number labels for grid heads and weekday/day captions. The season editor uses the full weekday label. |
| Dashboard About, `apps/server/src/monthly-hours-reminder.ts`, account and security mails | About uses `formatAbsoluteDate`. The Hours reminder uses `formatMonthInSentence`. Emails retain fixed event and deadline times through `formatAbsoluteTime` and `formatZoneName` where they show the zone. Preserve the existing time zone for each event. |
| `packages/shared/src/date-time.ts` `formatCalendarDay`, `packages/dashboard-kit/src/date-format.ts` | Use `formatAbsoluteDate` for all single days. Keep default-dashboard-locale adapters that still have callers. Delete `dateTimeFormat` and its exports. |
| `packages/media/src/dashboard/image-library.ts` | Keep `formatNumericMinute` for the camera's saved image name, which uses the content language. A relative “Today” or “Yesterday” would become part of the name stored on upload. |

## PR 2 calendar and attendance labels

The watcher settled these labels on 7 Dec at 21:40. Keep the calendar parts and spoken labels, and use the trading-day format for whole-day headings. In mixed caller rows above, PR 1 migrates the ordinary dates and title functions. PR 2 migrates the standalone month names, weekday and day-number labels, spoken dates, and the whole-day headings that still need the old formatter.

| Shared function | English / Spanish | Purpose |
| --- | --- | --- |
| `formatMonthName` | `December` / `diciembre` | Month picker and year grid where the year is already shown. Keep the existing title capitalisation in the picker. |
| `formatWeekday` | `M`, `Mon`, `Monday` / `L`, `lun`, `lunes` | Narrow and short column heads, full accessible weekday and season editor choice. |
| `formatDayNumber` | `7` / `7` | Calendar, Rota and the till’s dated week cells. |
| `formatBusinessDate` | `Mon 7 Dec` / `lun 7 dic` | Whole-day headings in Rota, Calendar, Hours and attendance, including the attendance Back date. |
| `formatSpokenDate` | `Monday, 7 December 2026` / `lunes, 7 de diciembre de 2026` | Full accessible calendar cell names. |
| `formatCalendarCellParts`, `formatCalendarDayTitleParts` | `Monday` + `7` + `December` and `Mon 7` + `Dec` / `lunes` + `7` + `diciembre` and `lun, 7` + `dic` | The existing calendar cell and phone heading split. Keep the cell parts. Use the same trading-day text for the phone heading across its parts. |

Catalan and Valencian use the supplied locale, including `Desembre del 2026` for the month title and `dilluns` for the full weekday label. `Intl.DateTimeFormat` on the Mac at this base gives `desembre del 2026` and `dilluns` in both tags. Shared title casing makes the first example a heading. Node also gives `Sept` and `sept` for the abbreviated September month; the recommended display rule uses #5453’s existing `Sep` and `sep` for English and Spanish across the approved forms.

## Existing exceptions for the guard

Preserve the currently documented paper renderers, including the separate recovery pack. Preserve zone calculations and validation (`bookings/src/wall-clock.ts`, shared `time-zone.ts` and `zone-formatters.ts`, `venue-service/src/hours-occurrences.ts`, and the server’s backup and cloud calendar calculations), the fiscal declaration and prescribed file/export forms, native date inputs, exact clock comparison and saved audit offsets. Keep the guard entries only where those sources still use their own formatter. Count the fixed `Intl.DateTimeFormatOptions` types in `packages/orders-sales/src/receipt-dates.ts` and `packages/shared/src/zone-formatters.ts` as explicit exceptions. Keep direct-display enforcement separate from the existing client script embedded in the restore clock page, which shows an exact approved clock comparison. Lane P owns the rulebook updates after the PR describes the format changes.
