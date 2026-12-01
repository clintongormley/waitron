# A1734. Settle the three certificate limits

Give the next maintainer an accurate account of when a box refreshes its HTTPS certificate, what
happens if that write stops, and why resetting a promoted spare asks devices to trust it again.
The three cases are in [the failover backlog](../../backlog/replication-cloud.md#replication-membership--failover--residuals-afterwards).

1. **Waiting and restricted starts.** Keep the refresh at the existing admitted start. A peer can
   report a takeover after the waiting listener opens. Refreshing `tls/server.pem` early would
   change the files of a box whose start later refuses or becomes restricted, contrary to the rule
   recorded in `docs/developers/conventions-data.md` after #2761. Explain the cost in the entry. A
   certificate served by a peer, bucket or shutdown wait can lack a new LAN address, and a
   restricted box keeps its old certificate for as long as it stays restricted. The documented
   venue access uses `waitron.local`. The separate IP fallback in the till guide is for the HTTP
   trust download. The waiting and restriction tests supply receipts for the current behavior.
   Keep direct HTTPS at a changed IP visible as a limitation, since this review found no receipt
   for an operator needing that route on a waiting or restricted box.
2. **Interrupted reissue.** Remove the old claim about rolling back separately written certificate
   and key files. A1308 fl6 (#2822) writes both in one `server.pem`. In `box-secrets.test.ts`, check
   the failures before and at rename, the folder sync failure and the snapshot of the next start.
   The tests verify a matching pair that a TLS listener accepts.
3. **Reset after promotion.** Record the reset as deliberate. `joinedAnotherBox` reads the marker
   for the staged reset and self-reset admission. The plain reset and the upgrade script read it
   directly. Promotion changes the box's role. Reset still discards the previous venue's trust
   material so that a later setup starts with its own authority. Use the existing joined and
   never-joined cases in `scripts/waitron-sh.test.mjs` and the staged reset cases in `reset-request.test.ts`.

Update `docs/backlog/replication-cloud.md` and the leaf-check paragraph in
`docs/developers/conventions-data.md`. Keep the remaining certificate limit in the entry. Run
`boot.reconcile.test.ts`, the peer-wait and full-start leaf cases, and the suites above. Expect about
20 lines of documentation outside the plan. Use the repository's docs-only route if the watcher
clears this recommendation. Listener, reset and promotion behavior are outside that revision.
