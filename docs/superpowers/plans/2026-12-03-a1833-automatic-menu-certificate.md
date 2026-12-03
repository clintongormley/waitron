# A1833 automatic production menu certificate

A paired production pilot box with **Remote access** on picks up its assigned menu certificate,
opens its guest listener when the first certificate arrives, and reloads a renewal while serving.
Staff remote access stays closed. This is the box half of [customer menu §6–§7][menu] and
[Cloud D112-S][cloud]. Lane I's 3 December 20:45 assignment and Lane G's 20:55 issuer decision
keep the existing signed exchange. Cloud admits the one pilot and chooses the upstream name.

1. **Request and renew.** In `cloud-tunnel.ts`, extract `remoteCertificateHostnameFrom` from
   `staffHostnameFrom`. The new reader uses `remoteAccessListed` and the existing hostname
   validation on the assigned `remote_access.configuration.staffHostname`. Keep the test-only
   check in `staffHostnameFrom`. In `cloud-client-services.ts`, use the new reader for
   `staffCertificate` before lease preparation and for the registration and name recheck.
   In `cloud-staff-certificate.ts`, use it for the exchange and drop the duplicate test-only
   restriction. Reuse the saved key, signed discovery, submit and polling, chain validation and
   renewal window. Read the upstream name from Cloud's saved remote access assignment.
2. **Serve the new chain.** In `boot.ts`, give a production primary with the guest listener
   configured the existing certificate callback. Keep staff startup guarded by the same
   non-production staff configuration at boot and in the callback. Reuse the guest callback's
   start and `checkNow` paths and the worker's active-installation, abort and primary checks.
   Keep the existing guest request admission and read-only route list.
3. **Prove it.** In `cloud-staff-certificate.test.ts`, run the existing issuance and renewal
   case with an enabled production binding as well as a test binding. Verify the signed request
   names the upstream, a pending renewal retains the chain, and the next TLS handshake serves the
   new chain with the same key. Cover a production binding with Remote access off sending no
   certificate requests. In `boot.staff-name-switch.test.ts`, start the production guest case
   without the chain, install it, invoke the certificate callback and verify the existing trusted
   menu fetch and absent staff socket. Show the production expectations fail before the fix.
   Run both files and the existing `cloud-tunnel.test.ts` and `cloud-client.test.ts` suites.

Paths above are under `apps/server/src/`. One PR, about 25–45 added product lines and 30–55
added test lines. Use two Claude run-it reads for the production listener boundary. Update
`docs/developers/cloud-connection.md` and the customer menu entry in `docs/backlog.md`. Keep the
manual certificate commands as a fallback. No new exchange, local record, issuer or rollout in
this PR. After landing, Lane G reruns its `scripts/staff-certificate-receipt.mjs` with the box
worker through first issue and renewal. The public pilot still needs gateway and DNS rollout.

[menu]: ../specs/2026-11-24-customer-menu-design.md#6-serving-it-and-protecting-the-till
[cloud]: https://github.com/waitron-io/waitron-cloud/pull/1581
