# A1801 · Finish Dashboard date labels and midnight refresh

A print queued at 23:59 reads **Today 23:59**, then **Yesterday 23:59** on the open page. Other dated activity follows the same rule in its display zone. [Backlog](../../backlog.md) · [Round 3 wording](../specs/2026-12-02-one-of-each-ui-design.md#round-3--how-dates-and-times-read-a1801) · [Earlier slices](2026-12-02-a1801-date-time.md).

## 1. Printers, Box status, period labels and browser midnight

Paths in this section are under `apps/dashboard/src/` unless stated otherwise.

- Use `formatRecentMinute` in `screens/printers-screen.ts` for last seen, discovery, pairing requests, last print and job times. Reuse its null-aware `#timestamp`. Keep the pairing countdown, missing states, table keys, filters and raw timestamp sorts.
- Use the formatter in `screens/box-status-{rows,screen}.ts` for dated activity and Updated. Keep each timestamp together using the no-break spaces in `packages/dashboard-kit/src/alert-messages.ts`. Keep the absolute readings for clock comparisons and the confirmation seconds.
- Use `calendarDateFormatter` in `hours-format.ts`, `tax-office-download.ts` and `screens/{cloud-billing-day,vat-return-screen}.ts` for period display. Preserve the existing month, range and pending labels and Cloud’s UTC last-included-date calculation.
- Reuse Box status’s `ChangeObserver` with `subscribeLocalDay` in Printers, `screens/{orders,backup,cloud-services,devices,demo-printer,email,profile,servers}-screen.ts`, `screens/stream-settings-panel.ts` and `widgets/{order-detail-dialog,invoice-customer-dialog,print-job-preview,backup-settings-evidence}.ts`. Redraw the existing snapshot, including date-only labels already shown as Today or Yesterday.

**Checks first.** `screens/printers-screen.test.ts` checks English and Spanish midnight rollover with saved choices and read count intact. `screens/box-status-screen.test.ts` checks Updated and keeps its wrapping and clock checks. Pin time in `screens/box-status-rows{,.tax}.test.ts`. `screens/orders-screen.test.ts` checks an existing date label at midnight without another query. Run `screens/{attendance-corrections-screen.hours,cloud-billing-day,vat-return-screen}.test.ts` and `tax-office-download.test.ts` for period formatting. Shrink the direct-formatting list in `scripts/display-date-time.test.ts`, run `scripts/shared-display-clocks.test.ts`, and check the English and Spanish guides against the labels. Estimate **2 h 45 min**, +85–125 production, +100–155 test lines.

## 2. Midnight in the displayed time zone

Extend `subscribeLocalDay(listener, timeZone?)` in `packages/shared/src/date-time.ts` to share one timer per active zone. Reuse the next-day search in `packages/ui/src/components/wt-relative-time.ts`. Catch up when the tab returns and stop the timer when its last listener leaves. Add `apps/dashboard/src/display-day-observer.ts` to follow the zones currently rendered by a screen and dispose subscriptions on disconnect.

Use the existing formatter zones in Dashboard `screens/{diagnostics,handover-intervals,attendance-corrections,dashboard-sales}-screen.ts` and `widgets/{hours-record,menu-publications,drawer-close-history,backup-audit}.ts`, including screens with several zones. Keep Diagnostics seconds, time-only lines for today and search over the rendered text.

**Checks first.** `packages/shared/src/date-time.test.ts` checks zone midnight, a clock-change day, tab return and cleanup. Keep the existing cadence and countdown checks in `packages/ui/src/components/wt-relative-time.test.ts`. Dashboard’s `screens/{diagnostics-screen,handover-intervals-screen}.test.ts` prove that paused logs and both handover tables redraw in their own zones without another read. Estimate **2 h 40 min**, +90–135 production, +65–105 test lines.

Keep fixed dates, business days, range selection, clock comparisons, recorded offsets, data formats and exports. Run new assertions red before each edit, then green. Narrow `docs/backlog.md` after slice 1 and retire the entry after slice 2.
