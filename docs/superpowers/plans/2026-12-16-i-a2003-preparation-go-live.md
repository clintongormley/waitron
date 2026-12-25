# A2003 · Take a preparation venue live once (D716 PR 7)

## Reuse search

- `rg -n 'importConfigurationTables|mountConfigurationExportApi' apps/server/src/boot.ts` — extend encrypted export and Live import (3274, 1639). Keep fresh production setup, clock and fiscal checks. Never promote the preparation database.
- `rg -n 'online_address|liveVersions' packages/{db/src/configuration-transfer,menu/src/customer-menu-online-settings}.ts` — exports omit menu paths (229). Going online requires publication (45). Preserve each printed path alongside Cloud’s hostname.
- `rg -n 'exchange\(|readVenueId|freshHandoverTunnelKey|remoteAccessEnabledFor' apps/server/src/{cloud-client,cloud-tunnel}.ts` — extend code pairing. Read the local venue in `boot.ts:1025`. Setup sign-in is off in production (`boot.ts:994`).
- `rg -n 'environment|sourceOf' apps/server/src/cloud-handover-{box,connection}.ts` — those paths serve test handover. Keep their restrictions. Use `cloud-tunnel.ts:64` directly for a new production attempt.
- `rg -n 'cloudArchiveAvailable|cloud_needs_daily' apps/server/src/backup-api.ts` — reuse #5832 (`ee130cf47d`) after registration. No backup candidate or point in the switch (watcher, 12 Dec 02:59).

- **Current design** stays unchanged (`DESIGN.md`, “Screens with no approved drawing”).
- **Pieces used** are `apps/dashboard/src/screens/{backup,cloud-services}-screen.ts`, `apps/setup/src/screens/{live-source,configuration-preview}-screen.ts` and `apps/dashboard/src/widgets/menu-customer-online-editor.ts`.

“QR codes printed during preparation must keep working” (owner, 11 Dec, `desk/answered/20261211-1125-g-cloud-preproduction-venues.md`, Part 1, items 2 and 4). **Connect** switches only the imported preparation venue. Cloud names it on the approval page. No new screen choice.

Claude reviewed the plan. On 16 Dec at 15:19 the watcher cleared it with single-venue approval and automatic service restoration.

**Left out.** Copying one venue’s setup to open a second venue stays in the backlog, alongside the Demo pilot. Pairing carries no backup selection.

## PR A · Transfer setup · Estimate 120–160 code lines, 100–130 test lines

- [ ] Only for active Prepare registrations, extend the encrypted export in `configuration-export-api.ts` with Cloud origin, venue and installation IDs, publication status and online paths by menu ID, and enabled services. Exclude credentials. Validate optional top-level fields in `packages/provisioning/src/configuration-transfer.ts`.
- [ ] Use fresh production setup with clock and fiscal checks. Never promote the preparation database. For the same taxpayer only, remap paths to new menu IDs offline. From the existing `beforeCommit` call to `importConfigurationTables` (`boot.ts:1638`), use a separate helper file to save source and new node ID together via `packages/db/src/venue-settings.ts` in the import transaction. Replace the existing calls to pass the setup and Cloud details. Keep all new logic outside `boot.ts` and add no lines there.
- [ ] Test Prepare-only export in `configuration-export-api.test.ts`. In `first-fiscal-hour-import.e2e.test.ts` verify offline paths, source and fresh counters survive restart and **New tax ID** drops paths and source.

## PR B · Go live · Estimate 280–360 code lines, 200–260 test lines plus 15 fixture lines

- [ ] Extract `cloud-pairing.ts` from `cloud-client.ts`. Extend `cloud-boot-connection.ts` and `cloud-client-types.ts`. Preserve test handover restrictions. Before signing, check origin and node, require a changed 32-byte key from `freshHandoverTunnelKey` and save request ID, source, node, fresh Ed25519 pair and rotated WireGuard public key in `cloud/connection.json`. Resume with a null database venue ID.
- [ ] Encode three actions in `packages/contract/src/signing/pairing-proof.ts` per Cloud’s `docs/waitron-integration-contract.md:233–271` (`waitron-cloud-pair-go-live-v1`). Sign with fresh timestamps. Pin exact bytes, both keys and IDs in `pairing-proof.test.ts`. Keep Cloud’s owner and source checks and `cloud-api.ts` confirmation. On matching registration save venue ID and clear pending details together.
- [ ] **Automatically restore only services enabled in Prepare.** Republish imported menus, reopen each saved address, turn on Remote access (off by default in production, `cloud-tunnel.ts:94–96`) and start daily Cloud backups via #5832. Test both enabled and disabled settings.

  **2026-12-23 (A2271):** a menu already published on the Live box keeps that version. Waitron
  publishes only a menu unchanged since import with nothing scheduled. A menu that was online and was
  deleted, or whose address was changed, on the Live box is named after the switch, not reopened.

  **2026-12-25 (A2370):** a menu published in Prepare normally arrives published, so connecting no
  longer publishes it. If it was online, connecting reopens its address.
- [ ] In `cloud-client.test.ts` with `apps/server/test/cloud-fixture.ts`, check missing keys or mismatched origin/node send nothing. Preserve attempts without fallback on placement or binding 409 (`cloud.binding_conflict`) and 503 (`cloud.unavailable`). Recover lost completion through status after restart. Retry completion only while awaiting local confirmation. Only **Start again** after checking status rotates keys for fresh approval.

## Paired local check after both PRs · Estimate 100–150 rehearsal lines

- [ ] Coordinate with Lane G. Combine `receipts/a2003/production-backups/rehearsal-final.mjs`, Cloud’s `scripts/test-local-remote.mjs --go-live` and local `preparationGoLive`. On release-stamped boxes, import v5 Prepare with a sale and published menu. Connect and approve the named venue. Verify zero imported sales, retained product, unchanged venue ID, one successor and revoked source.
- [ ] Without manual activation, verify a successor-only edit at the exact printed HTTPS URL with certificate checks. Verify the first scheduled upload uses the reclaimed location and rotated key. Restore via Setup with owner approval and reconnect. Record both revisions and results. Update `docs/developers/cloud-connection.md`. Keep deployment closed.

Bare filenames start at `apps/server/src/`. Run server cases failing then passing with `pnpm --filter @waitron/server exec vitest run src/<file>`.
