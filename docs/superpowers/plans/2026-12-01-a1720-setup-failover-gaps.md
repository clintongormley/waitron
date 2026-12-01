# A1720 setup and failover backlog plan

Keep the [failover backlog](../../backlog/replication-cloud.md#bundle-remaining-setup-and-failover-gaps) focused on work that still needs doing. Give the owner their new master key even if provision's final setup record write fails. Claude reviewed the plan, and the watcher cleared it with amendments at 03:52 on 1 December 2026 in Lane D's `questions.md`. Six focused runs on `ba9e97915a` passed 516 cases. Server paths below start in `apps/server/src/`.

## Setup and removal

- **Completed adopt replay.** Retire the restart claim on source reading. Finish joining requires an approved handle and a saved operation at `started` (`setup-operation-routes.ts`). `setup-api.join.test.ts:431` checks one restart and refusal of a busy resend in the same process.
- **Completed provision replay.** Retire the normal-boot restart gap on source reading. Provision saves `trading.env` before completion, and normal boot uses it to select trading (`setup-operation-routes.ts`, `boot.ts`). `setup-api.test.ts:781` remounts setup and checks the saved answer. Neither replay retirement exercises the POST across a real restart. Routes that skip the saved setup record were not tested in that window.
- **Incomplete adopt.** Retire the resend and reset uncertainty. `setup-api.join.test.ts:494` checks refusal and reset staging. `spare-join-environment.e2e.test.ts:203` checks a failure at the last write, restart into setup and reset. With trading settings saved, startup discards a staged reset and keeps the files (`reset-request.test.ts:620`). Joining boot runs `runFinishAdoption` (`boot.ts:1837–1858`).
- **Failed completion write.** Adopt and restore already restart after the error reply (`setup-api.test.ts`, both route groups). For provision, reproduce the final write failure while the saved state is `publishing`. Keep the initial key reply and restart after it finishes, with a warning for the failed write. Check that the reply, recovery pack and stored key record agree. This uses the existing response and restart path.
- **Surviving listing.** Keep one medium follow-up. The join sends the address to the main box (`box-join-attempt.ts`), but the incomplete-adopt record saves only the environment (`setup-operation-routes.ts`) and setup status omits record data (`setup-api.ts`). Showing the right Servers row after reload needs a saved address, a status field and localized reset-screen text. Test the address after an interrupted join and reload. `apps/setup/src/setup-app.test.ts:2737` checks the Servers link today.

## A63 membership findings

- **(i) and (v).** Keep one qualification line for trust after a recorded removal and with a stale chart. The gap comes from source reading (`packages/membership/src/endorsement.ts:48–51`). The legitimate retirement and recorded-clearance cases are controls (`packages/membership/src/verify.test.ts:369`, `promote.test.ts:326`).
- **(ii).** Retire the paired-start gap. Signed peer status saves newer verified charts (`start-peer-check.ts:193–214`, `boot.start-check.test.ts:642` uses a signed fixture). Keep one line under **Boot membership fetch** for the live GET on non-mirror boots with a mirror link (`boot.ts:2176–2203`). The management route refuses the missing credential (`management-api.membership.test.ts:257`). Before retiring the call, check startup where the mirror link names a box outside the signed check’s selection (`boot-peer-check.ts:142–149`).
- **(iii) and (iv).** Retire separate entries. Promotion refuses recorded clearance (`promote.test.ts:326`). Approval refuses eviction, clearance and a full chart before reservation (`mirror-bundle-api.test.ts:1264,1307,2149`). Signed startup receives newer charts from joined peers. The stale-chart limit belongs with (v).
- **(vi).** Keep one line for what refusal the spare should see and when. Manager refusal wording and the spare's ordinary waiting answer have separate checks (`apps/dashboard/src/screens/servers-screen.joins.test.ts`, `box-join-api.test.ts:298`). Check both boxes together once the answer is decided.
- **(vii).** Keep one line for the unmeasured removal-then-promotion sequence on started boxes.
- **Cookie domain and fixture wording.** Retire the normalization question (`config.test.ts:375`). Drop the no-profile and history-tag wording notes as test maintenance.

## Change and check

- Edit `setup-operation-routes.ts` and the existing case in `setup-api.throwaway.test.ts`, about 10 production lines and 35 test lines added. Run focused setup and restart tests, then two Claude run-it reviews and PR CI.
- Edit `docs/backlog/replication-cloud.md`, about 35 lines removed and 20 added. Check links and keep the “Still open after A63 (ii)” pointer from boot.
