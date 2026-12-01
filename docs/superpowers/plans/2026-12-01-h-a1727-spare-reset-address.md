# Find the spare in Servers after an interrupted join

Lane H A1727 implements the [setup gaps entry](../../backlog/replication-cloud.md#setup-replay-incomplete-adoption-and-membership-trust).
If **Finish joining** stops after its first saved step, staff can reload Setup, open **Reset this
box**, and use the address shown there to find the spare on the main box’s **Servers** page.

## Build and verify

1. Start with two failing assertions. Extend `apps/server/src/box-join.reset-spare.e2e.test.ts`.
   After the real interruption and spare restart, read `interruptedAdopt.contactUrl` from
   `/setup-api/status` before reset. Assert it is present and differs from `pair.urlS`, the address
   used to open Setup. In `/management-api/servers`, assert exactly one row has that address and its
   `nodeId` equals the pair link’s `peerNodeId`. Sign in with `managementHeaders` from
   `testing/spare-join-scenario.ts`. After `resetStoppedJoin`, check that status drops the offer.
   Keep the original reset and startup checks. Extend the reset-link case in
   `apps/setup/src/setup-app.test.ts` to assert the displayed address on a refused Finish joining
   and after mounting Setup again with the interrupted status and the same tab storage. Keep the
   main Servers link assertion. Run each file with `pnpm --filter @waitron/server exec vitest run
   src/box-join.reset-spare.e2e.test.ts` and `pnpm --filter @waitron/setup exec vitest run
   src/setup-app.test.ts`. The old server response omits the address and the old browser flow
   loses the reset offer on reload.
2. In `apps/server/src/box-join-attempt.ts`, add `contactUrl: string` to `JoinedBox` from
   `current.hello.contactUrl`. Update its fixtures and the hello-to-approval equality assertion in
   `box-join-attempt.test.ts`. In `setup-operation-routes.ts`, add the value to the same
   `venue_committed` write that carries `environment` before adoption changes the spare. In
   `setup-api.ts`, project `interruptedAdopt: { contactUrl?: string }` from that record when
   `isUnfinishedAdopt` holds, `setupBusy()` is false at response time and the request meets the same
   HTTPS-or-loopback rule as Setup’s join routes. Read only the saved string. The status handler
   calls `setupBusy()` when it answers, after the operation routes have mounted. Use
   `apps/server/src/setup-api.test.ts` to pause a real adopt request after the phase write and show
   that the offer appears only after the request fails. The offer belongs to the existing setup
   record, which the reset already clears.
3. Type `SetupStatus.interruptedAdopt` in `apps/setup/src/api/client.ts`. In `setup-app.ts`, handle
   first-setup ownership first, then use that marker in boot or the connection check to reopen the
   existing provisioning message and its reset action. This precedes Cloud sign-in continuation
   and the connection screen’s ordinary navigation on replies carrying the marker. In the failed
   Finish joining path, reuse the existing status read and check the same marker for an interrupted
   join. Change the test for the explicit
   `setup.adopt_incomplete` reply to allow one detail read and keep its generic reset offer if that
   read fails. Keep the existing no-read assertions for an active setup, an already configured box
   and a lost connection. Keep the main Servers link when the tab knows it. In
   `screens/reset-screen.ts`, add the saved address as wrapping plain text beside the row instructions,
   with an English and Spanish label in `i18n/strings/finish.ts`. Its source is the join request,
   including when Setup discovery, the browser address or the QR label gives another address.
4. Rerun the red files and the focused join, setup API, reset and reset-screen suites, plus setup
   and server typechecks. Keep the queue’s unchanged fiscal and till menu checks. Capture the reset
   screen in English and Spanish on phone and desktop and get Lane P’s visual check before landing.
   Update `apps/server/src/guide/{en,es}/servers.md` under **Add a spare box** and remove the
   completed line from `docs/backlog/replication-cloud.md`. Run `guide-content.test.ts` and
   `scripts/guide-links.test.ts`, sign off the product commit, then finish and land the branch.

Expect about 65 product lines and 105 test and fixture lines, plus the two guide edits. The existing
reset flow begins when Finish joining records its first write. The period between approval on the
main box and that first write is outside this reset flow. In another tab, follow the generic Servers
instructions and use the same displayed spare address.
