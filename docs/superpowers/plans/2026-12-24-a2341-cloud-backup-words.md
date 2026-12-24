# A2341 · Recognise your Cloud backups

## Reuse search

Searching for retainedSnapshots in D769's portal locale.ts found “Daily backups” and
“Copias diarias”. Use those beside continuous backups. Searching for snapshot and
instantán/instantàn in Dashboard and setup translations found the service label and
restore failures. Use “backup” there, as in shell.cloud.environment_mismatch.
The same search found no old wording in the five guide languages. Keep them unchanged.

## Current design

DESIGN.md lines 631–636 and Join or recover (23 December 2026) cover setup.
No separate drawing found for these words. Keep main's layout and refusal pattern.

## Pieces used

Keep cloud-services-screen.ts's service list and cloud-restore-screen.ts's refusal
display, with setup-app.ts selecting messages. Keep the existing guide pages.
No changes to keys, service names on the wire, restore decisions or storage.

## Change and check

- [ ] Replace the label and cloud.replacement_not_restored in Dashboard, and
  cloud_restore.check.point and shell.cloud.other_version/unopenable in setup.
  D769 gives English and Spanish above. Match continuous labels in Catalan and
  Valencian (“Còpies de seguretat diàries”) and Galician (“Copias de seguridade diarias”).
  Keep each refusal sentence with just snapshot → backup, instantánea → copia
  (Spanish and Galician), instantània → còpia (Catalan and Valencian). Keep the
  Galician Dashboard refusal and existing Valencian distinctions.
- [ ] First change the quoted expectations in setup-app.test.ts and recovery-copy.test.ts
  and see them fail on the old words. Align cloud-restore-screen.test.ts inputs and
  expectations. After translation run all three, Dashboard cloud-services-screen.test.ts
  for service states and repeat the guide and translation search. Inspect the label and
  refusal on phone and desktop in light and dark in all five languages. Send to lane P.

Land-check:
product: 20-30
tests: 7-10
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/cloud-and-email.ts
- apps/dashboard/src/i18n/strings/cloud-services-gl.ts
- apps/dashboard/src/i18n/codes.ts
- apps/setup/src/i18n/strings/restore*.ts
- apps/setup/src/i18n/strings/shell*.ts
- apps/setup/src/setup-app.test.ts
- apps/setup/src/screens/recovery-copy.test.ts
- apps/setup/src/screens/cloud-restore-screen.test.ts
- docs/superpowers/plans/2026-12-24-a2341-cloud-backup-words.md
