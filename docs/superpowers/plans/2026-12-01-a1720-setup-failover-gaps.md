# A1720 setup and failover backlog plan

Keep the [failover backlog](../../backlog/replication-cloud.md#bundle-remaining-setup-and-failover-gaps) focused on work that still needs doing. The watcher assigned A1720 at 03:31 on 1 December 2026. Six focused runs on `ba9e97915a` passed 516 cases. Server paths below start in `apps/server/src/`.

## Setup and removal

- **Completed adopt replay.** Retire the restart claim. Finish joining requires an approved handle and a saved operation at `started` (`setup-operation-routes.ts:530–583`). `setup-api.join.test.ts:431` checks one restart and refusal of a busy resend.
- **Completed provision replay.** Retire the normal-boot restart gap. Provision saves `trading.env` before completion; the next normal boot goes to trading (`setup-operation-routes.ts:399–429`, `boot.setup-routes.test.ts:1307`). `setup-api.test.ts:781` checks a remounted setup route returns the saved answer without provisioning again.
- **Incomplete adopt.** Retire the resend and reset uncertainty. `setup-api.join.test.ts:494` checks refusal and reset staging. `spare-join-environment.e2e.test.ts:203` checks a failure at the last write, restart into setup and reset. With trading settings saved, startup discards a staged reset and keeps the files (`reset-request.test.ts:620`). Joining boot runs `runFinishAdoption` (`boot.ts:1837–1858`).
- **Failed completion write.** Retire the restart uncertainty. `setup-api.test.ts:3455` checks restart after the error reply. The saved operation blocks another adoption or operation kind (`setup-operation-routes.ts:570`, `packages/provisioning/src/setup-operation.ts:111`). The trading-settings guard covers any reset staged before restart.
- **Surviving listing.** Keep one follow-up to identify the Servers row after reload. Main keeps its approval and pending link (`mirror-bundle-api.ts:109–180`). `spare-join.test.ts:127,156` checks when the keyed venue row appears. `apps/setup/src/setup-app.test.ts:2737` checks the Servers link. Matching the row after reload spans the saved operation, status and screen (`setup-operation-routes.ts:544–550`, `setup-api.ts:181–186`). A future test should reload an interrupted join and match the reset page to the primary’s row.

## A63 membership findings

- **(i) and (v).** Keep one qualification line for trust after a recorded removal and with a stale chart. The gap comes from source reading (`packages/membership/src/endorsement.ts:48–51`). The legitimate retirement and recorded-clearance cases are controls (`packages/membership/src/verify.test.ts:369`, `promote.test.ts:326`).
- **(ii).** Retire the paired-start gap. Signed peer status saves newer verified charts (`start-peer-check.ts:193–214`, `boot.start-check.test.ts:642` uses a signed fixture). Keep one line under **Boot membership fetch** for the live GET on non-mirror boots with a mirror link (`boot.ts:2176–2203`). The management route refuses the missing credential (`management-api.membership.test.ts:257`). Before retiring the call, check startup where the mirror link names a box outside the signed check’s selection (`boot-peer-check.ts:142–149`).
- **(iii) and (iv).** Retire separate entries. Promotion refuses recorded clearance (`promote.test.ts:326`). Approval refuses eviction, clearance and a full chart before reservation (`mirror-bundle-api.test.ts:1264,1307,2149`). Signed startup receives newer charts from joined peers. The stale-chart limit belongs with (v).
- **(vi).** Keep one line for what refusal the spare should see and when. A refused approval leaves the request waiting (`box-join-api.ts:392–398,465–468`). Manager wording and the spare's waiting answer have separate checks (`apps/dashboard/src/screens/servers-screen.joins.test.ts`, `box-join-api.test.ts:298`). Check both boxes together once the answer is decided.
- **(vii).** Retire the missing-row premise for joined spares. Joining requires a matching keyed row (`finish-adoption.test.ts:157,179`) and unfinished-spare removal refuses a spare with that row (`membership-removal-api.test.ts:868`). The old removal-then-promotion sequence on started boxes remains unmeasured.
- **Cookie domain and fixture wording.** Retire the normalization question (`config.test.ts:375`). Drop the no-profile and history-tag wording notes as test maintenance.

## Change and check

- Edit `docs/backlog/replication-cloud.md` only, about 20–35 lines removed and 5–10 added. Preserve both linked headings and the “Still open after A63 (ii)” pointer from boot.
- Check whitespace, links and each finding’s receipt or named qualification. Use the docs-only landing flow after watcher clearance.
