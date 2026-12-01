# A1734. Settle the three certificate limits

Give the next maintainer an accurate account of when a box refreshes its HTTPS certificate, what
happens if that write stops, and why resetting a promoted spare asks devices to trust it again.
The three cases are in [the failover backlog](../../backlog/replication-cloud.md#replication-membership--failover--residuals-afterwards).

1. **Waiting and restricted starts.** Keep the refresh at the existing admitted start. A peer can
   report a takeover after the waiting listener opens. Refreshing `tls/server.pem` early would
   change the files of a box whose start later refuses or becomes restricted, contrary to the rule
   recorded in `docs/developers/conventions-data.md` after #2761. Explain the cost in the entry. A
   certificate served by a peer, bucket or shutdown wait can lack a new LAN address or a name it
   never carried. A restricted box keeps its certificate while restricted. The Servers guide asks
   people to open an HTTPS address to carry on. A changed IP can therefore matter. Record the
   limitation. `boot.reconcile.test.ts` checks that restriction preserves the PEM. The two selected
   `boot.start-check.test.ts` cases check the wait's sale hold and name advertisements. They do not
   inspect the certificate. Say so in the guard limits beside the corrected leaf-check heading.
2. **Interrupted reissue.** Remove the old claim about rolling back separately written certificate
   and key files. A1308 fl6 (#2822) writes both in one `server.pem`. Cite `box-secrets.test.ts`
   for the failures before and at rename, the folder sync failure and the next-start snapshot.
   They check intact bytes, key matching and TLS context creation at the relevant cut points.
3. **Reset after promotion.** Record the reset as deliberate. `joinedAnotherBox` reads the marker
   for the staged reset and self-reset admission. The plain reset and the upgrade script read it
   directly. The environment-recovery move uses it to decide whether to move `tls/`.
   Promotion changes the box's role. Reset still discards the authority imported
   at join, including the limited signing key. Devices need to trust the box again. Cite the
   joined and never-joined cases in `scripts/waitron-sh.test.mjs` and the staged reset cases in
   `reset-request.test.ts`. Keep the linked-folder repair exception in the conventions.

Update `docs/backlog/replication-cloud.md` and the leaf-check paragraph in
`docs/developers/conventions-data.md`. Keep the remaining certificate limit in the entry. Run
`boot.reconcile.test.ts`, the peer-wait and full-start leaf cases, and the suites above. Expect about
20 lines of documentation outside the plan. Use the repository's docs-only route if the watcher
clears this recommendation. Listener, reset and promotion behavior are outside that revision.
