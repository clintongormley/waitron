# Offer Cloud staff email in setup (A1662, part 1)

In Prepare, an owner signed in to Waitron Cloud can choose its staff email and continue with the mail server blank when Cloud offers it. A failed check shows **Try again**, and the owner can still use a mail server by choice. A definite no leaves manual mail available. Venue-name suggestions are part 2.

## The availability check

- Setup currently reads `address-lookup` with `kind: available`. The server answers from the provisional pairing, while actual address suggestions make a separate Cloud request. Neither answer establishes email eligibility. The existing Cloud `staffEmailApproval` flag is for completed installations. The setup grant route records consent and belongs at Provision, after the owner ticks the choice.
- Through the watcher, ask the Cloud lane for a read-only `setupStaffEmailAvailable` boolean on the existing signed version-2 installation configuration reply for a provisional setup installation. Cloud owns that answer and its eligibility rules. Confirm the agreed reply and rollout before building against it. A signed-in account that has no provisional installation cannot use the existing setup consent path. The local read can return false for that bound session. A refused or expired session is a failed check.
- In `apps/server/src/{setup-cloud-sign-in,cloud-client,cloud-client-sign-in,cloud-email}.ts`, expose `POST /setup-api/cloud/sign-in/staff-email` with `{tab}` and `{available: boolean}`. Reuse setup’s HTTPS origin, owner, cookie and tab checks, its provisional installation credentials and the signed email configuration client. An absent or malformed Cloud answer is a failed check. This read does not grant consent or send email.
- In `apps/setup/src/{api/client,setup-app,screens/email-screen,i18n/strings}.ts`, use that read on entering Email and on **Try again**. Show a checking state, the choice on yes, and a translated failure with retry on error. Keep entered mail settings and the existing mail test while retrying. Ignore replies after leaving the step or starting a newer check. Keep the existing consent submission and Provision behavior. Update `apps/server/src/guide/{en,es}/email.md` and the setup backlog in `docs/backlog.md`.

## Checks and size

Start with a failing browser test in `apps/setup/src/setup-app-cloud-address.test.ts`. Simulate a failed address route and a positive staff-email reply. Expect the checkbox and **Next** after choosing Cloud with blank mail settings. Add a failed staff-email read followed by a successful **Try again**. At the server, extend the provisional-installation fixture in `apps/server/src/cloud-address-lookup.test.ts` to exercise the real signed configuration client, explicit yes/no, a failed response and wrong tab or cookie. Assert no grant request during the read. Adjust typed route fixtures only where required. Run those files plus the existing Setup email and Server setup provisioning tests. Open the email step in both languages and themes at phone width.

Expected change in Waitron is about 100 production lines and 90 test lines, plus the guide and backlog edits. Cloud’s contract work has its own scope and checks.
