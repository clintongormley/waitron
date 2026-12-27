## Reuse search

**A2550 · “A replaced box stays stopped”** ([owner, 7 November 2026, A1418 §3](../specs/2026-11-07-a1418-box-stop-intent-design.md)). Lane J’s D798 walk, “Old box sold again”, records a 403 and saved `revoked` before the paired till took €3.50. It omits the reply body.

- Searched Cloud `f3a4f6275` for `superseded_by`, `insertVenueInstallation` and `revoked_at`. Under `packages/`, R = `registration/src`, H = `account-http/src`. Waitron’s `apps/server/src/cloud-installation.ts:311–335` signs the **request**. R/`installations.ts:125–133,166–171,190` verifies it and signs successful leases. For a revoked installation with a successor at a now Live venue, H/`installations.ts:50–54` sends unsigned `403 {"error":"revoked","wentLive":true}` over HTTPS (accepted by watcher, Lane I `questions.md`, 27 December 22:14).
- Searched Waitron for `wentLive`, `readStartupBucket` and `stepDownForReplacement`. Extend the reply handler and reuse the bucket stop. **Current design** — no replacement frame found in DESIGN.md. **Pieces used** — retain `waiting-page.ts:154–171` with its logo, `REPLACED_PAGE_WORDS` and guide link.

## What Cloud knows

| Cause and Cloud source | Old box |
| --- | --- |
| Owner confirms replacement after restore, `backups/src/replacement.ts:125–134,149–152` | Stop sales and filing. Restore alone lacks confirmation. |
| Owner pairs another key over an active or revoked registration, R/`pairing.ts:253–260,335`, R/`index.ts:122–126,251–264` | Same flag. Keep selling. Even Connect again creates a fresh key (`cloud-pairing.ts:53–65,88`). |
| Preparation goes live, R/`pairing.ts:163–179`, or test handover, H/`planned-handover.ts:25,49`, H/`emergency-handover.ts:46–50` | Keep practice notice or signed chart handling (R/`installations.ts:138,169`). |
| Box or owner revokes, including portal removal, R/`installations.ts:167,206,266–288` | Plain `revoked` without a successor, or saved revoke result. Keep selling. |
| Close/delete, R/`data-lifecycle.ts:160–174`. Revoke support, R/`support-grants.ts:125`. Disable account or refuse plan, H/`worldwide/auth.ts:50–53`, R/`installations.ts:92–104,130` | None alone sets a successor. Keep selling. No separate staff installation revocation found. |

**Cloud first, separate assignment.** Pairing and recovery give the same answer. Only a confirmed Live backup replacement should add `reason:"backup_restored"` to that refusal. Store that fact on the predecessor in the same transaction (registration migration, backups/src/replacement.ts, R and H installations.ts). R/history-cleanup.ts:307 deletes completed recoveries. Estimate 25–50 product and 60–100 test lines including pairing, successive restores and cleanup in account-http/test/installations.test.ts. Lane L checks the table.

**Limits.** Until confirmation reaches the old box, both boxes could sell. Pairing by code, a missing or unknown reason, a previously disconnected box and an older Cloud leave that risk open. Never infer recovery from a saved revocation.

## Waitron after Cloud · owner lands

1. **Start.** Keep the offline mark first. For A1418 §3’s solo unexpected start, even without a bucket, use the saved connection reader and signed renewal in cloud-startup.ts before normal client creation. Ask only an active Live registration. Ask alongside the bucket. Either replacement wins immediately, a definite refusal counts as an answer, and any configured source still silent gets the balance of the same minute. Then sell, email once and keep checking through existing jobs. Preserve peer and restore checks. A planned restart asks in the background.
2. **Running.** In exchange, pass the exact Live recovery refusal for the current registration to one stop shared with the bucket before saving anything. In replacement-hold.ts latch the first answer, call stepDownForReplacement immediately and retry its write outside the request and stopped jobs until one restart. Use only replaced.json for the stop, never save a second reason in connection.json. Boot uses the same mark and page.
3. **Moving back (decision needed).** On every successful full restore, before clearing the mark, retire the previous connection and completed replacement via cloud-replacement.ts:395, even without a mark or after a bucket stop. Keep pending recovery. Otherwise resume can import the old identity and stop service again. This requires reconnecting to Cloud.
4. **Words.** Keep existing layouts. In all languages say the box checks whether it is still main in the waiting page, till notice, Dashboard alert and email. Update recovery and till guides, A1418 and the data guide. Watcher to arrange CLAUDE.md §5. Send pictures to P.
5. **Red then green.** Run `pnpm --filter @waitron/server exec vitest run cloud-installation.replaced cloud-went-live boot.stop-mark restore-command.file --maxWorkers=2`. Fixture covers renew, configuration, report, revoke and controls above. Boot must refuse J’s paired €3.50 without a bucket, leave counts unchanged and file nothing. Check silence then late stop, both answers, stalled or failed writes, offline restart, one alert and the existing page. Restore tests cover all three prior states and preserve access on failed restore. Check guide-content and box-emails.

Land-check:
product: 160-250
tests: 220-350
files:
- apps/server/src/boot.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/cloud-boot-connection.ts
- apps/server/src/cloud-client.ts
- apps/server/src/cloud-client-types.ts
- apps/server/src/cloud-installation.ts
- apps/server/src/cloud-installation.replaced.test.ts
- apps/server/src/cloud-startup.ts
- apps/server/src/cloud-replacement.ts
- apps/server/src/replacement-hold.ts
- apps/server/src/restore.ts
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
- docs/superpowers/plans/2026-12-27-i-a2550-cloud-replacement.md
