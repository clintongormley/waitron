# A2339 · Close an unpaid guest bill at day close

## Reuse search

- Keep `close-of-day.ts:104–188,260–262`’s transaction, receipt path and attribution. The party opener takes precedence over the latest received payment’s named requester. Counter uses that requester.
- Both `parties.ts` files require a staff opener. Reuse the allergy answer’s customer flag pattern. [A2276](2026-12-23-i-a2276-table-order.md#separate-pull-request-before-pr-6b--close-an-unpaid-table-opened-by-a-guest) keeps staff seating in 6a and adds guest seating in 6b.
- `rg 'orderAmendments|order_amendments|business_day_close|rungBy' apps packages` found the amendment writer, backup check and Dashboard invoice attribution. Extend those. Keep drafts and delivery history separate.
- Till **Bills → All zones** groups open tabs by party in permitted rooms regardless of date or balance (`working-order-table-state.ts:210,242–245,301`, `floor-overview.ts:323–330`). **Find a bill** skips ordinary seated bills (`find-bill-bills.ts:146–175`). For individual bills including Counter, reuse Dashboard **Orders → Opened → Any date**, status **All**. Today misses older bills and Unpaid excludes Open (`orders-api.ts:220–229`, `orders-list.ts:299–330`).

**Current design**
- [Bills](../specs/2026-12-16-a2084-order-first-and-till-bar-design.md#8-bills-the-list-all-zones-or-one) §8, 16 Dec 2026, phone rows 17 Dec. No frame, `o4` frame 11 set aside. Orders detail keeps main’s layout under [DESIGN.md](../../../DESIGN.md#screens-with-no-approved-drawing) (no dedicated drawing, 7 Dec rule).

**Pieces used**
- Till room rows and cards in `screens/floor-list-cards.ts`. Dashboard `screens/orders-screen.ts` and `widgets/order-detail-dialog.ts` reuse `wt-date-range-filter.ts`, `wt-data-table.ts`, `wt-dialog.ts` (UI components), `formatRecentMinute` (`date-time.ts`) and `formatMoney` (`money-format.ts`).

## One fiscal PR before 6b

Record **“The box, at the day close”** (owner, 23 Dec 12:13, `desk/done/20261223-0950-k-a2299-day-close-by-the-box.md`). The protected history stores the job source with no person. No new screen, staff account, payment or change to fiscal numbering, dating or filing.

Run each case failing then passing with `pnpm exec vitest run <file> --maxWorkers=2` in its package, one at a time.

- [ ] **Only day close can place without a person** (schema tests). Require exactly one of staff opener or `openedByCustomer` (default false). Permit a null actor only for `order_placed` from `business_day_close` without device or reason. Test unnamed cancellations and other sources fail. Follow `order_events_draft_ck` for job attribution. Keep foreign keys and append-only triggers.
- [ ] **Earlier hashes stay byte for byte** (hash, append and backup tests). Pin independent expected hashes for a staff day close and its predecessor. Keep the existing format (order-amendment-hash.ts:61–62), with `ActorId=` for null and the existing job source. Append, compare every prior row and link, run `verifyAmendmentChain` and `verifyCoreBackupData`. Enforce the same actor rule on backup. Reject changed attribution, missing fields and blobs.
- [ ] **Ana’s unpaid bill is placed once** (`close-of-day.test.ts`). Seed a guest party and sent phone dish. In `issueBillAtClose` use the box when neither the party nor a received payment names a staff member. Staff edits alone do not make someone the closer. Keep staff commands person-only. Use the job origin to allow omission of the sale operator and person on placement and delivery only at day close. Keep attendance unchanged. Assert one full-amount sale, fiscal record and placement with job source and node. Debt and party stay open. Check print and undelivered paths, no drawer, kitchen resend or duplicate on retry. Retest staff seating with phone dishes, payment fallback and held courses.
- [ ] **Keep the same day-close decisions** (watcher 24 Dec 04:52, Lane K questions.md, replacing the earlier missing-name refusal). Issue the moved Counter bill without placing it twice. Keep staff payment attribution after a later phone payment. Test zero with and without drafts, overpaid tables and Counter orders, settlement, table release and overpayment alerts. Keep the existing checks for unsent dishes. The day-close job discards the bill’s draft before finishing a party. Staff commands still require a person. The internal party close and editor checks also accept the box with no person.
- [ ] **Dashboard Orders → View details → Invoices**. In `orders-detail.ts` send `closedByBox?: true` through `api/orders-api.ts` only for an original sale with `source === "business_day_close"` and null `operatorId`. Assert it in Ana’s `readOrderDetail` result. In `order-detail-dialog.test.ts` require **“The box, at the day close”** on that invoice row. Keep staff names and leave unrelated nulls unlabelled. Translate the label and update the table-service guide in all five staff languages.

Rebuild with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Update Madrid’s schema expectations and run the [migration checks](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration). Disclose the preproduction reset and older backup incompatibility on the PR’s first line. Never rewrite history.

Claude read the plan. The watcher cleared `a82033bd3c` on 24 Dec at 03:27 with both visibility conditions. At 04:23 the watcher moved A2339 to Lane K and at 04:29 cleared 310 test lines and 110 product lines in Lane K’s questions.md. Ask in Lane K’s `questions.md` before building if a bill has no list or the limits below would be exceeded (generated files excluded). Lane C or L reads the build. The owner lands it, reset and backup warning first. Guest opener wording stays in 6b.

Land-check:
product: 45-140
tests: 140-360
files:
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/dashboard/src/widgets/order-detail-dialog.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/server/src/bill-editing.ts
- apps/server/src/party-close.ts
- apps/server/src/testing/order-venue.ts
- apps/server/src/orders-detail.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/working-order-invoice.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/receipt-undelivered.ts
- apps/server/src/venue-print.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- packages/db/src/schema/parties.ts
- packages/db/src/schema/parties.test.ts
- packages/db/src/schema/order-amendments.ts
- packages/db/src/schema/order-amendments.test.ts
- packages/db/src/append-order-amendment.ts
- packages/db/src/append-order-amendment.test.ts
- packages/db/src/order-amendment-hash.ts
- packages/db/src/order-amendment-hash.test.ts
- packages/db/src/backup-evidence.ts
- packages/db/src/backup-evidence.test.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-24-i-a2339-guest-day-close.md
