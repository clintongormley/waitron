# A2360 · Show the sender which bill received the accepted order

## Reuse search

- Searched #7279 (`813d2b9c3f`) for `guestTableOrders`, `visitOrder`, `tableDecision` and `billKey`. In `apps/server/src/guest-send.ts:435–437,553–588`, Accept clears `pending` without saving the bill. Keep `service_commands.result` for replaying the original waiting answer. A phone can start a second bill. The visit identifies a scan, and the lines carry its phone ID without the submission ID (`packages/db/src/schema/parties.ts:153–194`, `orders.ts:309–376`). Both bills can therefore match. Placement gets the bill and phone, and Accept saves neither the returned line IDs nor the bill (`guest-send.ts:435–437,499–512`). Keep the reason for the wait. Store the accepted bill once, without a foreign key, after #7235 and #7258 land (watcher 06:57).
- Reuse direct Send’s selection in `apps/customer-menu/src/guest-table-send.ts:65–69`. The phone already saves the visit pass and submission under `guest-send:<pathname>` in session storage. No new key, route or lookup by table.

## Current design

- [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes), `DESIGN.md:4302–4310,4344–4364`, Our order and Start my own bill, s4 frames 1–4 (owner, 22 Dec 2026, built pages 24 Dec). With two bills open, the sender sees the accepted bill selected after reload without choosing again.
- Lane K `questions.md:257`, watcher, 26 Dec 06:05, finding 6 only. “The status answer names the bill only to the phone holding that order's own key, never to another phone at the table.” Claude read and watcher clearance before building. Separate PR after #7279, before A2373 8b. Keep public settings closed.

## Pieces used

- Keep `main.ts` → `customer-menu-live.ts` → `guest-table.ts` refreshing the same page. Reuse `followTable` for the saved bill, `heading` for the card and ticked `wt-choice-tile`, `tableTabs` and `billRows` for tabs and dishes. No new wording or layout.

## Focused tests and changes

See each failure before its fix. Run `pnpm --filter @waitron/<app> exec vitest run src/<file> --maxWorkers=2 -t '<case>'`, then each file without `-t`.

- [ ] **guest-send.test.ts · Only the sending visit gets the accepted bill.** With `guestApp`, accept an over-limit order opening a second, named bill. GET status and late POST withdrawal lack its ID. Require exactly `sent`, `submissionId` and the placed `billId` on both. Another scan at the same table using that submission ID gets 401 on both. Keep expiry, refusal and replay checks. Check the sole bill opened by staff too.
- [ ] Add nullable `acceptedBillId` to `guest_table_orders` in `parties.ts`. Rebuild with `pnpm --filter @waitron/server migration-baseline rebuild --set core` (venue reset required). In Accept save `sendQuoted`’s `result.table.bill?.billId` with `sentAt` and clear `pending` atomically. In `visitOrder`, return it only on accepted orders after `resolveVisit` and matching `submissionId` and `phoneId`. Keep both routes through `customer-menu-public-view.ts` and `customer-menu-public.ts`. Before 8b, lane B must document and forward `billId` on accepted `sent` replies for both routes in Cloud’s `docs/waitron-integration-contract.md` and implementation.
- [ ] **guest-table-send.test.ts · Remember the accepted bill on either answer.** The saved selection is missing. In `tableDecision`, only for a still-matching sent answer, reuse direct Send’s `clearChoice` and save `pending.pass:billId` under `billKey()` from `guest-first-order.ts`. Ignore stale replies.
- [ ] **customer-menu-app.test.ts · Reload while waiting with two bills.** Release an older table response after acceptance. Assert the saved choice survives before answering `/_order/api/table/<accepted id>`, then check the ticked name and one send. If the older read erases the choice, discard it in `followTable`. Preserve #7279’s typed payment. Check that a vanished bill (400) falls back to the list via the existing unselected read. Lane P reviews only a visible change. The file list allows `guest-table.ts` if needed.

Estimate 20–65 product additions (including about 15 lines in four generated files) and 65–193 test additions. The second plan records the 8b prerequisite.

Land-check:
product: 20-65
tests: 65-193
files:
- docs/superpowers/plans/2026-12-26-k-a2360-accepted-bill.md
- docs/superpowers/plans/2026-12-23-i-a2276-table-order.md
- packages/db/src/schema/parties.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- apps/server/src/guest-send.ts
- apps/server/src/guest-send.test.ts
- apps/customer-menu/src/guest-table-send.ts
- apps/customer-menu/src/guest-table-send.test.ts
- apps/customer-menu/src/guest-table.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/customer-menu/src/customer-menu-live.ts
