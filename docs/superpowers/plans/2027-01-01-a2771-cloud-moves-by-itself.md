# Waitron Cloud moves to the new box by itself, for live restaurants too (A2771 entry 6, with A1818)

The owner, 1 January 2027: "No, finish the automatic move". A is the main box, B the spare. The watcher
cleared this plan that day at 19:31 with six changes, which are in the text below.

**What a restaurant gets.** After a planned change of box, or when B takes over from a dead A, its web
address, online orders, bookings, Cloud backups and Cloud emails carry on from B. Nobody presses
**Connect to Cloud**. **Dashboard outside the restaurant** is off on B until somebody turns it on there.
It starts at step 4. No screen changes.

## Reuse search

Both moves are built and passed on Test Cloud on 5 and 14 December, so this plan mostly deletes
"practice only" checks. A1818 is the planned half, landed and waiting only to be switched on: one piece
of work, one entry. Reused as they are:

- Box: `createCloudHandoverSender` and `emergencyCloudMove` (the two requests), `adoptPlannedHandover`
  (saves the connection), `emergencySpareReader` (B's keys) and `applyCloudEmergencyChart` (A's stop).
- Cloud: `planned-handover.ts`, `emergency-handover.ts`, and `reconnect` for the backups.

## What is missing

Line numbers and trial patches: lane O, `receipts/a2771/entry6-lines.txt`.

- **Box:** practice-only checks. A live box also refuses to read back the connection the move saves.
- **Cloud:** practice-only checks, no lock on the restaurant's row, backups left with the old box, and
  no setting on the real server.
- **Both: access from outside never turned on,** as it is on a live box until somebody turns it on. A
  then never asks for a move. Steps 1 and 2 include these restaurants: the connection, backups and
  emails move, without an address. Cloud lists such a box's access as `unconfigured`, and B reads that,
  so the boxes send each other nothing new. A restaurant that turned access on and later off does not
  move in a planned change, nor in an emergency once A has renewed: **Connect to Cloud** there. Turning
  access off sends that renewal at once, and turning it on again sends one that names B; if Cloud
  cannot be reached, the next renewal tells it.

## How Cloud knows the switch is genuine

**Planned:** A signs it at that moment. Cloud accepts it for 15 seconds.

**Emergency:** while A is connected, its hourly renewal names B and B's keys. B later signs the request
and the restaurant's new list of boxes with those keys. **Cloud does not check that A is dead, or that
anybody signed in. It takes B's word.** B's own program asks for a **Manage boxes** sign-in, a statement
that A is switched off, and no answer from A.

- **B only lost sight of a healthy A:** nothing happens by itself. If a person takes over anyway, A
  stops at its next contact with Cloud, usually within about a minute.
- **B is stolen or its disk copied:** the keys are enough, from anywhere. The thief takes over the
  restaurant's Cloud connection and A stops selling. **Take over again** on A, then **Connect to
  Cloud**, ends it. **Remove from venue** prevents it from A's next renewal, within about an hour.
- **24 hours** is how long the naming lasts after A's last renewal. It does not limit a stolen B while A
  is online, because A keeps naming it.

## Steps

Tests first. Steps 1 and 2 can be built now, in either order; Cloud's setting is off.

**1. Cloud (waitron-cloud).** About 50 to 120 product lines.

- Lock the restaurant's row in both callers, after the service check and before the old box's row. An
  owner's approval locks in that order.
- Move the backups with the existing `reconnect`. Move the address only if there is one.
- Use the live menu settings for the move and for repeat answers. Skip the plan-level check, which
  refuses live restaurants.
- `CLOUD_BOX_MOVES`, off by default, turns on both existing options.

Failing first, in `tunnel-provision.test.ts`: live, planned and emergency, access on and off, each
expects 200 and the backups under the new registration. Today the server refuses to start. Also: a
move crossing an owner's approval, where both finish; and the backups following in Test Cloud's mode.
Two cases that assert the old refusal change; the receipt names them.

Files: `packages/account-http/src/` `app.ts`, `emergency-handover.ts`, `planned-handover.ts` and
`server-cli.ts`, `packages/registration/src/installations.ts`, `deploy/one-host/` `compose.yaml`,
`.env.example` and `README.md`, and the contract page. Tests: about 150 to 250 lines in
`tunnel-provision.test.ts`, `server.test.ts` and `compose.test.mjs`.

**2. Waitron.** Three places are not plain deletions. The first two also carry the stop after a restore:

- `cloud-installation.ts:768` returns whichever list Cloud sent.
- `cloud-boot-connection.ts:283` tries the restore check first, and only if that does not apply, the
  emergency list. `boot.stop-mark.test.ts`, "checks a solo Live box's own newer Cloud list only after
  restore (safe mode)", keeps that stop.
- In safe mode the once-a-minute renewal names the saved spare too, or Cloud would forget it.

Failing first: a live box moves, restarts and is still connected, with access on and never turned
on; a live A names B; a live A stops on the emergency list, running and in safe mode. Five tests that assert the old
refusals change; the receipt names them. CLAUDE.md section 5 says when a live A now stops. The owner
lands this.

### Step 2 land check

Land-check:
product: 80-180
tests: 220-750
files:
- apps/server/src/boot.handover-destination.test.ts
- apps/server/src/cloud-boot-connection.ts
- apps/server/src/cloud-client.ts
- apps/server/src/cloud-client-services.ts
- apps/server/src/cloud-emergency-spare.ts
- apps/server/src/cloud-emergency-stop.test.ts
- apps/server/src/cloud-handover-box.ts
- apps/server/src/cloud-handover-box.test.ts
- apps/server/src/cloud-handover-connection.ts
- apps/server/src/cloud-handover-sender.ts
- apps/server/src/cloud-installation.ts
- apps/server/src/cloud-installation.test.ts
- apps/server/src/node-membership-api.ts
- apps/server/test/cloud-installation-fixture.ts
- apps/server/src/boot.ts
- apps/server/src/boot.safe-mode.test.ts
- apps/server/src/handover-fetch.test.ts
- apps/server/src/node-membership-api.test.ts
- apps/server/src/cloud-installation.replaced.test.ts
- apps/server/src/peer-status-api.test.ts
- apps/server/src/spare-follow.test.ts
- CLAUDE.md
- deploy/tunnel/README.md
- docs/developers/cloud-connection.md
- docs/developers/conventions-data.md
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-02-a1818-planned-cloud-handover.md
- docs/superpowers/plans/2026-12-04-a1832-emergency-cloud-address.md
- docs/superpowers/plans/2026-12-04-a1847-emergency-cloud-sender.md
- docs/superpowers/plans/2026-12-04-a1866-late-cloud-pairing.md
- docs/superpowers/plans/2027-01-01-a2771-cloud-moves-by-itself.md

**3. Rehearse, then the guide and backlog.** The guide, in every language: after another box takes
over, Cloud moves to it by itself. If the spare is stolen, remove it from the venue at once; Cloud stops
trusting it when the main box next renews, within about an hour. Then change the passwords typed since.

### Step 3 land check

Land-check:
product: 0-30
tests: 0-0
files:
- apps/server/src/guide/*/servers.md
- apps/server/src/guide/*/backup-recovery.md
- docs/backlog.md
- docs/backlog/replication-cloud.md

**4. Switch on, after the owner's yes.** Practice boxes never run the code that is only for live
restaurants, so the rehearsal does not reach it: switching on is its first real run. Update the real
Cloud and set `CLOUD_BOX_MOVES=true`, for everybody. Try one restaurant of ours each way. Turn it off if either fails.
`docs/backlog/replication-cloud.md` then says that Cloud also ends the time both boxes sell.

## Rehearsal, on Test Cloud only

Two practice boxes on separate hosts, on step 2's build. Turn on Test Cloud's two move settings and its
live menu settings; restore them afterwards. Join B before connecting A.

1. One planned move with access from outside on.
2. One emergency move with access never turned on: block B's address in A's firewall, leave A its
   internet, take over on B, unblock.

**It passes only if:**

1. Menu, photo and table code answer from B at the same addresses. The staff address opens the
   Dashboard after **Dashboard outside the restaurant** is turned on at B.
2. No answer comes from A after B's first.
3. With access never turned on, B is connected, its access stays off, and a backup and an email go through.
4. In the emergency, A stops selling before the block is lifted. Its return changes nothing.
5. B uploads a backup after each move, and is still connected after a restart.

Not included: restored boxes, and A after **Take over again**, connect by hand. Also not rehearsed
(watcher, 1 January 2027, 19:31): a late confirmation after the old box returns.

## Is the spare's word enough?

Not asked again (watcher, 1 January 2027, 19:31). On 3 December 2026 the owner chose "Move it
automatically", told that the old box might be cut off and still running, and "24 hours". Those
questions did not say that Cloud takes the spare's word without checking; the watcher settled that on 3
December at 19:32, and records that the owner was told on 1 January, in chat, what a stolen spare could
do. On 1 January the owner chose to finish the move.
