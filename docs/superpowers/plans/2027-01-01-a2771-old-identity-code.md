# A2771, entry 1: delete the old way of naming a restored box for its invoices

A restored box needs a new installation name, so that its invoices start a new chain. Today the name comes from the minute of the restore (`hour-configuration`). An older design took it from a folder of papers about the incident and kept a file of attempts. No program uses that design any more; only tests do. This deletes it. Nobody will notice, and nothing filed changes.

Approved: the watcher, 1 January 2027, 16:09 ("Yes, entry 1: full review, lane L reads it, the owner lands it"). The owner has not approved this deletion yet and lands it. Two earlier records point the same way: the hour-code design drops "emergency randomness/checksum" ("Drop, owner 12:50", `docs/superpowers/specs/2026-10-16-a679-hour-coded-series-design.md:257`), and `docs/superpowers/specs/2026-11-02-rationalisation/files.md:347` lists this folder as "delete (fiscal, owner lands it)". In October the source was kept on purpose, for tests and for looking at original evidence (`docs/operations/a679-changed-checks.md:3134-3136`).

It ran in the product from 15 to 20 October 2026, before any release. A plan read on 1 January built all ten server programs and the print agent: none contains these files.

## Reuse search

Run on `origin/main` 1547981066:

- `git grep configuredOperations` and `configureHistoricalInitialSetup`: outside tests, only their own definitions. `apps/server/test/historical-first-fiscal.ts` is a test helper.
- `git grep` for `emergency-preparation`, `emergency-attempt`, `emergencyDirectory`, `createEmergencyAllocationPreparation`, `withEmergencyAttempt`: product code names them only in `allocation-configuration.ts` and `initial-setup.ts`.
- Release, deploy, workflow and script files: only `scripts/durable-writes.test.ts:47`, which says "environment slice retires it".
- The Waitron Cloud repository (`origin/main`): no match for any of those names.
- No environment variable carries the folder's path.

What does the job now: `hour-configuration.ts`, unchanged.

## What goes (all in `packages/fiscal-verifactu/src` unless named)

- `emergency-preparation.ts`, `emergency-attempt.ts`.
- `allocation-configuration.ts`: the import, the `emergency` branch and the `emergencyDirectory` path.
- `initial-setup.ts`: `emergencyDirectory` in `configureHistoricalInitialSetup`.
- Tests of only that design: `emergency-preparation.test.ts`, `emergency-attempts.test.ts`, `emergency-attempt-crash.test.ts`, `emergency-handover.test.ts`.
- `initial-cloud-setup.test.ts`: the `emergencyDirectory` value and `/outside/incidents` in the expected list below it. `scripts/durable-writes.test.ts:47`: its line.
- Two mentions of the deleted printout: `setup/box-word.browser.test.ts:12` (", or the emergency record's printout") and `docs/developers/conventions-ui.md:1998` ("or the emergency record's").
- `docs/backlog/replication-cloud.md:93`: the gap is still open at `cloud-preparation.ts:131-132`, so the line names that instead. `:1055` is an owner decision of 3 November and stays: it says that one of the two ways went with A2771 and that the Cloud check still refuses `event_mismatch`.
- A dated note where the old design is described or listed: `docs/developers/emergency-recovery.md`, `docs/developers/offline-fiscal-restore.md`, `docs/developers/paper-custodian.md`, `docs/operations/a679-changed-checks.md`. `docs/operations/hour-recovery.md` says in its text that the collector is deleted.
- `deploy/README.md`: the restore step for a filing box pointed at the old guide; it now points at `docs/operations/hour-recovery.md` (lane L's read).

## What stays

- `backup-verification-history.ts` and the type in `allocation-types.ts`, which judge and describe stored rows marked `source: "emergency"`.
- The code that draws such a name and accepts it at activation: `drawEmergencyIdentity` and the emergency branches in `allocation-envelope.ts` and `allocation-operation.ts`, and `encodeEmergencyIdentity` in `allocation-identity.ts`. After this only tests reach it. It stays because tests in two packages use it and entry 1 did not count it. The backlog entry "Retire the historical allocation formats from `fiscal-verifactu`" now lists it as still to remove. The checksum functions in `allocation-identity.ts` are not part of it: `backup-verification-history.ts` uses them on stored rows.
- `restore-emergency*.test.ts` in `apps/server`: they test today's restore.
- The rest of `allocation-configuration.ts`, which other tests still use.
- The golden huella test and `inmutabilidad`, unedited.

## Steps

1. `void-issue-clock.test.ts` "an active emergency identity uses the caller's issue instant rather than allocation time": make its identity the present way (`withHourAdmission` around `createAllocationPreparation`, `source: "hour"`, `encodeMinuteIdentity`), rename it "an active hour identity…", drop the imports and the scratch list nothing else uses. The expected dates do not change.
2. Delete. What the deleted cases check of code that stays is still checked by:

   | Checked in a deleted file | Still checked by |
   |---|---|
   | all series activated | `allocation-operation.test.ts:299`, `allocation-collection.test.ts:618` |
   | a long invoice number passes the record validator | `allocation-boundaries.test.ts:31` |
   | uncertainty, known name, parallel recovery, version 2 approval | `allocation-envelope.test.ts:382`, `:399-522` |
   | replay, and a lost local result | `allocation.test.ts:1025`, `:1071`, `:1093`, `:1109` |
   | a stored row's checksum and version 2 | `backup-verification-history.test.ts:552`, `:932` |

3. An input naming `emergency` is still refused: `outside_confirmation_missing` with no papers set (`allocation-configuration.test.ts:117-134`, unchanged), `malformed_allocation` with them. No new case.
4. Types, lint, and the tests in `apps/server` and `packages/composition` that use `configuredOperations` or `configureHistoricalInitialSetup` pass.
5. The package's full `test:coverage` holds 98/98/98/95. A pull request's checks do not measure it, so it runs here.
6. Guards: `scripts/durable-writes.test.ts`, `errors-reachable`, `alert-codes`, `english-only`, `product-file-size`, `claude-md-pointers`.

No migration, table, screen, sentence or guide changes.

Land-check:
product: 0-20
tests: 0-60
files:
- packages/fiscal-verifactu/src/*
- scripts/durable-writes.test.ts
- docs/developers/conventions-ui.md
- docs/developers/emergency-recovery.md
- docs/developers/offline-fiscal-restore.md
- docs/developers/paper-custodian.md
- docs/operations/a679-changed-checks.md
- docs/operations/hour-recovery.md
- deploy/README.md
- docs/backlog/replication-cloud.md
- docs/backlog/fiscal.md
- docs/superpowers/plans/2027-01-01-a2771-old-identity-code.md
