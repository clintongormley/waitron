# A2785 · Backups messages and buttons

## Reuse search

- Searched `apps/dashboard/src` for `backupFaults`, `bucket_copy_stop`, `change_location` and `getBackupStatus`. Extend `screens/backup-faults.ts` and `i18n/alert-messages.ts`. Keep `stream-status-guidance.ts` retry rules. Server `backup-status.ts:38–41`, `backup-sweep.ts:492–497` and `alert-sources.ts:121–145,374–403` already distinguish the faults.

## Current design

- Owner approvals in `docs/design/box.md:12–39,53–122`, December 2026. A2450 layout 25th, drawings 26th (round 2 dash names). A2372 round 3 Scheduled, Live, Pack and Keys and A2323 Download 25th. A2330 Cloud 1–14 replaces A2450 Cloud 27th, weekly 29th. Box status `box-status-2` 28th. Keep Alerts rows (`dashboard-devices.md:113`) and export as built.

## Pieces used

- Keep `backup-front.ts` cards, `backup-copy-rows.ts` rows, badges, times and `faultLine`, `backup-turn-off.ts` confirmation, `widgets/{status-dot,alert-row,dashboard-read-notice,recovery-pack-words}.ts`, `ui-core/src/components/wt-{button,form-actions}.ts` including `formMessage`, shared `{bytes,money}-format.ts`.

## PR 1 · Explain each problem

- [ ] Follow Lane D A2785 and 1 January’s `~/waitron-campaign-shared/openai-read/wording/{owner-answer,backups-fourth}.md`. Parts 1–2 verbatim in English and Spanish, translated into Catalan, Valencian, Galician and Basque. “Scheduled backups will be stopped. Existing backups won't be deleted.” Keep Cloud’s separate version. Update quotations in all five guides.
- [ ] With `testing/backup-answers-fixture.ts`, fail then pass `backup-faults.test.ts` and `alerts.test.ts` on six-language page and bell wording. Split own, spare and Cloud by reason, including disconnected versus live elsewhere. Keep one heading. Use existing faultLine rows for reasons, joining text in the same message where no row exists. Keep the cause with the remedy on Live backup (stream-settings-panel.test.ts). Match full bell sentences to the page where the facts match, keeping backup-faults.test.ts:889–922. In `backup-screen.archive-destination.test.ts` distinguish listing, upload (folder or off-box), deletion after save and Save’s storage test. Check menu prices and retry labels in `backup-configuration-export.test.ts` and `backup-download.test.ts`. Keep shared download failures and backup.download.leave unchanged. Give Dashboard its own backup.download.page.* catalogue keys (`tax-office-screen.ts:549`, `recovery-backup-page.ts:113–114`).
- [ ] Update `CLAUDE.md:204–209` and `conventions-ui.md:10–72`, plus `PRODUCT.md:54` subject to watcher clearance. Say what happened, why and what to do. Prefer “this backup” and precise verbs. Name only available buttons, never guess or send someone elsewhere. Keep remaining rules. Settle §§5, 11, 13, 16, 19 and 31 with the watcher before translation. Flag DESIGN.md:1502 and docs/design/{cloud,box}.md for Lane P in the PR’s Design rule change line.

```
Land-check:
product: 900-1500
tests: 140-280
files:
- docs/superpowers/plans/2027-01-01-a2785-backup-messages.md
- CLAUDE.md
- PRODUCT.md
- docs/developers/conventions-ui.md
- apps/server/src/guide/*/backups.md
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/backups*.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/dashboard/src/i18n/configuration-export-wording.test.ts
- apps/dashboard/src/screens/backup-*.ts
- apps/dashboard/src/screens/stream-settings-panel*.ts
- apps/dashboard/src/screens/box-status-*.test.ts
- apps/dashboard/src/screens/recovery-pack-card.test.ts
- apps/dashboard/src/widgets/backup-download*.ts
- apps/dashboard/src/dashboard-app.backup-download.test.ts
```

## PR 2 · Offer the existing repair

- [ ] Fail then pass `backup-faults.test.ts` for selection and at most one filled button, `backup-front.test.ts` for clicks and destinations.
- [ ] **2** Both own-location refusals open Change location (`continuous`, `ask`). Until then use the existing Live backup page’s Change location. Leave Cloud and spare alone. **10** Check again (`payments.check_again`) refreshes `backup_status` through `backup-front.ts:206–207`. Verify a fresh list and zero backup starts. Keep ordinary Back up now separate.
- [ ] **11** Replace Go to Alerts with outlined Go to Box status. Use `navigation.ts`’s `boxStatusAddress()` for retention and incomplete restore, leaving restart confirmation in `box-shutdown-actions.ts`. Keep the disk target only for the existing low-space action. Unsaved keys retry automatically without a button. dashboard-app.ts:2451–2472 already offers Disk space when stopped. Give 1, 3–9 and 12–14 one line each in the PR. No other repairs.

```
Land-check:
product: 25-60
tests: 45-100
files:
- apps/dashboard/src/screens/backup-faults*.ts
- apps/dashboard/src/screens/backup-front*.ts
```

Run changed suites singly with `--maxWorkers=2`, including `guide-content.test.ts` for guides. Check English and Spanish on phone and desktop in both themes. Lane P checks both before push, owner pictures only for PR 2. File each landing request with its section and Lane P pass. The watcher lands.
