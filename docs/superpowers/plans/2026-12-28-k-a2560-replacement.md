# A2560 · Stop a replaced box and keep its last good settings

## Reuse search

- `rg -n 'ownSignedPointer|verifiedCloudReplacement|readNodePublicKeyTx' apps/server/src packages/db/src -g '!*.test.ts'` found both checks and the lookup for one box. Reuse `verifyPointer`, `verifyMembershipDocument` and the existing stop.
- `rg -n 'createSealedStateRefresher|writeSealedStateRow' apps/server/src -g '!*.test.ts'` found one production refresher in `boot.ts`. Use its existing failure path in `sealed-state.ts` for every refresh.
- `rg -n 'Every node writes|solo box stays stopped' docs/backlog docs/developers` found the startup claim in `box.md` and the replacement rules in `conventions-data.md`. Update both.

## Faults 1 and 3 in lane L’s `node-db-aside.md`

Build on #7595 (`ab2e5560d0`), then rebase when it lands. Lane L reads this change and the owner lands it. Expect 25–50 product lines and 90–160 test lines.

1. **Stop the old box.** In `boot.stop-mark.test.ts` add “stops without the local key at startup and while serving”. Use `configureStartupBucket` and `liveBox` to sign a newer backup pointer or Cloud list before clearing the local key. First see the missed stop. Require both sources independently to stop sales and new filing and save `replaced.json`. Keep the payment refusal and offline restart checks. A wrong signature, equal version or joined spare must give no replacement proof.

   In `node-identity.ts` share a lookup just for `ownSignedPointer` and `verifiedCloudReplacement`. Keep the local key when present. Only when `readNodeSigningKey` returns null, use `readNodePublicKeyTx` inside `withTransaction` for this box’s ID in `venue.db`. Without either key accept neither source. Keep all existing checks. Never install Cloud’s list.

2. **Keep the encrypted copy.** In `boot.restore.test.ts` add “keeps the good copy through start and close with missing or zero-byte node.db”. Start `freshVenue` with a real identity. Shut down, save the encrypted row and close all handles before each loss. Restart without replacement evidence. First see the bytes change. Require identical bytes after startup and shutdown. Open the row with the master key and check this box’s signing key in `node.dump`. Seed healthy cases here and in `sealed-state.node-commit.test.ts` with `establishNodeIdentity` so they still prove updates work.

   In `boot.ts` keep skipping refreshes without a master key. Otherwise call `readNodeIdentityKey` in the refresher’s `readSealingKey` callback before every snapshot. A missing identity makes the refresh fail before it writes, even after startup recreates the empty file.

Run before and after each fix, checking the failing assertion first and passing test counts afterwards.

`pnpm --filter @waitron/server exec vitest run boot.stop-mark boot.restore sealed-state.node-commit stream-host.test boot.node-state-missing --maxWorkers=2`

No page, file repair, signing or protocol changes. Leave the paired start’s `credentials.missing` crash alone. Lane L saw Carry on allow both boxes to sell when the crash was suppressed.

Land-check:
product: 25-50
tests: 90-160
files:
- apps/server/src/boot.ts
- apps/server/src/cloud-startup.ts
- apps/server/src/node-identity.ts
- apps/server/src/stream-host.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/boot.restore.test.ts
- apps/server/src/sealed-state.node-commit.test.ts
- docs/backlog/box.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-28-k-a2560-replacement.md
