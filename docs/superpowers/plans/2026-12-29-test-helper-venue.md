# TEST-HELPER · One test restaurant for server suites

## Reuse search

- `rg 'provisionTestVenue|provisionAllocatedTestVenue' docs/backlog.md apps/server` found two different jobs. The scripts helper opens and closes a database by directory. Only `boot.setup-routes`, `demo-seed.db` and `provision` import `provisionAllocatedTestVenue as provisionVenue` for the server setup flow. Leave both paths alone.
- `rg -l 'applyHistoricalTestVenue as applyVenue' apps/server/src -g '*.test.ts'` found 60 files. Reuse that function from `@waitron/provisioning/testing/allocated-venue`. It seeds an existing fiscal identity. Its sibling `applyAllocatedTestVenue` supplies a signed first allocation.
- `rg 'Deli Test SL' apps/server/src/testing` found `boot-harness.ts` (plain passwords for HTTP) and `venue-fixtures.ts` (`setupVenue` adds a menu, people and sessions). Leave both intact. Each suite below spends 29 lines on one call. The arguments match once you account for the tax ID, the two hash functions and `es-ES` written directly or as `LOCALE`.

## First PR · Share only the restaurant setup

**Goal** — Change the common restaurant details in one place. Keep every test and every assertion in its original file.

- [ ] Before editing, run `pnpm --filter @waitron/server exec vitest run --maxWorkers=2` with the 15 paths ending in `.test.ts` below, relative to `apps/server` (start each with `src/`). Run one command at a time. Record the cases and results per file.
- [ ] Extract the call in `box-retire.route.test.ts:52` into `src/testing/provision-test-venue.ts`. Export `provisionTestVenue(db, { taxId, pinHash, passwordHash })` returning the full `Promise<VenueResult>`. Keep the Madrid address, 05:00 cutover, A/R series and administrator unchanged. Pass `ALL_MODULES` to both `planVenue` and `applyHistoricalTestVenue`.
- [ ] Replace only those calls and their imports. Pass each suite’s `suite.db`, fixed or generated tax ID and original PIN and password hashes. Keep calls to `known-secret-hashes.ts` where cached and `@waitron/identity` where fresh. Preserve how each suite returns, saves or awaits the result. Leave `useVenueDb`, resets, staff, permissions and sessions local.
- [ ] Repeat the same run. Require all 15 files, matching cases and passing results, including the two permission sweeps, cross-person access and category totals. Inspect each diff against the starting commit for unchanged assertions, inputs to checks and skips. Add no helper tests or product code.

Expect no product changes, about 90 lines added and 465 removed in tests, and 40 added in test support. The gate counts support with tests.

```text
Land-check:
product: 0-0
tests: 115-150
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
- docs/superpowers/plans/2026-12-29-test-helper-venue.md
```

**Later batches** — Group remaining matching calls by their differences, such as backup administrator emails or sales venue names. Leave custom module sets, transfers, first setup and fiscal mirror pairs out. Scope each batch separately, about 15 files and one PR open at a time. Request landing through the watcher. Pause whenever an owner item is ready.
