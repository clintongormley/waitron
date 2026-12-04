# A1812 date range filters

Staff choose dates from the same chip in Find a bill and dashboard reports. The owner chose
“A: the till's chip (Recommended)” on 2 December in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`.
The [Round 11 spec](../specs/2026-12-02-one-of-each-ui-design.md#round-11--delete-questions-date-filters-a-field-per-language-printer-choosers-a1812)
names the screens and `option-dates-A.png`. Build on main in two pull requests. The first delivers
Find a bill and both Invoice filters. The second brings Sales and takings, Orders and Adjustments
onto the same chip. Period steppers, single-day fields and VAT periods are separate.

## First pull request

1. Move the existing `findBillChip` template and trigger styles from `find-bill-sheets.ts` to a
   choice-chip helper in `packages/ui/src/components/`. The till's Staff and Kind keep using it.
   `wt-date-range-filter.ts` composes that trigger, `wt-row-actions` and two `wt-input` date fields.
   Keep the till sheet. The anchored dashboard menu shows its heading and uses `actionChoiceCheck()`.
   Callers pass the heading, locale, `{key, label}` choices, selected key, and From and To field
   descriptions (name, label, value, required, error). Custom reveals the fields under the chip.
   Use `formatDayAndMonth` for a valid range and `formatAbsoluteDate` across years. Use localized
   From or Until text for a single optional bound. Include the visible range in its accessible name
   and distinguish Issued from Operation in the labels. Send `wt-date-preset` (`{key}`) and
   `wt-date-edit` (`{field, value}`) once across the shadow root. Screens own date rules and requests.
2. In `till-find-bill-screen.ts`, keep all seven choices, server presets, draft dates and request
   timing. The custom chip names the chosen dates. In `tax-office-screen.ts`, Issued offers This
   month, Last month and From / To. Operation offers Any date, This month and From / To. Apply
   both preset bounds together via the current query path. Keep the existing browser-local calendar
   for Invoice month choices. Seed From / To with the active values. Allow either Operation bound
   alone, and clear both when Any date is selected. Derive checked choices from the existing URL
   values on load and Back, matching preset bounds before falling back to Custom. Keep the month
   download tied to Issued from. Keep Invoice Kind in its existing dropdown and flag this in the
   picture note. Update the till and dashboard strings and the English and Spanish `table-service`
   and `invoices` guides, shared catalogue, workbench, design system and A1812 backlog.
3. Write failing Chromium checks first in `wt-date-range-filter.test.ts` for the checked choice,
   custom fields, event count and token styling. Add sibling axe and forced-colour checks. Keep
   the assertions in `till-find-bill-screen.test.ts` for presets and custom request bodies. In
   `tax-office-screen.test.ts`, cover a preset across a year boundary, Back with an explicit range,
   one-sided Operation and the month download. Run changed suites and scoped typechecks. Show menu
   and custom states against the approved picture at phone and desktop widths in both themes and
   languages. Landing waits for the owner's decision on the pictures.

Estimate 205–290 product lines added and 70–120 removed, plus 120–180 test lines added and 35–75
removed. Budget three hours to open. Use two Claude run-it reviews for the shared component.

## Follow-up

Plan Sales (`dashboard-sales-screen.ts`), Orders (`orders-screen.ts`) and Adjustments
(`adjustment-report-screen.ts`) together after the first slice. Show the resolved business date.
Use venue dates for their calendar presets. Sales re-reads the business day through its overview
read to reset. Orders sets `anyDate=true` and clears both bounds for Any date. Returning to the
business day clears both bounds and `anyDate`. Keep report and export range assertions, address
restore, and matching Adjustment report and entry ranges. Show any existing single-choice dropdowns
kept alongside the chip in the comparison. Update the Sales help wording and both sales guides.
