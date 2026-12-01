# Find the spare in Servers after an interrupted join

Lane H A1727 implements [the setup gaps
entry](../../backlog/replication-cloud.md#setup-replay-incomplete-adoption-and-membership-trust).
When joining stops partway, staff can reload Setup, open **Reset this box**, and match the spare’s
displayed address to its row on the main box’s **Servers** page. The address must be the one sent
with the join, even if the browser opened the spare at another address.

## Build and verify

1. Start with two failing assertions. In `apps/server/src/box-join.reset-spare.e2e.test.ts`, extend
   the existing real two-box interruption before reset. After restarting the spare, read
   `/setup-api/status` and use the returned `interruptedAdopt.contactUrl` to find the row in the
   main box’s authenticated `/management-api/servers` response. Assert the exact `nodeId` of the
   spare and a nonempty address. Reuse `managementHeaders` from `testing/spare-join-scenario.ts` and
   keep the original reset and startup checks. In `apps/setup/src/setup-app.test.ts`, extend the
   reset-link case to check that the reset page shows that address after a refused Finish joining
   and again after remounting Setup with the interrupted status and the same tab storage. Keep
   checking the existing main Servers link. Run both files with `pnpm --filter @waitron/server exec
   vitest run src/box-join.reset-spare.e2e.test.ts` and `pnpm --filter @waitron/setup exec vitest
   run src/setup-app.test.ts`. Expect each new assertion to fail because its address is missing or
   reload cannot yet reopen the reset flow.
2. In `apps/server/src/box-join-attempt.ts`, add `contactUrl: string` to `JoinedBox` from the exact
   `current.hello.contactUrl` and update its fixtures and the existing hello-to-approval assertion
   in `box-join-attempt.test.ts`. In `setup-operation-routes.ts`, add the value to the same
   `venue_committed` write that already carries `environment` before adoption changes the spare. In
   `setup-api.ts`, project `interruptedAdopt: { contactUrl?: string }` from that record only when
   `isUnfinishedAdopt` holds, setup is idle, and the request meets the existing HTTPS or
   local-loopback rule. Read only the saved string. Check the status response in
   `apps/server/src/setup-api.test.ts` while adoption is still writing and after it refuses, so
   reload offers reset only after work stops. The same setup record is already cleared by reset.
   There is no new file, inter-box field, or change to reset permission, and the projected address
   carries no join proof.
3. In `apps/setup/src/api/client.ts`, type `SetupStatus.interruptedAdopt`. In `setup-app.ts`, use it
   to reopen the existing provisioning message and its **Reset this box** action after reload or the
   connection check, after first-setup ownership is handled. Use the same status on a failed Finish
   joining to pass the saved address to the reset screen. Keep the existing reset offer when the
   server explicitly reports an incomplete adoption even if the detail read fails. Keep the tab’s
   existing main Servers link and the generic instructions when the link or address is absent. In
   `screens/reset-screen.ts`, render the address as wrapping plain text next to the instructions for
   finding the row. Word it in `i18n/strings/finish.ts` in English and Spanish. Do not use the setup
   discovery address, the browser URL, or the successful setup QR label as a substitute.
4. Rerun the red files and the focused join, setup API, reset and reset-screen suites, plus setup
   and server typechecks. Keep the queue’s unchanged fiscal and till menu checks. Capture the reset
   screen in English and Spanish on phone and desktop and send the packet to Lane P. Update the two
   `apps/server/src/guide/{en,es}/servers.md` guides under **Add a spare box** and remove the
   completed line from `docs/backlog/replication-cloud.md`. Run `guide-content.test.ts` and
   `scripts/guide-links.test.ts`, then sign off the product commit and use finish-branch and
   land-branch.

Expected size is about 65 product lines and 85 test and fixture lines, plus the two short guide
edits. Reuse the main box’s existing row and removal actions. The branch does not change peer
approval, copy recovery, membership or fiscal behavior.
