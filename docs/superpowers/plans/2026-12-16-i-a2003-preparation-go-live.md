# A2003 · Take a preparation venue live once (D716 PR 7)

## Reuse search

- `rg -n 'importConfigurationTables|mountConfigurationExportApi' apps/server/src/boot.ts` — extend encrypted export and Live import (3274, 1639). Keep fresh production setup, clock and fiscal checks. Never promote the preparation database.
- `rg -n 'online_address|liveVersions' packages/{db/src/configuration-transfer,menu/src/customer-menu-online-settings}.ts` — exports omit menu paths (229). Going online requires publication (45). Preserve each printed path alongside Cloud’s hostname.
- `rg -n 'exchange\(|readVenueId|freshHandoverTunnelKey|remoteAccessEnabledFor' apps/server/src/{cloud-client,cloud-tunnel}.ts` — extend code pairing and reuse tunnel rotation. Setup sign-in is off in production (`boot.ts:994`).
- `rg -n 'cloudArchiveAvailable|cloud_needs_daily' apps/server/src/backup-api.ts` — reuse #5832 (`ee130cf47d`) after registration. No backup candidate or point in the switch (watcher, 12 Dec 02:59).

- **Current design** stays unchanged (`DESIGN.md`, “Screens with no approved drawing”).
- **Pieces used** are `apps/dashboard/src/screens/{backup,cloud-services}-screen.ts`, `apps/setup/src/screens/{live-source,configuration-preview}-screen.ts` and `apps/dashboard/src/widgets/menu-customer-online-editor.ts`.

## One product cut · A fresh box takes over the printed address

Owner, 11 Dec 12:07, `desk/done/20261211-1125-g-cloud-preproduction-venues.md`, Part 1 item 4. Estimate 300–400 production, 230–310 test and 15 fixture lines. Bare filenames start at `apps/server/src/`. Run failing then passing cases with `pnpm --filter @waitron/server exec vitest run src/<file>`.

- [ ] **Carry setup.** In `configuration-export-api.ts` export the active Prepare registration’s origin, venue and installation IDs plus online paths by menu ID, never credentials. Validate optional top-level fields in `packages/provisioning/src/configuration-transfer.ts`. Only on same-taxpayer production import, remap paths to new menu IDs offline. Save source and new node ID together in `boot.ts`’s import transaction using `packages/db/src/venue-settings.ts`. Test “only Prepare exports the source” in `configuration-export-api.test.ts` and “Live retains offline paths and fresh counters across restart” in `first-fiscal-hour-import.e2e.test.ts`, excluding New tax ID.
- [ ] **Pair once.** Extract pairing from `cloud-client.ts` into `cloud-pairing.ts`. Extend `cloud-boot-connection.ts` and `cloud-client-types.ts`. On Connect, match origin and node. Persist request ID, source, node, fresh Ed25519 pair and rotated WireGuard public key in `cloud/connection.json` before sending. Resume with a null database venue ID. Sign start, status and complete with fresh timestamps per Cloud’s `docs/waitron-integration-contract.md:233–271` (`waitron-cloud-pair-go-live-v1`, Lane G, 12 Dec 04:50). Cloud checks owner and current source. Keep `cloud-api.ts`’s local confirmation. On matching registration, save the venue ID and clear pending details together.
- [ ] In `cloud-client.test.ts` with `apps/server/test/cloud-fixture.ts`, test “all actions bind both keys and IDs”, “503 keeps the attempt”, “status after restart recovers lost completion” and “changed binding refuses without fallback”. Retry complete only when awaiting local confirmation. A 409 may mean missing placement or key reuse. Reuse requires fresh pairing.

## Paired check · 0 production, 100–150 rehearsal lines

- [ ] Combine Lane I’s `receipts/a2003/production-backups/rehearsal-final.mjs` with Cloud’s `scripts/test-local-remote.mjs --go-live` gateways and local `preparationGoLive` option. Use release-stamped Waitron boxes. Start from v5 Prepare with a sale and published menu. Import, publish, enable the saved path and pair. Require zero imported sales, retained product, unchanged venue ID, one successor and revoked source. After Remote access and refresh, fetch the exact printed HTTPS URL with certificate checks and verify a successor-only edit. Run scheduled production upload, verification, owner-approved Setup restore and reconnect. Record both revisions and results. Keep deployment closed. Update `docs/developers/cloud-connection.md` and `docs/backlog.md`, retaining the Demo pilot.

**Open for the watcher.** Two venues can share a tax ID. Can Connect target the named preparation venue for owner approval, or must ordinary pairing remain selectable too? I recommend the former for local checks, with staff publishing before the switch and enabling Remote access and daily Backups afterwards. Confirm those manual steps before rollout.
