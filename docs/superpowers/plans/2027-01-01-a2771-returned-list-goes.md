# A2771 entry 5: the Returned invoices list, the list of past switches and the warning go

Lane O, 1 January 2027. Status: built, not landed. Branch `refactor/o-a2771-returned-list`, on main `0fdc4dddc0`.
Owner, 1 January 2027, 17:58: "Yes, delete all three (Recommended)". The Servers page and the alert for a refusal stay.
Question and answer: `~/waitron-campaign-shared/desk/done/20270101-1614-o-a2771-returned-invoices-and-warning.md`.

**Old box**: the main box that died. **New box**: the spare that took over. **Returned**: sent by the old box to the new one after it came back.

## One thing the owner's question did not say

The page of past switches (**System → Handover intervals**) holds four lists, not two:

| On the page today | After |
| --- | --- |
| The past switches: both boxes, times, reason | goes |
| **Returned invoices** | goes |
| **Bills from before a switch or restore**, with its spreadsheet | **stays**: owner, 30 November (C6, for the accountant) |
| **Payment differences** | **stays**: owner, 22 December ("Yes, list it"); an alert opens it |

So the page stays, with its name, menu entry and address, and loses its two upper lists. For a while "Handover intervals" names a page without intervals. It is not renamed: at 19:08 the owner answered the question whose background says the bills list goes too (`desk/done/20270101-1822-o-a2771-has-this-table-paid.md`), so a new name would last only until that work lands. Whatever is left then gets its name then.

## Before and after

After a switch the old box returns three receipts: €12.00, €30.00 and €8.50.

- **Staff and managers, before:** from the first switch on, Sales and VAT show a warning with a link, for ever. **After:** no warning. On the day the receipts arrive, Sales and the day's report still say "Includes older sales of €50.50 synced from the old box".
- **The accountant, before:** the three receipts are in the ordinary lists and again in Returned invoices. **After:** only in the ordinary lists, once each, with the same amounts.

| Lost | Where it can still be seen |
| --- | --- |
| The three receipts as a list of their own, with a search | **Invoices** and the accountant's spreadsheet list each one, under the old box's series. Nothing there says "returned" |
| A supervisor's view of each returned receipt | Nowhere, by default. The list needed **See reports**, which supervisors hold; **Invoices** needs **See invoices for the tax office**, which only managers hold (`packages/identity/src/permissions.ts:27,32`). They still see the day's total |
| The day each one arrived | The day's total on Sales, when one day is chosen. Not for each receipt, and not for a range of dates |
| Each receipt's place in the filing chain, and its installation name | The stored record. **Fiscal filing** shows the installation name of an invoice it lists |
| When each switch happened, the last sale in the copy, and the typed reason | Nowhere on a screen. It stays stored in `handover_activations` |
| "Takings may be missing" on Sales and VAT **while the old box is still away** | Only its row on **Servers**, which needs **Manage boxes**. A person who may only see reports no longer learns it |
| "Inventory receipt confirmed" | The **Servers** row stops saying **Waiting for the old main box…** |

No amount, invoice, filing or report figure changes.

## Reuse search

Run in the worktree: `git grep` for `returned_invoice_records`, `[rR]eturnedInvoices?`, `handover-intervals`, `handover_intervals`, `handover_warning`, `handoverOutage`, `returned_rows`, `servers#reconciliation`, `handoverActivations`, `correctiveNames`, `onConnectionFailure`.

| Found | Used? |
| --- | --- |
| `returned_rows` (`packages/db/src/schema/returned-rows.ts`): every returned sale, payment, refund and cancellation, with its arrival time. About a dozen product files read it, among them the day's report | **Used** by the refund check, in place of the second list of the same facts |
| `renderFromOldBox` (`apps/dashboard/src/widgets/metric-row.ts`): the "synced from the old box" line on Sales | **Used as it is.** It is why the warning can go |
| `dashboard-copied-bills-list`: draws both lists that stay, with its own loading, failure and retry | **Used**, inside what is left of the page, less the parts that reported failures up to it |
| `correctiveNames` (`apps/server/src/corrective-to-zero.ts`) | **Stays.** The alert for an undelivered receipt reads it too |
| `latestTakeoverFrom`, `emergencyCopyFrom` (`apps/server/src/handover-intervals.ts`) | **Stay.** The wipe and the old box's file read them (entry 4's plan touches the same file) |

## The refund check

**Which.** `reserveTenderRefund` in `apps/server/src/tender-refund-reservation.ts:295-304`. A receipt can come back without its dishes. Without dishes Waitron works out that nothing needs correcting, so a refund made from a bill would give money back with no correction filed. The check refuses: `sale.correction_not_admitted`, reason `missing_lines`.

**Reads today:** `hasReturnedInvoices(tx, saleId)`, that is `returned_invoice_records` joined to the filed records. It is skipped when the fiscal module has no such method.
**Reads after:** `returned_rows`, row id = the sale's id. Same refusal, same place, same transaction, no longer skippable.

**Why no second refund becomes possible.** The return writes the sale and its `returned_rows` line together (`insertReturned`, `packages/fiscal-verifactu/src/handover-return.ts:242`). **Run** in a throwaway copy of main `7762cc8833` with the new read in place (`~/waitron-campaign-o/receipts/a2771/returned-list/`):

- 1,502 existing tests pass (203 in `fiscal-verifactu`, 1,299 in `server`; the plan's reader ran them). In them 638 refund tries reached the check, and the old and new reads never disagreed.
- A €20.00 receipt without dishes, the old box having given back nothing, €5.00 or €20.00, and six tries here (€5.00, €10.00 and €20.00, from the bill and not): all 18 refused, by this check or by `tender.refunded_on_another_box`. Today's code answers the same. **With the check taken out, €5.00 is reserved**, so it is needed. **Corrected, 1 January 2027, on main `83f60529bf`:** since #8196, which lets staff refund what is left of a payment the old box partly refunded, a refund of a receipt the old box had given €5.00 or €20.00 back on is no longer stopped by `tender.refunded_on_another_box`. All 18 are refused with `missing_lines`, so this check is now what stops them (run: "returns a cash kept tip…").
- After each received batch (259 in my run, 349 in the reader's) both lists were compared. Where a sale was in `returned_rows` only, the new check is stricter, and it still acts only when the dishes are missing.
- Two ways were found for a sale to be in the old list only. **A cancellation** of a receipt this box already held: still refused, by `tender.refund_unavailable` (run: six tries, six refusals). **A later correction** of a receipt this box already held: if that receipt also had no dishes, today's check refuses and the new one reserves €5.00 (the reader wrote the rows by hand). Until that correction arrives, today's check gives the same €5.00 too (lane L, run by writing the rows by hand). The reader found no way to reach that: a receipt sold here is stored with its dishes, a copy brings them along, and a receipt returned without them has its `returned_rows` line, which is copied too. Nothing is built for it.

**The proof** is `apps/server/src/return-records.real.test.ts`, "returns a cash kept tip…", and its assertions must stay: a receipt without dishes is refused with `missing_lines`, and, once the dishes are added, the last line gets `tender.refund_needs_correction`. The reader made the check refuse every returned receipt, and in the three test files then run only that last line failed. `invoice-correction-api.test.ts:923` proves nothing here: it gives cash on a correction, which never reaches this check. Its fixture is still corrected to write `returned_rows`, so that it says what it means.

## What goes

Lines counted in the worktree; "about" where part of a file goes.

| Product file | Out |
| --- | --- |
| `apps/dashboard/src/screens/handover-intervals-screen.ts`: all but the title, the guide link and `<dashboard-copied-bills-list>` | about 405 of 451 |
| `apps/dashboard/src/widgets/handover-report-warning.ts` | 120, whole file |
| `apps/dashboard/src/i18n/strings.ts`, `strings/{handover-intervals,sales,sign-in-shell}{,-eu,-gl}.ts`: `returned_invoices.*` 155, `handover_intervals.*` 98 but for the title, time zone and guide words, `handover_warning.*` 44 | about 285 |
| `packages/fiscal-verifactu/src/returned-invoices.ts` (all but `absentInvoiceIds` and `markReturnedInvoices`) | about 89 of 119 |
| `apps/server/src/report-api.ts`: routes `reports/handover-warning`, `reports/returned-invoices`, `reports/handover-intervals` | about 88 |
| `apps/dashboard/src/api/reporting-api.ts`, `live-queries.ts` | about 83 |
| `packages/fiscal/src/backend.ts`, `index.ts`; `packages/fiscal-verifactu/src/backend.ts` | about 46 |
| `apps/dashboard/src/widgets/copied-bills-list.ts`: the parts that reported failures up to the page | about 35 |
| `apps/server/src/handover-intervals.ts`: `readHandoverIntervals` | about 31 |
| `dashboard-sales-screen.ts`, `vat-return-screen.ts`, `boot.ts`, `cloud-remote-management.ts` (three addresses off its list), `dashboard-app.ts` | about 25 |
| **Product** | **about 1,200 out, about 40 in** |

Guides, `servers.md#reconciliation` in English, Spanish, Catalan, Valencian and Galician (there is no Basque guide): about 140 out, 30 in. The heading and anchor stay. **One instruction moves, because it is written nowhere else:** if the old box stopped sending before its return was complete, restart it (English lines 389-392, with the sentence after it on working hours and its link). It goes to the **Waiting for the old main box…** paragraph of `servers.md#old-box-returns`, in all five languages.

**Tests, about 3,200 out, about 170 in.** They go because what they test goes:

- Nearly all of `handover-intervals-screen.test.ts` (1,500) and its `.a11y` (319): the title, the guide link and passing on who may export stay.
- Whole files: `handover-report-warning.test.ts` (136) and its `.a11y` (62), `report-api.handover-intervals.test.ts` (267), `report-api.returned-invoices.test.ts` (207), `boot.returned-invoices.test.ts` (101).
- Parts: `returned-invoices.test.ts` from line 146 (about 290; the three tests that the mark is written stay); four tests in `copied-bills-list.test.ts` on reporting to the page (lines 342, 403, 425, 443); the warning's tests in `dashboard-sales-screen.test.ts` and `vat-return-screen.test.ts`; three in `api/client.test.ts`, one in `api/live-queries.test.ts`; nine rows in `i18n/t.test.ts`; "a returned invoice is found by either form of the number" in `filed-installation.test.ts`; the two stand-in calls in `dashboard-app.test.ts:3658-3668`; in `scripts/staff-catalogues.test.ts`, the cases at 3629-3641, 4557 and 4962 and the key names in the patterns at 3443, 3491, 3621 and 3961.
- **Kept, pointed at another address:** `apps/server/src/cloud-remote.test.ts:377` expects `reports/handover-warning` to answer from outside, and fails once it is off the list (run by the reader). It asks for `reports/overview` instead.
- **Kept, rewritten to ask `correctiveNames` directly:** `returned-corrective-names.test.ts`. Its expected names do not change.
- **Kept, reading the table directly:** two checks in `return-records.real.test.ts` (lines 208 and 618) on which records were marked.
- Three lines leave `apps/server/test-durations.json`.

**Docs in the same change:** `docs/backlog/replication-cloud.md` (lines 42, 55, 471, 600), `docs/backlog.md` (708), `docs/backlog/fiscal.md` (1688), `docs/developers/conventions-data.md` (7136), `design-system.md` (744), `testing-guide.md` (4065).

## What stays, and why

- **The table `returned_invoice_records` and the line that fills it** (about 40 lines). After this nothing shows it; only the backup check still reads it, for broken links. Dropping it changes the database: a new baseline and every venue reset. It goes with the next change in A2771 that alters that baseline (entry 8 or 10).
- **The refusal for a refund on a receipt without dishes.** No check on an incoming request is removed. Three read-only addresses go, with their own checks, because nothing is left behind them to protect.
- **The page's address `/handover-intervals`**, so `handover.payment_difference` (`packages/db/src/alerts.ts:13`) and the outside address list in `cloud-remote.ts` need no change. It keeps `report.view`.
- `handover.return_stopped`, the Servers row, **Will not return**, and the arrival day in every report.
- No permission or error code goes. No email links to what goes, and nothing in the Waitron Cloud repository names it (`git grep` at its `origin/main` `597ec5c70`).

**Database:** no table changed. **Fiscal paths:** yes, `packages/fiscal/*`, `packages/fiscal-verifactu/*` and `apps/server/src/*refund*`, so full review, lane L reads the refund check, and the owner lands it.

## Current design

- **Bills from before a switch or restore, and Payment differences:** `mockups/from-lanes/k-a2270/revised/second/drawings/report-1440-*` and `…/revised/phone/drawings/`. Owner, 22 December 2026, with two changes: no "The new box kept its own figures.", and the alert's button reads "View payment differences". Rules: DESIGN.md lines 1630 and 1631, `docs/design/dashboard-money.md:50`, all unchanged. Set aside: frame 3 of `2026-11-30-a1660-bills-after-switch` (older; it drew the list on Servers).
- **Sales and VAT:** as built on main, without the notice. Nothing moves except upwards.
- `Design rule change:` lines for lane P: DESIGN.md 1513, 1522, 1534, 1537 and 1538; `docs/design/dashboard-money.md` 145 and 146; `docs/design/dashboard-devices.md` 113.

## Pieces used

- Page title: `pageTitleStyles` with the `h1` it has now. Tables, loading, empty and failed: `wt-data-table` with `dashboardReadError`. Buttons: `wt-button`. Two invoices: `wt-lozenge`. Refused download: `formMessage`. Times: `formatRecentMinute`, `formatVenueZone`. Money: `formatMoney`. All as they are in `copied-bills-list.ts` today.
- No new piece, format or sentence.

## Steps, each test first

1. **The refund check.** In `return-records.real.test.ts`, "returns a cash kept tip…", take `hasReturnedInvoices` off the backend handed to `reserveTenderRefund`. Fails first at `await expect(reserve("10.00", "0.00")).rejects.toMatchObject({ code: "sale.correction_not_admitted" })`, which gets another code, and the next line, the same from a bill, reserves the money (run: €5.00 reserved). The override leaves the test with the method. Add the case where the old box had already given back €5.00 or €20.00: €5.00, €10.00 and €20.00 are each refused and `refunds` is unchanged; and the case of a receipt this box held whose cancellation came back. Keep the case that must still be served: €1.00 on this box's own receipt. Then read `returned_rows`. Correct the fixture in `invoice-correction-api.test.ts:923`. Prove it both ways: without the check the first case fails again; with a check that ignores the dishes, the last line (`tender.refund_needs_correction`) fails.
2. **Nothing else is lost.** Add two reads to "counts returned VAT and settled payments…" (`return-records.real.test.ts:1036`), which already checks VAT: the returned receipt is in Invoices and in the accountant's spreadsheet, once each. This passes before and after; it is the control for step 4.
3. **The screens.** Sales: no test of its own; the existing tests of its totals stay. VAT: the introduction comes straight after the page heading; fails first because the warning stands between them. `dashboard-app.handover-intervals.test.ts`: there is no **Returned invoices** table and no table of switches; fails first because both are there. Its four cases stay: who may open it, and the alert that moves focus to **Payment differences**. `copied-bills-list.test.ts`: a box that cannot be reached shows one failure in the table, and Try again reads once. Then delete.
4. **The server.** Point `cloud-remote.test.ts:377` at `reports/overview`, then delete the routes, the reads, the seat in `packages/fiscal` and the three entries in `cloud-remote-management.ts`. No test that the addresses are gone: types and that test cover it.
5. **Words and guides**, in the same commit as their screens. `git grep -nE "handover_warning|returned_invoices\."` prints nothing outside `docs/superpowers`, and of `handover_intervals.*` only `title`, `zone` and `guide` are left.
6. **Checks:** the focused suites of steps 1 to 4, all of `scripts/` that lane rules name for a Dashboard screen, `guide-content.test.ts`, `scripts/guide-links.test.ts`, `scripts/live-subscriptions.test.ts`, `scripts/staff-catalogues.test.ts`, types of `dashboard`, `server`, `fiscal`, `fiscal-verifactu`. Pictures of the page, Sales and VAT, light and dark, 390 and 1280; the cheap first read; lane P.

Built locally only: the watcher's hold on clean-up pull requests (16:34) covers it.

## Land-check for the one pull request

One pull request: the page, its addresses and the check behind them stop working together.

```
Land-check:
product: 15-80
tests: 80-260
files:
- apps/dashboard/src/screens/handover-intervals-screen*
- apps/dashboard/src/screens/dashboard-sales-screen*
- apps/dashboard/src/screens/vat-return-screen*
- apps/dashboard/src/widgets/handover-report-warning*
- apps/dashboard/src/widgets/copied-bills-list*
- apps/dashboard/src/dashboard-app*
- apps/dashboard/src/api/*
- apps/dashboard/src/i18n/*
- apps/server/src/report-api*
- apps/server/src/handover-intervals.ts
- apps/server/src/boot.ts
- apps/server/src/boot.returned-invoices.test.ts
- apps/server/src/cloud-remote-management*
- apps/server/src/cloud-remote.test.ts
- apps/server/src/tender-refund-reservation*
- apps/server/src/return-records.real.test.ts
- apps/server/src/returned-corrective-names.test.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/find-bill-transactions.test.ts
- apps/server/src/guide/*
- apps/server/test-durations.json
- packages/fiscal/src/backend.ts
- packages/fiscal/src/index.ts
- packages/fiscal-verifactu/src/backend.ts
- packages/fiscal-verifactu/src/returned-invoices*
- packages/fiscal-verifactu/src/filed-installation.test.ts
- packages/fiscal-verifactu/src/testing/returned-invoice.ts
- packages/db/src/english-only.ts
- scripts/staff-catalogues.test.ts
- docs/*
```

## What this plan does not do

- It does not touch the question "Has this table paid?", the bills list or Payment differences (entries 2, 3 and 8).
- It adds no mark for returned receipts in Invoices or the spreadsheet, and no new notice while the old box is away.
- It does not change the return itself.

## Open questions, with my recommendation

1. **The page stays, under its old name, until the bills list and Payment differences are decided. Tell the owner?** Yes, in one line: two lists they asked for live on it, and for a while its name does not fit. Waiting to delete the whole page at once would hold up three things the owner has said yes to.
2. **Two people see less. Accept, and say so in the same line?** Yes. The two rows under "Lost": a supervisor no longer sees each returned receipt, and a person who may only see reports no longer learns that takings may be missing. The owner turned down "only make the warning go away once the old box is back".
3. **Keep `returned_invoice_records` for now?** Yes, as above.
