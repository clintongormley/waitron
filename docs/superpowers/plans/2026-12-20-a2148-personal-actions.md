# A2148 · Lane G · Staff actions in your personal data download

## Reuse search

- `git show --stat 7d9b22fceb` (#6498) and `personal-data-export-api.ts` led to the service and staff readers. Extend both. Keep the ZIP routes, access recheck and empty-file omission. Skip the module checks in `personal-data-order-actions.ts` because all five tables belong to core.
- Reuse `readHistory`, `actionTimes` and `byTime` from `personal-data-service-actions.ts:20–57` for paging, independent role matches and bill time ordering. Skip `packages/db/src/master-keys.ts`’s `readCurrentMasterKey`. It returns only the latest key and includes key material.

## PLAN FOR APPROVAL: A2148 · One read-only PR

Follow [A980 §2.1 s12 and O5](../specs/2026-10-22-a980-data-protection-design.md) for [eight of the eighteen core gaps](../../backlog/data-protection.md). Use the four README languages from #6548 (5520135e65).

At `e381a7b549` I loaded `packages/db/drizzle/0000_baseline.sql` into `sqlite3 :memory:`. Across `pragma_table_info`, `pragma_index_list` and `pragma_index_info`, **0 of 8 actor columns appeared in any index**. Join orders by their primary key. Use the existing rowid ranges for the unindexed person filters. During ZIP building after the initial lock, page each table once, yielding every 100 source rows even for sparse matches.

Extend `personal-data-service-actions.ts` for the first four lists in `service-actions.json`. Emit only `order` (join `working_order_id` to `working_orders.id` for `order_number`), `action` and `at` per matching role. In `personal-data-staff-actions.ts` add the last list to `staff-actions.json`. Select only `made_at` for the subject’s keys. Sort dates by getTime() and emit just `at` in ISO format. Equal dates give identical rows. The list identifies the maker role.

| List | Table | Actor → action and stored time |
|---|---|---|
| `billReopenings` | `bill_reopenings` | `reopened_by` → reopened and `authorized_by` → authorized, both at `reopened_at`. `closed_by` → closed at `closed_at` |
| `walkOuts` | `unpaid_departures` | `recorded_by` → recorded and `authorized_by` → authorized, both at `recorded_at` |
| `payLaterClosures` | `deferred_closures` | `actor_id` → closed at `closed_at` |
| `copiedBillAnswers` | `copied_bill_answers` | `person_id` → answered at `answered_at` |
| `masterKeysMade` | `master_keys` | `made_by` → `made_at`, oldest first |

Ignore null and other actors. Keep IDs internal. Exclude amounts, reasons, names, answer values, invoice details, saved results, key numbers, labels, checks and key bytes. No UI, permission, recovery-pack or other actor changes. Stop for a DEVIATION before any product write, schema or index change, or edit covered by `~/waitron-campaign-shared/landing/fiscal-paths.txt` (watcher, G queue A2148, 20 Dec, “Anything beyond reading stops for a DEVIATION.”).

### Tests first by layer

From `apps/server`, run `pnpm exec vitest run src/<file> --reporter=default` for each suite below. See each new behaviour fail, extend its reader or wording, then rerun and check counts.

- [ ] Reuse the bill fixtures in `bill-reopen.test.ts`, `unpaid-departure.test.ts`, `deferred-close.test.ts` and `copied-bill-answer.test.ts`. Reopen a billed order before closing it separately. Use distinct orders and sales for walk-outs and pay-later.
- [ ] With `useVenueDb`, seed after `buildFor` or `prepareStaffActions`. **“Keeps each bill role separate”** checks exact arrays for distinct order and invoice numbers, split and overlapping roles, different reopen and close times, open and automatic closes and a copied answer without a person. **“Lists only when you made keys”** checks earlier and later keys, a null maker, another maker and private key metadata. Exact rows check exclusions including invoice numbers. Check omission when empty. Keep the existing paging test.
- [ ] **Classification.** Move exactly the eight actors from `NOT_YET` to `READ` in the coverage test. Run it with one missing to see the named gap, then restore it and verify each appears once.
- [ ] **ZIP and wording.** Test both README descriptions in `i18n/personal-data-readme.test.ts` in English, Spanish, Catalan and Valencian. Update both Valencian holds overrides and the English and Spanish staff guides. Run existing `src/personal-data-readme.test.ts`, both export API access suites and `guide-content.test.ts` too. Remove only these gaps from the backlog, keeping recovery-pack retention distinct from key creation.

Estimate 120–165 product lines, 190–275 test lines and 15–25 guide/backlog lines plus this plan.

```text
Land-check:
product: 120-165
tests: 190-275
files:
- apps/server/src/personal-data-service-actions.ts
- apps/server/src/personal-data-staff-actions.ts
- apps/server/src/i18n/personal-data-readme.ts
- apps/server/src/personal-data-service-actions.test.ts
- apps/server/src/personal-data-staff-actions.test.ts
- apps/server/src/personal-data-actions.coverage.test.ts
- apps/server/src/i18n/personal-data-readme.test.ts
- apps/server/src/guide/en/staff.md
- apps/server/src/guide/es/staff.md
- docs/backlog/data-protection.md
- docs/superpowers/plans/2026-12-20-a2148-personal-actions.md
```
