# A2579 · Stop before selling when the box loses its settings and cannot check its copy

## Reuse search

- `rg 'venuePageRisk|settingsRecovery|onFullestRead'` found that `venuePageRisk` passes files of at least 100 bytes (`packages/store/src/index.ts:61`). Header damage stopped Lane L’s box. Damage inside `master_keys` let it sell (`~/waitron-campaign-l/receipts/reads/a2561-friday-rule.md`, addition 1).
- `git show` on `feat/o-a2555-start-causes` (10b3cd3885) and `feat/o-a2555-start-page` (#7684, 97f11f73a4) showed the same `boot-failure.ts` and `recovery-surface.ts`. A2555 presents a failure already detected. Here `first-setup-entry.ts:292–310` can return `normal` before boot.
- Extend #7673’s decision using its existing venue read. Keep the registered key and this box’s copy distinct (`docs/backlog/box.md:1706–1712,2092`). No new database scan or repair method.

## Finish line

With missing, empty or damaged `node.db`, a box that cannot tell whether a master key or a saved settings copy exists stops at #7673’s settings page before trading. Healthy settings still skip this venue read, even when the signing key is only in the write-ahead log.

## Current design

- Reuse [A2561](2026-12-28-k-a2561-settings.md)’s round 3 frame 08 and **Behaviour**, superseding A1159-6 frame 09 (watcher, K’s `questions.md`, 28 Dec 2026 13:08 and 13:59). [DESIGN.md](../../../DESIGN.md#a-restaurant-that-cannot-be-opened-setup) records the owner’s 28 Dec 00:23 choice of A1159-6 frames 07–08 for the rows.

## Pieces used

- Keep `apps/setup/src/screens/setup-recovery.ts` unchanged, including its title, report line, `formMessage`, invoice count and `wt-choice-row` choices. Show spare steps only for a confirmed joined spare. No new page, words or key prompt.

## Tests first, then the fix

After `plan.sh` review and watcher clearance, run `pnpm exec vitest run --maxWorkers=2 src/first-setup-resolution.boot.test.ts` in `apps/server` before and after each fix. For both failures expect `normal` today, then `resolution` with `settings.copy` false at `/setup-api/first-setup/status`.

1. **Skipped callback.** Repeat K’s `soloSettings(true)` check. Empty `node.db` gave `resolution`. Zeroing the first byte of the `master_keys` root page in `venue.db` made SELECT fail as malformed and `resolveFirstSetupEntry` return `normal`. K attempted no sale. In `settings-recovery.ts` track whether `onFullestRead` ran. Damage skips it. A log hiding newer records can skip it even with a `read` result (`first-setup-database-holdings.ts:138–155`).
2. **Rejected read.** With missing and damaged settings, make `readSealedStateRow` reject inside the callback. Catch only `readSetupDatabase` failures after confirming settings loss. Keep the inspection warning. Both failures use the no-copy result, retaining only a confirmed spare. Preserve deliberate exits for no box ID, fresh or unfinished setup, restore, reset, move, replacement, handover, spares and a chart naming another main.
3. **No false restore.** In `first-setup-entry.ts` require a copy when offering restore and on the locked recheck. Fail the read after offering repair. An HTTPS request with the right key must return `setup.attempt_conflict` without changing either file or restarting. Keep successful repair and check that healthy settings with the same venue damage still give `normal`.

Update the settings decision in `docs/backlog/box.md`. Lane L reads the change before landing. K files the landing request. The owner lands it.

```text
Land-check:
product: 10-45
tests: 55-135
files:
- apps/server/src/settings-recovery.ts
- apps/server/src/first-setup-entry.ts
- apps/server/src/first-setup-resolution.boot.test.ts
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-28-k-a2579-settings-read.md
```
