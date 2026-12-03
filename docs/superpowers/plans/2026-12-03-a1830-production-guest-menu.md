# A1830 production guest menu on the box

A paired production box with an assigned tunnel and a trusted certificate serves its published menu
on port 8443. Staff remote access stays disabled, including when Cloud supplies a staff hostname.
This is the box half of [customer menu §6–§7](../specs/2026-11-24-customer-menu-design.md#6-serving-it-and-protecting-the-till).
The owner chose “Switch on now (Recommended)” in the D676 desk answer at 12:58 on 3 December and
chose the one-venue Spain launch at 15:33 in D112-S. The watcher’s 17:44 note in Lane I’s
`questions.md` and the matching Lane G note confirm the unchanged signed `tunnel-provision`
request and version-1 response. Lane G owns pilot permission and public routing and its cleared
D112-S plan excludes the legacy `/public/availability` path.

1. **Bring up the peer.** In `apps/server/src/{cloud-client,cloud-tunnel}.ts`, allow production to
   submit the persisted public key and use the same placement checks for installation, venue and
   peer key. Keep local off, revoke and invalid-placement cleanup. Reuse the current `peer.json`
   fields and companion. Production boot never binds `staff.sock`, so the companion
   has no staff listener to reach. The same companion forwards the separate customer socket on 8443.
2. **Serve only the published menu.** In `apps/server/src/{config,boot,cloud-client,cloud-client-types,cloud-customer-menu,cloud-remote,customer-menu-public,tls}.ts`,
   allow the separate socket and bundle in production. Give the customer listener its own
   admission check built on `remoteAccessListed`, covering off, revoked, pending revoke and a
   withdrawn service. In production match the loaded certificate name to the assigned upstream name.
   Keep the serving, Host, TLS name and read-only route checks. Report production sharing as ready
   when Cloud says ready, the public name is valid and the listening certificate matches and is
   still valid. Reuse the expiry returned by `validateTlsIdentity` for the chain loaded in memory.
   Keep the existing test certificate and staff paths.
3. **Prove the production path locally.** Observe new assertions fail on the base before each change.
   Use `cloud-tunnel-provision.test.ts` for signed production provisioning and unpaired refusal,
   `cloud-tunnel.test.ts` for unchanged peer fields and wrong binding removal, and `config.test.ts`
   for distinct sockets. Extend `cloud-client.test.ts` for a ready public origin with a listening
   certificate, waiting when it is absent, mismatched or expired, and staff and guest refusals.
   Extend `boot.staff-name-switch.test.ts` with the production environment from `boot.test.ts`. Use
   the existing Cloud-origin fixture seam from `boot.box-emails.test.ts` for the fake peer only.
   Boot with a trusted sample chain, read a published menu over the real HTTPS socket and verify
   no staff socket is bound. Run those files and the existing listener, certificate and worker
   suites. Record changed assertions and prove the staff-boundary test by allowing production
   staff startup temporarily in a disposable copy.

Update `docs/developers/cloud-connection.md` and the menu backlog. For D112-S/D676 switch-on,
record how the release box gets the source-only CSR/install commands, who runs them as the app
user, what issuer the gateway trusts, and who renews before expiry. The guest chain and key use
`cloud/staff.crt` and `cloud/staff.key`. Install before first start or restart outside trading hours.
The pilot also owns the paired public HTTPS check and the Remote access switch’s production wording.
No automatic production issuance or live settings changes here. One PR, about 80–120 product lines
and 110–160 test lines. Two Claude run-it reads cover the staff boundary and Cloud contract.
