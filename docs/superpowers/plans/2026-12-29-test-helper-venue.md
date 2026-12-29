# TEST-HELPER · One test restaurant for server suites

## Reuse search

- `rg 'provisionTestVenue|provisionAllocatedTestVenue' docs/backlog.md apps/server` found two different jobs. The scripts helper opens and closes a database by directory. Only `boot.setup-routes`, `demo-seed.db` and `provision` import `provisionAllocatedTestVenue as provisionVenue` for the server setup flow. Leave both paths alone.
- `rg -l 'applyHistoricalTestVenue as applyVenue' apps/server/src -g '*.test.ts'` found 60 files. Reuse that function from `@waitron/provisioning/testing/allocated-venue`. It seeds an existing fiscal identity. Its sibling `applyAllocatedTestVenue` supplies a signed first allocation.
- `rg 'Deli Test SL' apps/server/src/testing` found `boot-harness.ts` (plain passwords for HTTP) and `venue-fixtures.ts` (`setupVenue` adds a menu, people and sessions). Leave both intact. Each suite below spends 29 lines on one call. The arguments match once you account for the tax ID, the two hash functions and `es-ES` written directly or as `LOCALE`.

- `createDemoVenueProvisioner` in `apps/server/scripts/demo-seed/testing/provision-venue.ts` generates tax IDs and hashes credentials internally. These suites supply both the tax ID and the hashes.

## First PR · Share only the restaurant setup

**Goal** — Change the common restaurant details in one place. Keep every test and every assertion in its original file.

- [ ] Before editing, run `pnpm --filter @waitron/server exec vitest run --maxWorkers=2` with the 15 paths ending in `.test.ts` below, relative to `apps/server` (start each with `src/`). Run one command at a time. Record the cases and results per file.
- [ ] Extract `box-retire.route.test.ts:52` into `src/testing/provision-test-venue.ts`. Use the backlog name `provisionTestVenue(db, overrides)` and document that the caller owns the open database. Return the full `Promise<VenueResult>`. Follow `VenueRequest`, requiring `taxId`, `admin.pinHash` and `admin.passwordHash`. Merge optional overrides into the copied defaults, merging `admin` separately. Pass `ALL_MODULES` to both `planVenue` and `applyHistoricalTestVenue`.
- [ ] Replace each call with its original database, tax ID and cached or fresh hash expressions. Preserve how each suite uses the result. Leave resets, staff, permissions and sessions local. Remove only newly unused imports and constants, including `LOCALE` where unused. Keep `ALL_MODULES` in canvas retirement and floor plan sets and `VENUE_SERVICE` in device profiles.
- [ ] Repeat the same run. Require all 15 files, matching cases and passing results, including the two permission sweeps, cross-person access and category totals. Inspect each diff against the starting commit for unchanged assertions, inputs to checks and skips. Add no helper tests or product code.

- [ ] Run `pnpm --filter @waitron/server typecheck` and `pnpm --filter @waitron/server lint`. Both must pass.

Expect no product changes, about 120 lines added and 485 removed in tests, and 45 added in test support. The gate counts support with tests.

```text
Land-check:
product: 0-0
tests: 115-180
files:
- apps/server/src/testing/provision-test-venue.ts
- apps/server/src/box-retire.route.test.ts
- apps/server/src/box-status.route.test.ts
- apps/server/src/diagnostics-api.test.ts
- apps/server/src/management-api-passkey.test.ts
- apps/server/src/management-api.accounts-and-receipt-config.test.ts
- apps/server/src/management-api.canvas-retirement.test.ts
- apps/server/src/management-api.device-profiles.test.ts
- apps/server/src/management-api.floor-plan-sets.test.ts
- apps/server/src/management-api.status.test.ts
- apps/server/src/management-api.test.ts
- apps/server/src/me-api.cross-person.test.ts
- apps/server/src/payments-api.stuck.test.ts
- apps/server/src/purchasing-api.gate-sweep.test.ts
- apps/server/src/workforce-api.gate-sweep.test.ts
- apps/server/src/report-api.categories-reconcile.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-29-test-helper-venue.md
```

**Later batches** — Leave `chain-height.test.ts` out of batch two (watcher, 29 December 2026 at 14:32). Check `break-glass-command` and `tabs.filing` first. Group other calls by differences such as administrator email. Leave custom module sets, configuration transfers and first setup out. Keep “Test-helper debt” open for the remaining suites and separate fiscal mirror work. Scope about 15 files per PR, one open at a time. Request landing through the watcher. Pause whenever an owner item is ready.

## Second PR · Server suites using the same helper

Keep each distinct legal name, room name and administrator email in its suite.

```text
Land-check:
product: 0-0
tests: 115-150
files:
- apps/server/src/backup-api.route.test.ts
- apps/server/src/backup-api.settings-evidence.proof.test.ts
- apps/server/src/backup-api.settings-evidence.test.ts
- apps/server/src/break-glass-command.test.ts
- apps/server/src/current-orders.test.ts
- apps/server/src/menu-api.full-manifest.test.ts
- apps/server/src/menu-patch-open-lines.test.ts
- apps/server/src/served.test.ts
- apps/server/src/stream-api.route.test.ts
- apps/server/src/tabs.filing.test.ts
- apps/server/src/till-api.deliveries.test.ts
- apps/server/src/till-api.sell-published.test.ts
- apps/server/src/till-sale-integrated.db.test.ts
- apps/server/src/till-sale-tender-block.test.ts
- apps/server/src/working-order.pay-and-dispatch.test.ts
- docs/superpowers/plans/2026-12-29-test-helper-venue.md
```

## Third PR · Server suites with local address, language and series choices

Keep those choices and each administrator override at the call site. Use the same before and after checks as the first batch.

```text
Land-check:
product: 0-0
tests: 140-195
files:
- apps/server/src/bill-payments-api.test.ts
- apps/server/src/bill-payments.issue-clock.test.ts
- apps/server/src/bill-payments.signed-in.test.ts
- apps/server/src/bill-payments.test.ts
- apps/server/src/email-inbox-api.test.ts
- apps/server/src/email-settings-api.test.ts
- apps/server/src/issuance-pass.test.ts
- apps/server/src/management-api.membership.test.ts
- apps/server/src/receipt-guests.routes.test.ts
- apps/server/src/receipt-language.test.ts
- apps/server/src/receipt-print.test.ts
- apps/server/src/sale-till-source.receipt.test.ts
- apps/server/src/till-api.receipt.test.ts
- apps/server/src/till-sale.test.ts
- apps/server/src/vat-rate-at-issue.test.ts
- docs/superpowers/plans/2026-12-29-test-helper-venue.md
```

## Fourth PR · Demo sales, permission sign-in and recovery

Reuse the same helper in these three suites. Keep the demo date's time zone and the sign-in email explicit. Run the same four files before and after, keeping move-merge.filing unchanged alongside the three edited suites. Leave it and transfer-lines.filing for the watcher to consider together.

```text
Land-check:
product: 0-0
tests: 30-40
files:
- apps/server/scripts/demo-seed/seed-sales.dated.test.ts
- apps/server/src/permission-continuation.browser.test.ts
- apps/server/src/recovery-page-personal-data.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-29-test-helper-venue.md
```

## Fifth PR · Joining tables and transferring dishes

Both suites use the real filing backend on a test chain. Change only the setup call and imports. Compare everything else byte for byte, including amounts and expected records. Run both files together before and after, comparing case names and times. The watcher cleared this pair on 29 December 2026 at 18:02.

```text
Land-check:
product: 0-0
tests: 16-22
files:
- apps/server/src/move-merge.filing.test.ts
- apps/server/src/transfer-lines.filing.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-29-test-helper-venue.md
```
