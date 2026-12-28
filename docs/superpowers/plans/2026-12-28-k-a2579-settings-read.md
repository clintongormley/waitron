# A2579 · Stop before selling when the box loses its settings and cannot check its copy

## Reuse search

- `rg 'venuePageRisk|settingsRecovery|onFullestRead'` found that `venuePageRisk` passes files of at least 100 bytes (`packages/store/src/index.ts:61`). Header damage stopped Lane L’s box. Damage inside `master_keys` let it sell (`~/waitron-campaign-l/receipts/reads/a2561-friday-rule.md`, addition 1).
- `git show` on `feat/o-a2555-start-causes` (10b3cd3885) and `feat/o-a2555-start-page` (#7684, 97f11f73a4) showed the same `boot-failure.ts` and `recovery-surface.ts`. A2555 presents a failure already detected. Here `first-setup-entry.ts:292–310` can return `normal` before boot.
- Extend #7673’s decision using its existing venue read. Keep the registered key and this box’s copy distinct (`docs/backlog/box.md:1706–1712,2092`). No new database scan or repair method.

## Finish line

With missing, empty or damaged `node.db`, a box that cannot tell whether a master key or a saved settings copy exists stops before trading. Use #7673’s settings page when the files can be checked. Keep the retry screen when inspection fails (setup-app.ts:3001). Healthy settings still skip this venue read, even when the signing key is only in the write-ahead log.

## Current design

- Reuse [A2561](2026-12-28-k-a2561-settings.md)’s round 3 frame 08 and **Behaviour**, superseding A1159-6 frame 09 (watcher, K’s `questions.md`, 28 Dec 2026 13:08 and 13:59, “Page 08: your cut is right. Lost settings with no copy, a solo box included.”). [DESIGN.md](../../../DESIGN.md#a-restaurant-that-cannot-be-opened-setup) records the owner’s 28 Dec 00:23 choice of A1159-6 frames 07–08 for the rows.

## Pieces used

- Keep `apps/setup/src/screens/setup-recovery.ts` unchanged, including its title, report line, `formMessage`, invoice count and `wt-choice-row` choices. Show spare steps only for a confirmed joined spare. No new page, words or key prompt.

## Tests first, then the fix

After `plan.sh` review and watcher clearance, run `pnpm exec vitest run --maxWorkers=2 src/first-setup-resolution.boot.test.ts` in `apps/server` before and after each fix. For both failures expect `normal` today, then `resolution` with `settings.copy` false at `/setup-api/first-setup/status`.

1. **Skipped callback.** Repeat K’s `soloSettings(true)` check. Empty `node.db` gave `resolution`. Zeroing the first byte of the `master_keys` root page in `venue.db` made SELECT fail as malformed and `resolveFirstSetupEntry` return `normal`. K attempted no sale. In `settings-recovery.ts` track whether `onFullestRead` ran. Damage skips it. A log hiding newer records can skip it even with a `read` result (`first-setup-database-holdings.ts:138–155`).
2. **Rejected read.** With missing or damaged settings, make `readSealedStateRow` reject. Handle only failed venue reads after confirming settings loss. Pass the entry logger through and warn on both failures. Return the existing no-copy result with only a confirmed spare. Reuse its `setup.attempt_conflict` refusal, the hidden form and the locked recheck unchanged. Reject the same read after offering repair and check that HTTPS restore with the right key refuses without replacing settings or restarting.
3. **Which box.** Keep deliberate membership exits. If the read failed before identifying the box, read membership and the public keys (`readMembershipTrustSetTx`) together through `readRecoveryDatabase`. Reuse the joined spare check in `settings-recovery.ts:146–151`. With the same damage on a main box with a joined spare, assert `settings: { copy: false, spare: true }` so the switch instructions stay visible. Test the same page damage on a spare and on a box with healthy settings. Both keep normal entry. A genuinely absent venue file with no setup record also keeps normal entry. Preserve unfinished setup, restore, reset, move, replacement and handover.
4. **Unknown role.** If membership itself is unreadable, a past join cannot establish the current role (`box-tls-install.ts:49`). Reuse the joined-box refusal in `first-setup-entry.ts:101–119` for a join marker or marker read error, with a test. Otherwise stop on #7673’s settings page with `settings: { copy: false, spare: false }`. Never offer repair on an unknown role.

Watcher decision in lane K’s questions.md, 28 December 2026 at 19:05.

- Try again checks the settings copy on a status request only after a failed inspection. Offer repair once that read succeeds. Keep the locked check and master key check on confirmation.
- Withhold repair while other damage prevents a complete database read, even when the copy itself is readable. Keep the joined-box refusal if a journal prevents checking membership.

Update the settings decision in `docs/backlog/box.md`. Lane L reads the change before landing. K files the landing request. The owner lands it.

```text
Land-check:
product: 20-75
tests: 70-170
files:
- apps/server/src/settings-recovery.ts
- apps/server/src/first-setup-entry.ts
- apps/server/src/first-setup-resolution.boot.test.ts
- docs/backlog/box.md
- docs/superpowers/plans/2026-12-28-k-a2579-settings-read.md
```
