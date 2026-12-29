# A2361 · Finish table gives the same refund in any tap order

**29 December 2026.** See [one Cancel at a table](2026-12-29-f-a2361-printed-unpaid.md) for printed and never-printed unpaid bills with a set-menu discount.

## Reuse search

On `34d453484a`, searched `apps/{server,till}/src` for `removePortions|previewFinish|readFinishMoney|expectedRefunds|dishRefund`.
Use night close’s `removePortions` (`day-close-held.ts:51`), Reopen’s discounts, `readFinishMoney`,
Refund and ordinary bills’ `dishRefund`. Cancel’s line order (`cancel-items.ts:123,174`) loses
€15 mid-removal in row 5, leaving €8 owing.

**Choose dishes in any order.** On each bill, refund what guests paid above the discounted
price of what stays. If they owe money, Finish waits. Leave a dish on or use **Discount** yourself.

| Paid including €2 Water | Today | Whole choice | Bill left |
|---|---|---|---|
| €5.50 · €14 Daily at 75% off | €6 Soup and €10 Hake both grey | €3.50 back | €2 Water |
| €22 · €20 Special at 75% off + €15 tart | Soup then tart €15, reverse €1 | €1 back | €19 Sea bass + €2 = €21 |
| €6.75 · (€14 Daily + €5 Sirloin) at 75% off | Sirloin then Soup €0, reverse €4.75 | €4.75 back | €2 Water |
| €22 · Specials €20 less €6 and €20 less 33.33%, then 25% off the bill | Sea bass after both Soups €5.50, between €10, first €6.25 | €6.25 back | €21 less 25% = €15.75 |
| €14 · Daily €19 less €12, Special €20 less €15 | Both Soups and Sirloin held, opens at €1 back | All off €7 owing. Sirloin + either Soup off €7 back | €21 or €7 |

**No automatic discount.** Owner, 26 Dec 22:33 (`~/waitron-campaign-f/questions.md:195–196`) — “don't invent crazy new rules for every situation. we need simple primitives in place that the staff can use. so in the edge case that this happens, the staff can add their own discount to fix it.no extra logic”

## Server PR · owner lands

Watcher cleared the server on 27 Dec at 19:43, the three amounts at 20:03 and the report split at 20:32. The tax read is in `receipts/a2361/plan-read-1227.md`. Record the running shares in bill order for both paths. Keep printed unpaid bills out. For both PRs, compare the old and new results with `pnpm exec vitest run <file> --maxWorkers=2` in its app.

- **“Preview, Finish and correction agree”** (`finish-party-discounts.test.ts`). Both remove each bill’s whole choice at once. Preserve served portions, approvals, records and kitchen slips. Check free pairs, goodwill (584) and advances on the final set. Keep tables open for booking refunds available Outside Waitron.
- **“Current till can confirm its quote”**. Keep `{prices, overpaid}` unchanged until PR 2. The till drops nulls and retries (`finish-table-dialog.ts:284–309,543–549`). Keep that fallback separate from whole-choice pricing. Check selected prices sum to `overpaid`, sent as `expectedRefunds` (`finish-table-pricing.ts:42–45`). Refuse stale amounts without writing.
- Test both orders per pair including either Soup, all six in row 4, €10 Hake only here (default €16), filed totals by rate with and without `waterAt21`. All three off must give `party.bill_outstanding` without filing. Include **“Reopen then Cancel returns €7”** under 40 extra product lines. Otherwise report in questions.md and retain that case in A2361.

Allow 25–55 product and 15–45 test lines removed. Additions include Cancel.

```
Land-check:
product: 100-190
tests: 180-340
files:
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-service.ts
- apps/server/src/line-cancel.ts
- apps/server/src/adjustments-apply.ts
- apps/server/src/working-order-removal.ts
- apps/server/src/cancel-items.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/testing/daily-bill.ts
- apps/server/src/testing/set-menu-spec-fixture.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-26-f-a2361-finish-table.md
```

## Till PR · owner lands

**28 December 2026.** The [till plan](2026-12-28-f-a2361-till.md#checks-first) supersedes this section. In row 5 the €14 bill stays open until you print or email the corrected receipt.

- **Current design** — [Taking dishes off a bill](../../../DESIGN.md#current-drawings) c7/c7b/c11 and [One refund window](../specs/2026-12-08-one-refund-window-design.md) O17, §3 row 6b, owner 8 Dec 2026. **Wait for lane P’s DESIGN-A2361 and owner approval** before replacing 23/25 Dec card amounts with the watcher’s single figure.
- **Pieces used** — `packages/ui/src/components/` wt-step-sheet, wt-choice-tile, wt-menu-row, wt-foot-button-bar, wt-button. `apps/till/src/widgets/` bill-total-pair.ts, reason-steps.ts, approval-step.ts, first-read-notice.ts, recovery-refusal.ts. Existing words and `packages/shared/src/money-format.ts`.
- **“Every tap order gives one amount per bill”** (closing test). Switch preview and till together to **Refund** or **Still to pay** per box-priced bill. Drop dish amounts there, trials, subset retries and the second lookup. Test zero, ordinary dish amounts, late and failed reads. Any debt disables Finish, even beside a refund. Keep **Mark sent dishes served**, reason, approval and `expectedRefunds`. Keep `finish-table.ts` within 1,000 lines.
- **“Leave either Soup on and undo”** (dialog test). Eligible held and unsent dishes start off the bill. While owing, offer **Cancel, still charge** and **Take it off the bill** on each. Refresh discount tests 398, 1116, 1145, 1157, 1171 and advance and service quotes.
- Explain row 5 in all five guides. Reopen, cancel all three, apply **Discount** €7, remove both lapsed menu discounts. Check automatic closure at €14 (€12.67 at 10%, €1.33 at 21% with `waterAt21`). Retire resolved A2361 text.

Allow 150–240 product and 180–320 test lines removed.

```
Land-check:
product: 65-120
tests: 160-270
files:
- apps/server/src/finish-party-pricing.ts
- apps/server/src/finish-party-discounts.test.ts
- apps/server/src/finish-party-advances.test.ts
- apps/server/src/finish-party-service.test.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/screens/finish-table-pricing.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/widgets/finish-table-dialog.test.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
- docs/backlog.md
```
