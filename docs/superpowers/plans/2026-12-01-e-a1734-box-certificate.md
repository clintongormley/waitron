# A1734. Reach the box while it waits for its peers

A person can open the peer-waiting page over verified HTTPS at a newly configured address, using
the same trusted authority, while the box still blocks sales. This covers the three limits in
[the failover backlog](../../backlog/replication-cloud.md#replication-membership--failover--residuals-afterwards).

1. **Peer wait.** In `apps/server/src/boot.reconcile.test.ts`, use the existing returning-box boot
   fixture with a peer wait outcome, a box-generated leaf and a configured IPv4 address absent from
   that leaf. Dial the real waiting listener, trust the original CA, and assert the peer certificate
   covers the new address. The old code must fail at the address assertion. Check `/api/node` still
   reports `acceptingSales: false`. In `boot.ts`, before `openStartupWait` for a peer wait, reuse
   `checkLeaf` only if the held chart has not fenced the box and no restore first start is pending.
   Give `box-secrets.ts`'s `ensureLeaf` a server-only option for this call so it does not issue the
   separate client credential. Keep the existing operator-TLS bypass and warning on failed reissue.
   Keep the full-start check where it is. A waiting listener is a successful start of that page.
2. **Restricted start and reset.** Keep the restricted box's TLS files untouched. `boot.reconcile.test.ts`
   already checks a real HTTPS takeover and the unchanged PEM. A fenced box keeps its existing
   addresses until an eligible start. Keep `tls/joined.json` after promotion. It records that the box
   holds the old venue's authority, which a plain reset must discard before the box can host another
   venue. Run the existing joined and never-joined cases in `scripts/waitron-sh.test.mjs` and the
   staged-reset cases in `apps/server/src/reset-request.test.ts`. Read the marker's other consumers
   in `membership-removal-api.ts` and `scripts/box/upgrades/host.mjs` before asserting what it means.
3. **Interrupted reissue.** A1308 fl6 (#2822) already replaced the two writes and rollback with one
   flushed `server.pem`. Run `apps/server/src/box-secrets.test.ts` for failures before and at rename,
   after rename, and the next-start snapshot. The receipt is a matching pair that a TLS listener
   accepts. Drop this stale claim rather than add coverage for rollback code that has been removed.

Update `docs/backlog/replication-cloud.md` and `docs/developers/conventions-data.md` with what the
checks establish. Run the changed boot suite and focused peer, restore, leaf, entry and reset checks,
then two Claude run-it reviews and current-head CI. This item leaves the bucket and shutdown waits,
connection repair, startup admission and promotion untouched. Estimate about 20 added production
lines and 65 added test lines, plus the plan and backlog/convention edits.
