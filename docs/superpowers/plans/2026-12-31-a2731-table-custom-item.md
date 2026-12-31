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

## One PR · tests first

Run each file alone, observe the failure, implement and rerun. Use `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/<file>` or `@waitron/till` for browser tests.

1. **Minimum spend** · `booking-advance-take-off.test.ts`. Apply the company’s €100.00 booking payment to €80.00 of dishes (`bookedPartyAt`, `venue.offerFor`, four Octopus). Check €20.00 overpaid. Save **Minimum spend as agreed**, €20.00, **Nowhere** (expect `lines.0.menuItemId` refusal first). Send. Check no kitchen ticket queued, still open, nothing owed or overpaid. Use `expectClosedByButton`. Assert settled, one €0.00 receipt naming the item and deducting €100.00 once by invoice ID. Compare the full invoice’s `filedInvoiceXml` before and after. No advance correction, tip, refund or second payment.
2. **Draft** · In `order-drafts.ts` (schema and server) check each row has either a menu ID alone or custom name, gross price, hidden product ID and operator ID, plus approver ID for an override. Bind these to the saved line ID. In `custom-item-draft.ts` reuse `checkCustomItemApproval` and `screenCustomLine` on first save, retaining device, zone and editor checks. Test permission refusal, PIN, mixed reload and preview in `till-api.drafts.test.ts`. Keep guest, raw group, parked placement and recall refusals (run `guest-send.test.ts` and `custom-item.test.ts`). Use `customDeadEndLine` and server-only `STORED_CUSTOM` for routing and separate pricing. On Send build each addition from its draft row for `recordCustomLinesAdded`. Test two approvers across a takeover. In `party-allergy.submit.test.ts` check that staff see the typed name and no recorded allergens when sending for a guest with allergies.
3. **Menu** · In `till-app-counter-custom-item.test.ts` replace the table absence case. Test direct Add, PIN, Cancel, Send and no tile on a settled wide bill. Wire both `till-screen-bodies.ts` views via `till-table-order-menu-pane.ts`, `addCustomItem`, `draft-lines.ts` and `draft-sync.ts`. Add saves immediately with approval only in the request. Keep the window until answered. Test a refusal drops just that item so later dishes send, and a lost answer uses draft recovery without duplicating it or retaining a PIN. In `till-app-menu-timetable.test.ts` send after last orders from [A1713](2026-12-01-a1713-custom-item-after-last-orders.md)’s single tile below **Nothing can be ordered now** with service and zone open. Keep stopped dishes blocked, categories and unplaced orders unchanged.
4. **Reopen today** · Reopen a settled €100.00 bill at its active table with the advance applied. Discount to €80.00, repeat step 1’s addition and closure checks using the corrected receipt. Keep earlier-day and finished-table limits. In `custom-item-kitchen.test.ts` cover quantity, note, chosen station, discount, cancel before serving and refusal afterwards. Preserve deleted station choices in `station-delete.ts` and `station-choices.ts`.
5. **Guide** · Update `table-service.md`’s `#counter-custom-item`, `#order-first` and `#booking-payment` with the example in en, es, ca, ca-ES-valencia and gl. Retire A2084’s Counter-only sentence. Run `guide-content.test.ts`, root `scripts/guide-links.test.ts` and the data guide’s core rebuild checks. Get lane P’s pre-push read of Home, late tile and window at 390 px and wide in both themes. Request watcher landing.

**Limits.** Date the change in the November spec. Keep guest ordering, payments and VAT unchanged. No adviser question. **Stop for the watcher if filing must change.** Revisit reuse above 600 product lines. Estimates exclude generated migration and epoch lines. Report these separately and in the total.

```
Land-check:
product: 450-850
tests: 250-480
files:
- docs/superpowers/plans/2026-12-31-a2731-table-custom-item.md
- docs/superpowers/specs/2026-11-21-counter-custom-item-design.md
- docs/backlog/till.md
- apps/server/src/guide/*/table-service.md
- packages/db/src/schema/order-drafts*.ts
- packages/db/drizzle/*
- scripts/migration-baseline-epoch.json
- packages/shared/src/draft-merge*.ts
- apps/server/src/*draft*.ts
- apps/server/src/party-allergy*.ts
- apps/server/src/placement-lines.ts
- apps/server/src/line-recall.ts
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
