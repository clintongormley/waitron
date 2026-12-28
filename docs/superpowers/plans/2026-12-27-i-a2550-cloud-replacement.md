## Reuse search

**A2550 · “A replaced box stays stopped”** ([owner, 7 November, A1418 §3](../specs/2026-11-07-a1418-box-stop-intent-design.md)). Lane J, D798 “Old box sold again” saw 403, saved `revoked`, then €3.50 paid, invoices 6 → 7. Body unknown.

- Searched Cloud `9e5b1360c` for `superseded_by`, `insertVenueInstallation`, `revoked_at`. R = `packages/registration/src`, H = `packages/account-http/src`. Waitron signs requests (`apps/server/src/cloud-installation.ts:296–335`). R/`installations.ts:125–133,166–171,190` verifies them and signs leases. H/`installations.ts:50–54` returns **unsigned** `403 {"error":"revoked","wentLive":true}` over HTTPS for a Live successor.
- Extend `exchange` (`cloud-installation.ts:477–496,601–607`). Keep `wentLive` and Live `replaced` notices (`customer-menu-alert.ts:48–50`). Neither proves recovery. Reuse the bucket stop.
- **Current design** · No replacement frame found in DESIGN.md. Keep the [26 November restore route](2026-11-26-h-a1418-replacement-stop.md).
- **Pieces used** · Keep `waiting-page.ts:154–171`’s logo, `REPLACED_PAGE_WORDS`, guide link, till notice, Dashboard alert and email layouts.

| Cloud cause | Old box |
| --- | --- |
| Confirmed Live restore, `backups/src/replacement.ts:125–134,149–152` | Check proof. Restore alone leaves sales open. |
| Pairing, R/`pairing.ts:253–260,335`, R/`index.ts:122–126,251–264` | Same flag. Keep selling. Connect again changes keys too (`cloud-pairing.ts:88`). |
| Go live, R/`pairing.ts:163–179`, test handover, H/`planned-handover.ts:25,49`, H/`emergency-handover.ts:46–50` | Keep practice notice or signed handover. |
| Box or owner revokes, including portal removal, R/`installations.ts:167,206,266–288` | Plain `revoked` or saved result. Keep selling. |
| Closure/deletion, R/`data-lifecycle.ts:160–174`. Support revoked, R/`support-grants.ts:125`. Account disabled or plan refused, H/`worldwide/auth.ts:50–53`, R/`installations.ts:92–104,130` | No successor from these alone. Keep selling. No separate staff installation revocation found. |

## D804 · Lane I questions.md, 27 December

**22:38 decision** (1440–1445). An unsigned mistake could stop unrelated restaurants. The watcher chose L’s signed list and withdrew both reason and saved ID. **No forced reconnection.**

**28 December, 00:46** (owner via the watcher, Lane I questions.md). No Carry on button. Restore the live backup to return service to this box.

## Waitron after F lands D804 on Cloud main · owner lands

1. **Proof.** F agreed (Lane F `questions.md:1015`) to `replacementChart`, base64url signed JSON, ≤32,768 decoded bytes. Append the first-start list (`rebuild-first-start.ts:122–135`) as optional tenth item after the timestamp in signed Live prepare/reissue only (`cloud-replacement.ts:304–327`). F enlarges request limits, keeps proof on the predecessor through cleanup (R/`history-cleanup.ts:307`), returns it as `replacementChart` on the old registration’s 403 revoked reply only after confirmation and warns about stopping and contact within five minutes.
2. **Boot and running.** On that Live 403 recheck registration ID and key, primary role and `hasOnlyPrimary` locally. Discard stale replies before changing access. Share `node-membership-api.ts:97–106`’s decoder. Require this node as signer, `verifyMembershipDocument` with its key alone and a higher list version (term). Never install the list. A spare or equal/older proof after returning prevents this stop.
3. **Boot.** Honour `replaced.json` offline. After unexpected solo stops, renew active Live registrations alongside `readStartupBucket`, even without a live copy (`boot.ts:1753,1942`). Either proof wins immediately. Definite refusals count as answers. Give silent sources one shared minute, then sell, email once and keep checking. Preserve peer checks, restore’s first start and background checks on planned restart.
4. **Running.** Before saving revocation, the first verified source closes sales and new filing through `stepDownForReplacement`. Retry `replaced.json` outside requests and stopped jobs, then restart once into the existing hold. Power loss before persistence can lose evidence. Leave recorded sales and filings untouched.
5. **Red then green.** Run `pnpm --filter @waitron/server exec vitest run cloud-replacement cloud-installation.replaced cloud-went-live boot.stop-mark restore-command.file guide-content --maxWorkers=2`, then ui-core’s `box-emails`. Cover send/resume, renew/configuration/report/revoke, table controls, stale replies and fresh registration. Sales continue with no list, another venue’s list, a tampered or equal version, a spare, or the old connection after service moves back. Valid proof stops sales before the marker write and keeps the box stopped offline. Without a bucket refuse J’s paired €3.50 at boot and mid-service, counts unchanged, no new filing. Check silence then proof, simultaneous sources, blocked/failed saves, offline restart, one alert and page.

**Words and limits.** Say “checking whether this is still the main box” in all languages. Update CLAUDE.md §5 here. Get P’s picture read before requesting landing. Record in A1418 and guides that both boxes may sell until proof arrives, possibly indefinitely offline, disconnected, paired by code or on older versions. Phone payments may charge without a local record, reader payments may finish without printing, and unsent invoices, waiting kitchen tickets and cash since the copy stay behind.

Land-check:
product: 160-250
tests: 220-350
files:
- CLAUDE.md
- apps/server/src/boot.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/cloud-boot-connection.ts
- apps/server/src/cloud-client.ts
- apps/server/src/cloud-client-types.ts
- apps/server/src/cloud-installation.ts
- apps/server/src/cloud-installation.replaced.test.ts
- apps/server/src/cloud-startup.ts
- apps/server/src/cloud-replacement.ts
- apps/server/src/cloud-replacement.test.ts
- apps/server/src/node-membership-api.ts
- apps/server/src/replacement-hold.ts
- apps/server/src/restore-command.file.test.ts
- apps/server/src/startup-wait.ts
- apps/server/src/stop-mark.ts
- apps/server/test/cloud-installation-fixture.ts
- apps/server/src/i18n/waiting-page.ts
- apps/server/src/guide/*/backup-recovery.md
- apps/server/src/guide/*/till-notices.md
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/recovery.ts
- apps/dashboard/src/i18n/alert-messages.ts
- packages/ui-core/src/email/i18n/box-emails*.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/developers/conventions-data.md
- docs/developers/cloud-connection.md
- docs/superpowers/plans/2026-12-27-i-a2550-cloud-replacement.md
