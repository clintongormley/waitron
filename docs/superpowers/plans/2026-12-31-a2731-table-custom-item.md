# A2731 · Custom items at tables

## Reuse search

- Searched `customItemTile`, `order.custom_item`, `saveDraft`, `priceTabRound` and `deductsSaleId` at `8faf760819`. Share Counter entry and PIN. Extend editable table drafts. Counter save treats omitted dishes as removals (`working-order-held-write.ts:325`).
- **Reset cost for review.** Allow a custom item instead of the required menu item ID (`state/draft-lines.ts:86`, `packages/db/src/schema/order-drafts.ts:73,99`). Disclose the [pre-production venue reset and loss of older backup compatibility](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration) on PR line one.

## Current design

- [Table](../../design/till-order.md) · Owner’s 16 Dec A2084 §5.2, `o3` 9 Home, `o2` 4 category. Home keeps explicit tiles (watcher, 19 Dec) despite “category tiles only”. Keep `proposal-3`’s message (23 Dec) and A2369 closing buttons (24 Dec, 1–2c).
- [Counter](../../design/till-counter.md) · Owner’s 9 Dec A1988 `c1–c6`, §4.5 window undrawn. A2731 supersedes [21 Nov](../specs/2026-11-21-counter-custom-item-design.md)’s Counter-only limit. VAT stays required only for takeaway, including moved bills (`custom-item-dialog.ts:255`, `custom-item.ts:190`).

## Pieces used

- Till `widgets/{order-menu-browser,menu-browser,menu-tiles,service-period}.ts` for Home, tile and notice. `packages/ui/src/menu-tiles.ts` for the late grid.
- Share `screens/till-counter-screen.ts`’s flow via `screens/custom-item-entry.ts`. Keep `widgets/{supervisor-override-dialog,custom-item-dialog,till-amount-entry}.ts` for PIN, fields, keypad, errors and buttons, `basket.ts` and `sent-orders.ts` for rows.

## One PR · tests first

Run each file alone, observe the failure, implement and rerun. Use `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/<file>` or `@waitron/till` for browser tests.

1. **Minimum spend** · `booking-advance-take-off.test.ts`. Apply the company’s €100.00 booking payment to €80.00 of dishes (`bookedPartyAt`, `venue.offerFor`, four Octopus). Check €20.00 overpaid. Save **Minimum spend as agreed**, €20.00, **Nowhere** (expect `lines.0.menuItemId` refusal first). Send. Check no kitchen ticket queued, still open, nothing owed or overpaid. Use `expectClosedByButton`. Assert settled, one €0.00 receipt naming the item and deducting €100.00 once by invoice ID. Compare the full invoice’s `filedInvoiceXml` before and after. No advance correction, tip, refund or second payment.
2. **Draft** · `till-api.drafts.test.ts`. Test **Add custom items** refusal, PIN approval, mixed draft reload and preview. Keep device, zone and editor checks. At first save use `checkCustomItemApproval` and `screenCustomLine` for the bill’s dining mode. Lock name, price, hidden product, operator and approver to the saved ID. Never store PINs. Extract `custom-item-draft.ts` from `order-drafts.ts`. Reuse `customDeadEndLine` for routing, server-only `STORED_CUSTOM` in `priceTabRound` without merging, and `recordCustomLinesAdded` once on Send. Preserve direct table refusals (`custom-item.test.ts`) and reject guest custom orders (`guest-send.test.ts`).
3. **Menu** · Replace `till-app-counter-custom-item.test.ts:252`’s absence check. Test **+ Custom item**, PIN, Cancel and Send on editable bills. Wire both `till-screen-bodies.ts` views through `till-table-order-menu-pane.ts`, `addCustomItem`, `draft-lines.ts` and `draft-sync.ts`. In `till-app-menu-timetable.test.ts` send after last orders from [A1713](2026-12-01-a1713-custom-item-after-last-orders.md)’s single tile below **Nothing can be ordered now**. Require open service and zone for this fallback. Keep stopped dishes blocked, categories and unplaced orders unchanged.
4. **Reopen today** · Reopen a settled €100.00 bill at its active table with the advance applied. Discount to €80.00, repeat step 1’s addition and closure checks using the corrected receipt. Keep earlier-day and finished-table limits. In `custom-item-kitchen.test.ts` cover quantity, note, chosen station, discount, cancel before serving and refusal afterwards. Preserve deleted station choices in `station-delete.ts` and `station-choices.ts`.
5. **Guide** · Update `table-service.md`’s `#counter-custom-item`, `#order-first` and `#booking-payment` with the example in en, es, ca, ca-ES-valencia and gl. Retire A2084’s Counter-only sentence. Run `guide-content.test.ts`, root `scripts/guide-links.test.ts` and the data guide’s core rebuild checks. Get lane P’s pre-push read of Home, late tile and window at 390 px and wide in both themes. Request watcher landing.

**Limits.** Keep guest ordering, payments and VAT unchanged. No adviser question. **If filing needs a change, stop and tell the watcher.**

```
Land-check:
product: 450-850
tests: 250-480
files:
- docs/superpowers/plans/2026-12-31-a2731-table-custom-item.md
- docs/backlog/till.md
- apps/server/src/guide/*/table-service.md
- packages/db/src/schema/order-drafts*.ts
- packages/db/drizzle/*
- scripts/migration-baseline-epoch.json
- packages/shared/src/draft-merge*.ts
- apps/server/src/*draft*.ts
- apps/server/src/custom-item*.ts
- apps/server/src/working-order-open.ts
- apps/server/src/order-group-submission.ts
- apps/server/src/station-delete*.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/booking-advance-take-off.test.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/till-app-*custom-item*.test.ts
- apps/till/src/till-app-menu-timetable.test.ts
- apps/till/src/state/*draft*.ts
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
