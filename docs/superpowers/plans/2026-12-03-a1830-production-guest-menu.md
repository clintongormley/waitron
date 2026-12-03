# A1830 production guest menu on the box

A paired production box with an assigned tunnel and a trusted certificate serves its published menu
on port 8443. Staff remote access stays disabled, including when Cloud supplies a staff hostname.
This is the box half of [customer menu §6–§7](../specs/2026-11-24-customer-menu-design.md#6-serving-it-and-protecting-the-till).
The owner chose “Switch on now (Recommended)” in the D676 desk answer at 12:58 on 3 December and
chose the one-venue Spain launch at 15:33 in D112-S. The watcher’s 17:44 note in Lane I’s
`questions.md` confirms the unchanged signed `tunnel-provision` request and version-1 response.
Lane G owns pilot permission and public routing. Its cleared plan refuses `/public/availability`
in production, which has no staff listener to answer that check.

1. **Bring up the peer.** In `apps/server/src/{cloud-client,cloud-tunnel}.ts`, allow production to
   submit the persisted public key and use the same placement checks for installation, venue and
   peer key. Keep local off, revoke and invalid-placement cleanup. Reuse the current `peer.json`
   fields and companion. Production boot keeps `staff.sock` absent, so the companion has no
   staff socket to forward. The same companion forwards the separate customer socket on 8443.
2. **Serve only the published menu.** In `apps/server/src/{config,boot,cloud-client,cloud-client-types,cloud-customer-menu,cloud-remote,customer-menu-public}.ts`,
   allow the separate socket and bundle in production. Give the customer listener its own
   admission check. In production, require its certificate name to match the upstream hostname
   from the listed placement. Keep the existing serving, Host, TLS name and read-only route checks.
   Have boot supply the local listener’s running state and loaded certificate name to the Cloud
   client. Report production sharing as ready only when Cloud says ready, the public name is valid
   and that listener answers for the assigned upstream name. Keep test certificate and staff paths.
3. **Prove the production path locally.** Observe new assertions fail on the base before each change.
   Use `cloud-tunnel-provision.test.ts` for signed production provisioning and unpaired refusal,
   `cloud-tunnel.test.ts` for unchanged peer fields and wrong binding removal, and `config.test.ts`
   for distinct sockets. Extend `cloud-client.test.ts` for a ready public origin with a listening
   certificate, a waiting result when it is absent or mismatched, and refusal of staff admission.
   Extend `boot.staff-name-switch.test.ts` using the existing production boot fixtures. With a trusted
   sample chain, boot the customer socket, reach a published menu through HTTPS and verify no staff
   socket is bound. Run those files and the existing customer listener, certificate and worker suites.
   Record changed assertions and check once that a missing production gate makes its assertion fail.

Update `docs/developers/cloud-connection.md` and the existing menu backlog item. The pilot switch-on
owns getting the existing CSR/install commands onto the release box, running them as the app user,
choosing an issuer that its gateway trusts, renewing before expiry, and the paired public HTTPS
check. The current source-checkout command is absent from the box image. With manual installation,
put the chain in place before first start or restart the app outside trading hours. The Remote
access switch still controls the local guest tunnel. Its production wording belongs to switch-on.
No automatic production issuance or live settings changes here. One PR, about 80–120 product lines
and 110–160 test lines. Two Claude run-it reads cover the staff boundary and Cloud contract.
