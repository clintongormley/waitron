# A2731 · Custom items at tables

## Reuse search

- Searched `customItemTile`, `order.custom_item`, `saveDraft`, `priceTabRound` and `deductsSaleId` at `8faf760819`. Share Counter entry and PIN. Extend editable table drafts. Counter save treats omitted dishes as removals (`working-order-held-write.ts:325`).
- Sending straight to groups would fire before staff can add a note and ordinary Send is refused at pay-first tables (`order-group-submission.ts:242`). Keep shared drafts. The watcher accepted the [practice venue reset and loss of older backup compatibility](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration) on 31 Dec at 16:15. Say this on PR line one.

## Current design

- [Table](../../design/till-order.md) · Owner’s 16 Dec A2084 §5.2, `o3` 9 Home, `o2` 4 category. Home keeps explicit tiles (watcher, 19 Dec) despite “category tiles only”. Keep `proposal-3`’s message (23 Dec) and A2369 closing buttons (24 Dec, 1–2c).
- [Counter](../../design/till-counter.md) · Owner’s 9 Dec A1988 `c1–c6`, §4.5 window undrawn. A2731 supersedes [21 Nov](../specs/2026-11-21-counter-custom-item-design.md)’s Counter-only limit. VAT stays required only for takeaway, including moved bills (`custom-item-dialog.ts:255`, `custom-item.ts:190`).

## Pieces used

- Till `widgets/{order-menu-browser,menu-browser,menu-tiles,service-period}.ts` for Home, tile and notice. `packages/ui/src/menu-tiles.ts` for the late grid.
- Share `screens/till-counter-screen.ts`’s flow via `screens/custom-item-entry.ts`. Keep `widgets/{supervisor-override-dialog,custom-item-dialog,till-amount-entry}.ts` for PIN, fields, keypad, errors and buttons, `basket.ts` and `sent-orders.ts` for rows.

## Two PRs · tests first (watcher revision, 31 December 16:26)

Run each file alone, observe the failure, implement and rerun. Use `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/<file>` or `@waitron/till` for browser tests.

1. **Minimum spend** · `booking-advance-take-off.test.ts`. Apply the company’s €100.00 booking payment to €80.00 of dishes (`bookedPartyAt`, `venue.offerFor`, four Octopus). Check €20.00 overpaid. Add **Minimum spend as agreed**, €20.00, **Nowhere** (expect a missing route first). Send. Check no kitchen ticket queued, still open, nothing owed or overpaid. Use `expectClosedByButton`. Assert settled, one €0.00 receipt naming the item and deducting €100.00 once by invoice ID. Compare the full invoice’s `filedInvoiceXml` before and after. No advance correction, tip, refund or second payment.
2. **Draft** · Keep name, gross price and hidden product ID on the draft row, bound to its ID. Put the new command in `custom-item-draft.ts`. Check editor, zone, device and `checkCustomItemApproval`, use `screenCustomLine` and append with `saveDraft` as in `placement-lines.ts`. Record the operator and approver in activity once at acceptance. Reuse `customDeadEndLine` and server-only `STORED_CUSTOM` for routing and pricing. In `till-api.drafts.test.ts` cover refusal, PIN, replay with one activity entry, mixed preview and reload. Custom items never merge. Return no `draftLineMergeKey` and include name and price in the till’s `lineKey`. Save and Send €20 Minimum spend and €5 Flowers separately. Run guest and raw submission refusals in `guest-send.test.ts` and `custom-item.test.ts`. Check typed name and missing allergens in `party-allergy.submit.test.ts`.
3. **Menu** · Move menu pane callbacks out of `till-table-order-screen.ts` into `till-table-order-menu-pane.ts`. Share Counter entry through `custom-item-entry.ts` and wire both layouts via `till-screen-bodies.ts`. Keep file caps. In `state/custom-item-command.ts` follow `recall-command.ts` and use `DraftSync.runCommand` to save pending dishes, Add once and reread. Retry a lost answer with the same submission ID. Keep the dialog until answered and retain no PIN. In `till-app-counter-custom-item.test.ts` replace table absence with Add, PIN, Cancel, Send, retry and settled wide bill cases. Only accepted items enter the order. Test that later dishes still send after refusal. In `till-app-menu-timetable.test.ts` send after last orders from [A1713](2026-12-01-a1713-custom-item-after-last-orders.md)’s single tile below **Nothing can be ordered now** with service and zone open. Keep stopped dishes blocked, categories and unplaced orders unchanged.
4. **Reopen today** · Reopen a settled €100.00 bill at its active table with the advance applied. Discount to €80.00, repeat step 1’s addition and closure checks using the corrected receipt. Keep earlier-day and finished-table limits. In `custom-item-kitchen.test.ts` cover quantity, note, chosen station, discount, cancel before serving and refusal afterwards. Preserve deleted station choices in `station-delete.ts` and `station-choices.ts`.
5. **Guide** · Update `table-service.md`’s `#counter-custom-item`, `#order-first` and `#booking-payment` with the example in en, es, ca, ca-ES-valencia and gl. Retire A2084’s Counter-only sentence. Run `guide-content.test.ts`, root `scripts/guide-links.test.ts` and the data guide’s core rebuild checks. Get lane P’s pre-push read of Home, late tile and window at 390 px and wide in both themes. Request watcher landing.

**Limits.** Date the change in the November spec. Keep guest ordering, payments and VAT unchanged. No adviser question. **Stop for the watcher if filing must change.** Estimate 350 server and shared lines plus 200 till lines within three hours. Split server and Send from till and guide if the estimate exceeds 600 lines or three hours. Estimates exclude generated migration and epoch lines. Report these separately and in the total.

## Part 1 · Server draft and Send

31 December, applying the watcher’s 16:26 split. Steps 1, 2 and 4 plus reading saved items on the till. The Counter entry alone spans about 160 lines to share before wiring the command and both layouts, taking the combined estimate over 600 added lines. Staff still need part 2 to add an item at a table.

The watcher cleared the review fixes on 31 December at 17:21, 17:26 and 17:44. Keep the course through Send and increases. Ask for missing takeaway rates with draft names and prices. Keep quantities together and move them between bills with the same dining choice. Test the route’s permissions, trading checks and kitchen release. Keep the original estimates below for comparison.

```
Land-check:
product: 280-360
tests: 380-450
files:
- docs/superpowers/plans/2026-12-31-a2731-table-custom-item.md
- packages/db/src/schema/order-drafts.ts
- packages/db/drizzle/*
- packages/shared/src/draft-merge*.ts
- scripts/migration-baseline-epoch.json
- apps/server/src/*draft*.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/custom-item.ts
- apps/server/src/custom-item-dining.test.ts
- apps/server/src/custom-item-edits.test.ts
- apps/server/src/close-paid-bill.test.ts
- apps/server/src/errors.ts
- apps/server/src/order-dining.ts
- apps/server/src/reopened-earlier-receipt.test.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/working-order-line-edit-plan.ts
- apps/server/src/zone-economic-boundaries.test.ts
- apps/till/src/widgets/draft-portions.ts
- apps/server/src/booking-advance-take-off.test.ts
- apps/server/src/party-allergy.ts
- apps/server/src/station-delete.ts
- apps/server/src/set-menu-grouping-line.ts
- apps/server/src/close-without-paying.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/state/draft-lines*.ts
- apps/till/src/state/order-line.ts
- apps/till/src/state/held-order.ts
- apps/till/src/state/working-order.ts
```

## Part 2 · Table entry and guide

Steps 3 and 5, including the picture read.

```
Land-check:
product: 250-400
tests: 80-180
files:
- docs/superpowers/specs/2026-11-21-counter-custom-item-design.md
- docs/backlog/till.md
- apps/server/src/guide/*/table-service.md
- apps/till/src/till-screen-bodies.ts
- apps/till/src/till-app-*custom-item*.test.ts
- apps/till/src/till-app-menu-timetable.test.ts
- apps/till/src/state/*draft*.ts
- apps/till/src/state/custom-item-command.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/screens/table-draft*.ts
- apps/till/src/screens/till-table-order-*.ts
- apps/till/src/screens/table-order-screen-styles.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/screens/custom-item-entry.ts
- apps/till/src/screens/station-choices.ts
- apps/till/src/state/working-order*.ts
- apps/till/src/state/menu-refresh.ts
```
