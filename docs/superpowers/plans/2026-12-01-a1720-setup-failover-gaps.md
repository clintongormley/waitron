# A1720 setup and failover implementation plan

Keep normal venue setup and removal working. Keep setup busy through the restart after a successful join and prune the [existing backlog bundle](../../backlog/replication-cloud.md#bundle-remaining-setup-and-failover-gaps).
The queue ask is A1720 (watcher, 1 December 2026, 03:31). Five focused runs on `ba9e97915a` passed 503 cases. Server filenames below are under `apps/server/src/` unless stated otherwise.

## Setup and removal

- **Completed adopt replay — retire.** Finish joining requires the live handle for an approved browser and accepts only `started` in the saved operation.
  See `setup-operation-routes.ts:530–583` and `setup-api.join.test.ts:431` “finishes an approved join for the page holding its handle, and only once”.
- **Completed provision replay — retire as restart recovery on normal boot.** The provision route saves `trading.env` before marking completion, and the next normal start skips setup routes (`setup-operation-routes.ts:399–429`, `boot.ts:1368,1385,1484`).
  Keep the receipt in `setup-api.test.ts:781` “reports completed persistent progress and replays it after a process restart”. Its freshly mounted setup route returns the saved result without provisioning again.
- **Incomplete adopt — retire the retry and reset uncertainty.** `setup-api.join.test.ts:494` covers refusal on resend and a staged reset. `spare-join-environment.e2e.test.ts:203` covers failure at the last write, restart into setup and reset. Adopt writes `trading.env` last (`adopt.ts:233–245`).
  Setup can stage a reset without separate proof only for an eligible unfinished local attempt. Keep the existing proof and wipe checks. With trading configured, the wipe refuses and joining boot runs `runFinishAdoption` (`reset-request.ts:85`, `boot.ts:1837–1858`).
- **Finding the surviving listing — keep one operator follow-up.** Local reset leaves the main box’s separately approved chart entry and pending pair link. The main box writes the spare’s keyed venue row only after its store answers (`mirror-bundle-api.ts:109–180`, `spare-join.test.ts:127,156`).
  The Servers row shows the spare’s advertised address (`box-join-attempt.ts:411`, `apps/dashboard/src/screens/servers-screen.ts:1088`).
  `apps/setup/src/screens/reset-screen.ts` gives removal directions and the link when available without naming the row. Keep a follow-up to show the matching name (`apps/setup/src/setup-app.test.ts:2737` checks the link).

## A63 membership findings

- **(i) and (v) — keep together for defensive qualification.** Trust carried over from a removed anchor remains an open question when the receiver lacks an independent signer binding (`packages/membership/src/endorsement.ts:53–90`).
  Cover what a box can know from a stale chart or while offline in the same qualification.
  Require a locally established signer identity and preserve legitimate two-box handover and retirement. Use `packages/membership/src/verify.test.ts:369` “a retirement chart signed by the box it evicts still vouches for the boxes that remain” as a positive control, with recorded-clearance refusal and signed startup below as separate controls.
- **(ii) — retire as a missing paired-start path.** `start-peer-check.ts:193–214` uses signed peer status and saves verified newer charts. `boot.start-check.test.ts:642` uses a signed peer fixture and checks the chart is held and the box starts restricted.
  Keep one line under **Boot membership fetch** to decide when to retire the legacy credential-free GET (`boot.ts:2169–2204`). It can use a mirror link alone. Signed startup selects peers from the held chart (`boot-peer-check.ts:132–151`).
  `management-api.membership.test.ts:257` “refuses a missing credential header with 401” checks the intended refusal. Keep the route and its authorization in place.
- **(iii) — retire as a missing local check.** `promote.test.ts:326` verifies the box refuses promotion and stays a mirror when its held chart records clearance. Keep the stale and offline cases under (v).
- **(iv) — retire as a separate delivery gap.** Removed or cleared IDs and full charts are refused before reservation (`mirror-bundle-api.test.ts:1264,1307,2149`). Signed startup in (ii) supplies the normal chart delivery path.
- **(vi) — keep one line for a joint protocol and screen decision on what the spare may see and when.** The manager sees the refusal while the spare remains waiting (`box-join-api.ts:392–398,465–468`).
  Separate receipts are the `mirror.membership_full` and `mirror.standby_removed` Check cases in `apps/dashboard/src/screens/servers-screen.joins.test.ts:737` and “polls a waiting request, and cancel ends it” in `box-join-api.test.ts:298`.
- **(vii) — retire the missing-row explanation for supported joined spares.** Joining requires a matching keyed venue row (`spare-join.test.ts:127`, `finish-adoption.test.ts:157,179`). Unfinished-spare removal rechecks for the row and holds the link on refusal (`membership-removal-api.test.ts:699,868`).
- **Cookie domain — retire.** `config.test.ts:375` checks configured domain lowercasing. Leave fixture naming outside the product change.

## Build the small fix test first

- [ ] Extend `apps/server/src/setup-api.test.ts:3455`, “still restarts, after the error reply is written, when the join is saved but its setup record is not”. Use the existing completion failure and make the adoption fixture reach its first write.
  Retry Finish joining while the first reply is still draining. Expect `409 setup.already_provisioning`, one adoption, zero restarts before reply finish and exactly one after it.
- [ ] Run the focused case. Expect `setup.adopt_incomplete` where the assertion requires `setup.already_provisioning`. Use `pnpm --filter @waitron/server exec vitest run src/setup-api.test.ts -t 'still restarts, after the error reply is written'`.
- [ ] In `apps/server/src/setup-operation-routes.ts:536–585`, keep the shared busy flag set once adoption requests restart, even if saving completion fails. A refusal before the restart request still releases the flag. Keep the restart-after-reply wrapper and other route behavior as they are.
- [ ] Rerun the focused case for green, then run `pnpm --filter @waitron/server exec vitest run src/setup-api.test.ts src/setup-api.join.test.ts`. Estimate 5–10 implementation lines and 8–12 test lines.

## Backlog edit during build

- Prune the retired findings from `docs/backlog/replication-cloud.md`. Keep one line each for signer trust and stale knowledge, spare refusal feedback and identifying the reset row in the existing bundle detail, and one legacy line under **Boot membership fetch**.
- Keep both linked headings and the `Still open after A63` reference for (ii), or retarget affected pointers. Update the count in `docs/backlog.md` only if stale.
- Scope is the adopt busy flag and backlog wording.
