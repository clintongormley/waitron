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

**Dependency · Cloud first.** The flag conflates recovery and pairing. Add `reason:"backup_restored"` to that refusal only for confirmed recovery. Preserve the reason on the old installation because R/`history-cleanup.ts:307` deletes completed recovery rows. Cover pairing, repeated recovery and cleanup in `account-http/test/installations.test.ts`. Lane L reads before build.

## One Waitron PR after Cloud · 120–200 product lines, 180–300 test lines

1. **Reproduce.** Extend `cloud-installation-fixture.ts` and `cloud-installation.replaced.test.ts` for renew, configuration, report, revoke and the controls above. In `boot.stop-mark.test.ts` watch the old box admit J’s payment without a live copy. Require refusal, no filing and unchanged payments, invoices (six) and fiscal records.
2. **Boot.** Honour `replaced.json` offline first. `cloud-installation.ts:477–496,602` saves Live `replaced`, practice `wentLive` and skips revoked refreshes. Keep these notices. Require the Live refusal plus reason. In `cloud-client.ts` use a fresh signed renewal to check the current registration, even if saved as revoked, without restoring access. In `startup-wait.ts` ask alongside the bucket on unexpected starts, sharing 60 seconds. Either confirmation enters `replacementHold` before sales or filing. Cloud silence, errors or absence never veto trade. Preserve peer, restore and immediate planned restart rules.
3. **Running.** Connect manual and background replies through `cloud-boot-connection.ts`. Retry silence via `cloud-worker.ts`. Share `boot.ts:4583–4589` in `replacement-hold.ts`. Call `stepDownForReplacement` to close admissions and signal filing before disk writes. Retry locally until `stop-mark.ts` writes the installation ID to `replaced.json`, then restart once. After successful restore retire only the matching old connection before clearing the mark (`restore.ts:584`). Keep helpers outside capped files.
4. **Verify before and after** with `pnpm --filter @waitron/server exec vitest run cloud-installation.replaced cloud-went-live boot.stop-mark restore-command.file`. Check offline sale, late stop before a stalled write, offline restart, existing page, one alert and failed versus successful restore. Update A1418 and the data guide. Owner lands.

Land-check:
product: 120-200
tests: 180-300
files:
- apps/server/src/boot.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/cloud-boot-connection.ts
- apps/server/src/cloud-client.ts
- apps/server/src/cloud-client-types.ts
- apps/server/src/cloud-installation.ts
- apps/server/src/cloud-installation.replaced.test.ts
- apps/server/src/cloud-worker.ts
- apps/server/src/replacement-hold.ts
- apps/server/src/restore.ts
- apps/server/src/restore-command.file.test.ts
- apps/server/src/startup-wait.ts
- apps/server/src/stop-mark.ts
- apps/server/test/cloud-installation-fixture.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-27-i-a2550-cloud-replacement.md
