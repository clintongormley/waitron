# Waitron Cloud moves to the new box by itself, for live restaurants too (A2771 entry 6, with A1818)

Lane O, 1 January 2027. Read on Waitron `1ade6196ec` and Waitron Cloud `364674116`. File paths under
"In Cloud" are in the waitron-cloud repository; all others are in `apps/server/src/`.

**The owner, 1 January 2027:** "No, finish the automatic move".

**In short.** The move is built and has worked between two boxes on Test Cloud, twice. A live
restaurant is kept out by checks on both sides that let only practice restaurants through. Take
those checks away, fix three things that only a live restaurant meets, prove one safety case the
owner asked for, then ask the owner to switch it on.

**A1818 and this are one piece of work.** A1818 (lane I, blocked since 2 December) is the planned
change of box; its Cloud half is D684 and the emergency is D685. All their code has landed. All that
A1818 still waits for is being switched on, which is step 4 here. Close A1818 into A2771 and keep one
entry.

## Reuse search

Commands: `git grep -nE "environment (!==|===) \"(test|preproduction)\""` over `apps/server/src/cloud-*`
and `boot*`; `git grep -nE "plannedHandover|emergencyHandover|test-venue-levels|reconnect|movePlacement"`
over Cloud's `packages/*/src` and `deploy`; `git log --since=2026-12-13` on the same files; lane G's and
lane J's archives for D643-Q, D684 and D685.

| Found                                                                                                                | Used? | Why                                                                                        |
| -------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------ |
| Both senders and the keys of the next box: `cloud-handover-box.ts`, `-sender.ts`, `-keys.ts`, `cloud-emergency-*.ts` | Yes   | Unchanged except for the practice-only checks                                              |
| Cloud's two routes: `packages/account-http/src/planned-handover.ts`, `emergency-handover.ts`                         | Yes   | Same routes and messages; no new format                                                    |
| `reconnect` in `packages/account-http/src/app.ts:159`                                                                | Yes   | Moves a live restaurant's Cloud backups to its new box; today only the owner's approval calls it |
| `applyCloudEmergencyChart` (`node-membership-api.ts:178`)                                                            | Yes   | Stops an old box on the new box's signed list, as if that list had arrived over the restaurant's network |
| Gateway settings for live restaurants (`CLOUD_CUSTOMER_MENU_CELLS`)                                                  | Yes   | The address stays on the same gateway                                                      |
| `movePreparationPlacement` (going live while connected, A2581)                                                       | No    | One box changing from practice to live, with an owner or the same box signing              |
| `onReplacementChart` (`cloud-startup.ts:12`)                                                                         | No    | For a restored box: it needs a list signed with the old box's own key. Leave it as it is   |
| The Test Cloud rehearsals of 5 and 14 December                                                                       | Yes   | Step 3 repeats them on today's code and adds the case that is still open                   |

## What a restaurant gets, and when

After a planned change of box, or when the spare takes over from a dead main box, the guest menu,
phone ordering, online bookings, Cloud backups and Cloud emails carry on from the new box. The
restaurant's web address and printed codes stay the same and nobody presses **Connect to Cloud**. In
the 14 December rehearsal the menu was away for 183 seconds (planned) and 67 seconds (emergency).
The tills never wait for any of this.

It starts when the owner says yes at step 4. Until then a live restaurant connects again by hand,
as now. Today that is also true of a Preparation or Demo restaurant on the real Cloud: only Test
Cloud has the two settings.

## What the real Cloud does today, and why

**An ordinary Connect, when the new box names the old box's restaurant:** the same on test and on
live. Once a Cloud owner approves, the old box's registration ends, the new one begins and the address
follows (`packages/registration/src/index.ts`, `packages/remote-access/src/placement.ts:138`). For a live
restaurant the backups move too (`packages/registration/src/pairing.ts:493`).

**The automatic move:** refused. The real account server cannot even be started with it.

**Why it was stopped.** I found no decision against live restaurants. I found an order of work:

- The owner, 2 December: "Yes, planned only (Recommended)". The watcher's record of what that approved:
  "built on Test Cloud first, switched on only once the out-of-date case is proven refused".
- The owner, 3 December, for emergencies: "Move it automatically", with "24 hours" for how long the
  spare's permission lasts.
- A1847's plan: "Production enablement is outside this slice."
- Cloud's D685 design also refused any live replacement at the same address. D757 removed that on 23
  December: "Tunnel setup no longer refuses to move a real venue's address to the box that replaced the
  old one."

So there is one safety condition, and this is how it and its neighbours are met:

| Worry                                                  | Answer                                                                                                                                                |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| An out-of-date request moves the address after the old box is main again | Cloud accepts a planned request for 15 seconds only and the old box stays stopped for longer. Tested in each half, **never end to end in one pair of boxes**. Step 3 does that; nothing is switched on before it passes |
| A stranger takes the address, as no owner approves     | The old box itself signs: at the moment of a planned change, or by naming its spare during the last 24 hours                                          |
| Both boxes answer guests                               | The gateway is built to drop the old box before it serves the new one. Pass rule 2 checks it again                                                                   |
| Cloud stops a live main box wrongly                    | The box obeys only a list signed by the restaurant's own boxes, checked on the box. Cloud cannot write one                                            |

## What is missing for a live restaurant

**In the box**

1. Practice-only checks: `cloud-handover-box.ts:38`, `cloud-emergency-spare.ts:131`,
   `cloud-handover-connection.ts:24,63,78`, `cloud-client.ts:445,463,988,993`,
   `cloud-boot-connection.ts:102,283`, `cloud-installation.ts:380,427,514,768`, `boot.ts:2133`.
2. **A live box cannot read back the connection the move saves.** `cloud-client.ts:267` refuses it, so
   the move would appear to work and Cloud would then be lost with `cloud.state_invalid`. Lifting only
   the checks in 1 would have shipped this fault. Proved by a throwaway test (see "What I ran").

**In Cloud**

1. Practice-only checks: `packages/account-http/src/app.ts:130-131,220`, `planned-handover.ts:25,60,78,94,116,119`,
   `emergency-handover.ts:24,30,32,46,47`, `packages/registration/src/installations.ts:152,178,179`.
2. **The restaurant's row is not locked during a live move.** On the real Cloud `requireVenueService`
   returns at once (`packages/registration/src/venue-service-permissions.ts:88`), and the move relies on
   the lock it takes on Test Cloud. Take it in the move itself.
3. **The Cloud backups stay with the old box.** The move changes the address only. Without
   `reconnect`, a live restaurant's Cloud backups would stop after a move.
4. No setting on the real server: `packages/account-http/src/server-cli.ts`, `deploy/one-host/compose.yaml`.

## The steps

Each leaves its main branch working on its own. Steps 1 and 2 can be built now, side by side, without
touching the live Cloud. Either can land first: a box refused by Cloud carries on as today.

### Step 1. Cloud: both moves work for a live restaurant, switched off (waitron-cloud)

Remove the checks; lock the restaurant's row in `moveHandoverPlacement`; call `reconnect` inside the
same transaction, taking the backup policy lock first as `pairing.ts:494` does; add one setting,
`CLOUD_BOX_MOVES`, off unless it says `true` and refused without `CLOUD_CUSTOMER_MENU_CELLS`, beside
`CLOUD_PREPARATION_GO_LIVE`. Live, Preparation and Demo restaurants take the same path.

Tests first, in `packages/account-http/test/tunnel-provision.test.ts` with the real server's settings
and a live restaurant:

- Planned and emergency: `assert.equal(response.status, 200)`, same public address, new installation.
  Fails today: the server does not start, `planned_handover.test_mode_required` and
  `emergency_handover.test_mode_required`. Line 94 of that file asserts the old refusal and changes.
- `backup_locations.installation_id` equals the new installation. Fails until `reconnect` is called.
- The old box's next renewal answers `{error: 'revoked', emergencyChart}`.
- A planned move waiting for the restaurant's row past its deadline changes nothing. The Test Cloud
  case at line 271, now on the live settings; fails without the new lock.
- With the setting off, a planned request answers 503, an emergency request 404, and naming a spare is
  refused, as now.

Not a landing request: the lane writes `## READY TO LAND (Cloud): #<PR>`.

#### Step 1, land check

Land-check:
product: 60-150
tests: 180-400
files:
- packages/account-http/src/app.ts
- packages/account-http/src/server-cli.ts
- packages/account-http/src/planned-handover.ts
- packages/account-http/src/emergency-handover.ts
- packages/registration/src/installations.ts
- packages/registration/src/venue-service-permissions.ts
- packages/account-http/test/*.test.ts
- packages/registration/test/*.test.ts
- deploy/one-host/compose.yaml
- deploy/one-host/compose.test.mjs
- deploy/one-host/README.md
- docs/waitron-integration-contract.md
- docs/backlog/venue-registration.md

### Step 2. Waitron: a live box sends the move, keeps it and obeys it

Remove the checks in the list above, including `cloud-client.ts:267`. Delete conditions rather than
add a second branch for live: `boot.ts` is 8 lines below its size limit and `cloud-client.ts` 4.

Tests first:

- `cloud-handover-box.test.ts`, live: after a planned move and after an emergency move, a **new**
  connection object reads the saved file and gives the new installation. Fails today: nothing is sent;
  with only the sender opened it fails with `cloud.state_invalid`.
- `spare-follow.test.ts`, live: the main box's renewal names the spare. Fails today: no
  `emergencySpare` in the request. When Cloud refuses the name, the box stays connected.
- `cloud-installation.test.ts`, live: an old main box that reaches Cloud but not the spare stops
  selling on the new box's signed list. Fails today: the list is ignored. A list signed by a stranger
  changes nothing.
- `cloud-installation.replaced.test.ts` and `boot.stop-mark.test.ts` stay as they are and pass: the
  stop after a restore is not touched.

**The owner lands this one:** it changes when a live main box stops. A main box that is alive but cut
off from its spare will stop as soon as it hears from Cloud that the spare took over, where today it
sells until the two boxes see each other. That is the one-seller rule working sooner. **Take over
again** works as it does now. CLAUDE.md section 5 gains that sentence in this pull request.

#### Step 2, land check

Land-check:
product: 20-90
tests: 150-380
files:
- apps/server/src/cloud-*.ts
- apps/server/src/boot.ts
- apps/server/src/boot-restricted.ts
- apps/server/src/spare-follow.test.ts
- apps/server/src/peer-status-api.test.ts
- CLAUDE.md
- docs/developers/cloud-connection.md
- docs/developers/conventions-data.md

### Step 3. The two-box rehearsal, on Test Cloud only, then the guide and the lists

After 1 and 2. The pull request carries the result, one guide sentence in every language ("After
another box takes over, Waitron Cloud moves to it by itself", beside the steps for connecting again,
which stay for a restored box), and corrects the backlog lines that still say the 5 December
rehearsals are to come.

#### Step 3, land check

Land-check:
product: 0-0
tests: 0-0
files:
- apps/server/src/guide/*/servers.md
- apps/server/src/guide/*/backup-recovery.md
- docs/backlog.md
- docs/backlog/replication-cloud.md

### Step 4. Switch it on (the owner's yes, no code)

See "What needs the owner".

## The rehearsal

**Boxes.** A (main) and B (spare): two practice boxes on separate Linux hosts, both on one image built
from step 2's commit, one practice restaurant with a published menu, a table code and Cloud backups.
Never a live box: it would file with the tax agency. What this cannot show is the live setting itself;
steps 1 and 2 test that in each half.

**Cloud.** The shared Test Cloud on step 1's commit. Book the window with lanes G and J, save its
settings, then set `CLOUD_TEST_PLANNED_HANDOVER=1`, `CLOUD_TEST_EMERGENCY_HANDOVER=1` and the live menu
settings on the account service. Restore them afterwards, pass or fail, and read them back.

**Order, one plain command at a time:**

1. Join B to A, then connect A to Cloud; wait for the renewal that names B. Open the menu once and hold
   one staff connection open. From a third machine, ask for the menu and staff addresses every two
   seconds with `curl`, writing time, status and which box answered.
2. **Planned:** on A, **Servers**, hand over to B. Wipe A and join it again as the spare.
3. **Out-of-date request:** repeat a planned change with B's traffic to Cloud going through a plain
   `socat` forwarder on B's host. Stop the forwarder (`kill -STOP`) once B has A's signed answer. Wait
   out the hold, take the restaurant back on A through the emergency path, then `kill -CONT` so B's old
   request arrives late.
4. **Emergency:** from a good start, cut only the link between A and B (`docker network disconnect`),
   leave A able to reach Cloud, and take over on B. Reconnect A.

**Pass rule, written before the first run. All must hold:**

1. After each move the menu, a dish, its photo, the table code and the staff address answer 200 from B at
   the same addresses, without anybody pressing Connect.
2. No answer from A comes after the first answer from B, on either address.
3. The late request (item 3 above) gets a refusal; A keeps the address and its registration.
4. In the emergency A stops selling after it reads the list from Cloud, before the A–B link returns.
5. A's return changes nothing: the addresses still reach B ten minutes later.
6. B uploads a backup after each move and Cloud lists it under the restaurant.
7. B restarts and is still connected to Cloud.

Write down the gaps and failed requests; they are not part of the rule (the watcher, 13 December: "No
zero-failure rule and no maximum gap"). Any failure means Cloud is not switched on, and is written up by number.

If the late request cannot be staged, say so and ask the owner; do not count it as passed. Lane G could not stage
it on 4 December with an ordinary network cut, because the signed answer was never saved.

## What needs the owner

1. **Landing step 2** (it changes when a live main box stops).
2. **Before anything touches the live Cloud, after the rehearsal passes:** updating the real Cloud to
   step 1's version, and setting `CLOUD_BOX_MOVES=true` on its account service. Turning it off again is
   the same setting.

## If a person sees anything

Current design: no screen changes and no new words on a screen. **Cloud services** on the new box shows
the connection it shows today after connecting by hand.
Pieces used: none new.

## What this does not do

- No automatic move for a restored box, or when the old box never named the spare in the last 24 hours:
  those connect by hand with the owner's approval, as now.
- No retry after Cloud restarts in the middle of a planned move (the real Cloud runs one account
  process and keeps the 15-second question in memory): connect by hand.
- No new screen, no new message format, no second setting for emergencies.

## Open questions for the owner

1. **Once the rehearsal passes, switch it on for everyone at once?** Recommended: first one Preparation
   restaurant of ours on the real Cloud, one planned change and one emergency, then leave it on. It is
   the only way to see the real server do it without a live restaurant.
2. **A restaurant that uses Cloud only for backups or email, with access from outside turned off, has no
   address to move, and Cloud refuses the automatic move.** Recommended: leave it on **Connect to
   Cloud** for now, and look again if real restaurants choose that set-up. Until someone presses it, its
   Cloud backups stop after a change of box, as they do today.

## What I ran, and what I only read

Ran:

- Box, the eight existing test files for the move, naming the spare and being replaced: 190 passed of 190.
- Box, a throwaway test of the saved connection: practice after a move `readable`, live connected by
  hand `readable`, live after a move `cloud.state_invalid`.
- Cloud, in a scratch copy: `tunnel-provision.test.ts` unchanged, 41 passed of 41.
- Cloud, in that copy, two added tests with a live restaurant on the real server's settings: both failed
  at server start as quoted above. With the checks lifted and the row lock added (about 20 changed
  lines), both the planned and the emergency move passed at the same address. That trial did not include
  the backups.

Only read: that the backups stay behind, that the row lock is missing on the real settings, the gateway's
order of dropping and serving, and the December rehearsals (their own result files are gone; lane G's and
J's archives and Cloud's `docs/backlog/guest-menu.md` record the outcome).
