# A1833 automatic production menu certificate

A paired production pilot box with **Remote access** on picks up its assigned menu certificate,
opens its guest listener when the first certificate arrives, and reloads a renewal while serving.
Staff remote access stays closed. This is the box half of [customer menu §6–§7][menu] and
[Cloud D112-S][cloud]. The owner said “no need to email anybody, just automate renewal” in the
[17 November design][owner]. Lane I's 3 December 20:45 assignment and Lane G's 20:55 issuer
ruling keep the existing signed exchange. Cloud's [production tunnel provisioning][provision]
assigns the name only to the configured pilot. The [certificate exchange][exchange] checks the
pilot, placement and assigned name again.

1. **Request and renew.** In `cloud-tunnel.ts`, extract `remoteCertificateHostnameFrom` from
   `staffHostnameFrom`. The new reader uses `remoteAccessListed` and existing hostname validation
   on `remote_access.configuration.staffHostname`. Keep the test-only check in the staff wrapper.
   Use the same reader in `customerMenuAdmitted` to match the loaded guest certificate.
   In `cloud-client-services.ts`, use the new reader for `staffCertificate` before lease preparation
   and for the registration and name recheck. In `cloud-staff-certificate.ts`, use it for the
   exchange and drop the duplicate test-only restriction. Reuse the saved key, signed discovery,
   submit and polling, chain validation and renewal window.
2. **Serve the new chain.** In `boot.ts`, give a production primary with the guest listener
   configured the existing certificate callback. Keep staff startup guarded by the same
   non-production staff configuration at boot and in the callback. Reuse the guest callback's
   start and `checkNow` paths and the worker's active-installation, abort and primary checks.
   Keep the existing guest request admission and read-only route list.
3. **Prove it.** In `cloud-staff-certificate.test.ts`, run the existing renewal case with an enabled
   production binding as well as a test binding. Verify the signed request names the upstream, a
   pending renewal retains the chain, and the next TLS handshake serves the new chain with the
   same key. Replace the blanket production refusal case with client calls checking that Remote
   access off or an unassigned production upstream sends neither lease nor certificate requests.
   Keep the revoked, no-lease, no-view and no-registration checks. In
   `boot.staff-name-switch.test.ts`, capture the worker options and boot production without the
   chain. Install it, assert the callback exists and run it. Keep the configured staff socket path
   and verify it is absent after the trusted guest HTTPS fetch. Observe the new production
   issuance and boot expectations fail first. Run both files and `cloud-tunnel.test.ts` and
   `cloud-client.test.ts`.

The watcher cleared the plan with the shared reader and this staff check on 4 December at 00:01.
Keep the existing `cloud-client.test.ts:63` assertion that `staffAdmitted()` is false in production
with Remote access on and an assigned name. In a disposable checkout, removing the wrapper's
test-only check must fail that assertion. Moving it to the shared reader must fail the same case
at the public menu readiness assertion.

Paths above are under `apps/server/src/`. One PR, about 25–45 added product lines and 35–65 added
test lines. Use two Claude run-it reads for the production listener boundary. In
`docs/developers/cloud-connection.md` describe automatic production issue and renewal and remove
manual signing and restart from the pilot instructions. Keep the existing CLI and update
`docs/backlog.md`. No new exchange, local record, issuer or rollout in this PR. After landing,
Lane G pairs its D112-S receipt with a production Waitron process. Fetch the published menu through
the Cloud guest gate before and after renewal using the assigned upstream name for TLS and Host.
Public pilot rollout still needs its gateway and DNS check.

[menu]: ../specs/2026-11-24-customer-menu-design.md#6-serving-it-and-protecting-the-till
[cloud]: https://github.com/waitron-io/waitron-cloud/pull/1581
[owner]: https://github.com/waitron-io/waitron-cloud/blob/3e3c70bbf7b86d3681a72bec4ab243995a128313/docs/superpowers/specs/2026-11-17-custom-domain-one-record-design.md#L318-L321
[provision]: https://github.com/waitron-io/waitron-cloud/blob/3e3c70bbf7b86d3681a72bec4ab243995a128313/packages/account-http/src/tunnel-provision.ts#L29-L55
[exchange]: https://github.com/waitron-io/waitron-cloud/blob/3e3c70bbf7b86d3681a72bec4ab243995a128313/packages/remote-access/src/staff-exchange.ts#L35-L51
