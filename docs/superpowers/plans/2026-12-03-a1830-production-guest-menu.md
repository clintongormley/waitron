# A1830 production guest menu on the box

A paired production box with an assigned tunnel and a trusted certificate serves its published menu
on port 8443. Staff remote access stays disabled, including when Cloud supplies a staff hostname.
This is the box half of [customer menu §6–§7](../specs/2026-11-24-customer-menu-design.md#6-serving-it-and-protecting-the-till).
The watcher’s 3 December 17:44 note in Lane I’s `questions.md` confirms the unchanged signed
`tunnel-provision` request and version-1 response. Lane G owns pilot permission and public routing.

1. **Bring up the peer.** In `apps/server/src/{cloud-client,cloud-tunnel}.ts`, allow production to
   submit the persisted public key and use the same signed placement checks, including installation,
   venue and peer key. Keep local off, revoke and invalid-placement cleanup. Add `guestOnly: true`
   to production `peer.json` from the saved environment, a local file field only. Keep the existing
   test file shape. `deploy/tunnel/peer.sh` accepts the added shape only with that flag set to `true`
   and omits the port 443 firewall allowance and staff forwarder for it. Existing test peers keep
   both ports. An older companion refuses the added shape until the matching image is installed.
2. **Serve only the published menu.** In `apps/server/src/{config,boot,cloud-client,cloud-customer-menu,customer-menu-public}.ts`,
   allow the separate socket and bundle in production and expose a valid assigned public origin
   when the service is ready. Feed the customer listener its own admission check. In production,
   match the listener's certificate name to the assigned upstream hostname in the listed remote
   service. The existing serving, Host, TLS name and read-only route checks continue to apply.
   Keep the test staff certificate exchange and production staff startup gates. For the one-venue
   pilot, use the existing `scripts/cloud-certificate.ts` CSR and install commands with the
   assigned upstream name (`staffHostname` in the wire response). Install before starting the
   listener, restarting after initial installation if needed. The pilot gateway must trust the
   issuer. No automatic production issuance, new setting or wire change is part of this PR.
3. **Prove the production path locally.** Observe new assertions fail on the base before each
   change. Extend the existing server tests for signed provisioning and unpaired refusal
   (`cloud-tunnel-provision.test.ts`), production peer output and rejection of a wrong binding
   (`cloud-tunnel.test.ts`), separate production socket with staff absent (`config.test.ts`), and
   production menu origin and certificate-name admission while staff stays denied
   (`cloud-client.test.ts`). In `customer-menu-public.test.ts` use the real TLS socket to check
   the production admission path with a trusted sample chain. In `scripts/tunnel-container.test.mjs`
   run the companion with both sockets present and prove it forwards 8443 without opening 443.
   Run these files, the existing certificate and worker suites, and remove one local staff-port
   guard in a disposable copy to verify the refusal test catches it. Record changed assertions.

Update `docs/developers/cloud-connection.md` and the existing menu backlog item with the pilot
certificate and matching companion requirements. One PR, about 80–120 product lines and 100–150
lines of tests. Two Claude run-it reads cover the staff boundary and companion contract. Live
certificate issuance, production deployment and the paired public HTTPS check wait for the pilot
switch-on. No live settings change in this item.
