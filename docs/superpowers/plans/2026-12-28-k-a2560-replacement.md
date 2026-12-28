# A2560 · Stop a replaced box and keep its last good settings

## Reuse search

- `rg -n 'ownSignedPointer|verifiedCloudReplacement|readNodePublicKeyTx|readMembershipTrustSet' apps/server/src packages/db/src` found both checks and the venue’s public keys. Use the existing set indexed by this box’s ID. A separate lookup and a private-key fallback would duplicate that work.
- `rg -n 'createSealedStateRefresher|writeSealedStateRow' apps/server/src` found one production refresher in `boot.ts`. Use its existing failure path in `sealed-state.ts` for every refresh.
- `rg -n 'Every node writes|solo box stays stopped' docs/backlog docs/developers` found the startup claim in `box.md` and the replacement rules in `conventions-data.md`. Update both.

## Faults 1 and 3 in lane L’s `node-db-aside.md`

Build on #7595 (`ab2e5560d0`), then rebase when it lands. Lane L reads this change and the owner lands it. Expect 20–50 product lines and 100–180 test lines.

1. **Stop the old box.** In `boot.stop-mark.test.ts` extend the startup and running cases using `configureStartupBucket` and `liveBox`. Sign a newer pointer or Cloud list, then remove the whole local `box` row. Include a startup with the actual file missing and replacement evidence. Bound silence with `waitingStart.bucketWaitMs` and let startup settle (`fullyStarted` when present). First see sales allowed or the missing marker. Require each source independently to stop sales and new filing and save `replaced.json`. Keep the payment refusal and offline restart checks.

   In `stream-host.ts`’s `ownSignedPointer` and `cloud-startup.ts`’s `verifiedCloudReplacement`, use only this box’s public key from `readMembershipTrustSet(db)` with `verifyPointer` and `verifyMembershipDocument`. Seed the matching public key in `stream-host.test.ts`. A missing public key, wrong signature, equal term or joined spare gives no replacement proof. Keep all other checks. Never install Cloud’s list. Leave `readNewerBucketMain` alone.

2. **Keep the encrypted copy.** In `boot.restore.test.ts` start `freshVenue` with a real identity. Shut down, save the encrypted row and close all handles before removing or emptying the file. Restart without replacement evidence. First see the bytes change. Require identical bytes after startup and shutdown. Open the saved row with the master key and check this box’s signing key in `node.dump`. Seed healthy cases here and in `sealed-state.node-commit.test.ts` with `establishNodeIdentity` so they still prove updates work.

   In `boot.ts` keep skipping refreshes without a master key. Otherwise check that this box has a sealed signing key before each snapshot. A missing key fails the refresh before it writes, even after startup recreates the empty file. Check that the copy still updates after credentials rotation. The running process may have the old credentials, so it must not try to decrypt the key for this check. Record the persistent backup failure in the box backlog.

The watcher cleared the public-key check at 04:46 on 28 December with one control. Start a never-replaced box without its settings and with a newer pointer signed by another box. It must still accept sales. The presence check in step 2 replaces decryption after the branch review found that rotation blocked refreshes. The watcher cleared this change and the unfinished-restore cases at 05:16.

Run before and after each fix, checking the failing assertion first and passing counts afterwards.

`pnpm --filter @waitron/server exec vitest run boot.stop-mark boot.restore sealed-state.node-commit stream-host.test boot.node-state-missing --maxWorkers=2`

Also run `boot.backup-network`, `boot.backup-download` and `boot.backup-recovery-pack` once for other starts with a master key. No page, file repair, signing or protocol changes. Leave the paired start’s `credentials.missing` crash alone. Lane L saw Carry on allow both boxes to sell when the crash was suppressed.

Land-check:
product: 20-50
tests: 100-180
files:
- apps/server/src/boot.ts
- apps/server/src/cloud-startup.ts
- apps/server/src/stream-host.ts
- apps/server/src/stream-host.test.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/boot.restore.test.ts
- apps/server/src/sealed-state.node-commit.test.ts
- docs/backlog/box.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-28-k-a2560-replacement.md
