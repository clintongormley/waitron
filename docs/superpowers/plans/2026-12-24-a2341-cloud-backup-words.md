# A2341 · Recognise your Cloud backups

## Reuse search

Searching for retainedSnapshots in D769's portal locale.ts found “Daily backups” and
“Copias diarias”. Use those beside continuous backups. Searching for snapshot and
instantán/instantàn in Dashboard and setup translations found the service label and
restore failures. Use “backup” there, as in shell.cloud.environment_mismatch.
The guides already say backup. In each backups.md link the Every day choice to the
Daily backups label in Cloud services so you know which service to check.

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
  Check all five languages including Valencian inheritance. Update the five guides.
- [ ] Repeat the wording search. Run Dashboard cloud-services-screen.test.ts for
  service states, setup-app.test.ts for refusal selection and server guide-content.test.ts
  for guide structure. Inspect the label and refusal on phone and desktop in light
  and dark in English, Spanish and Galician. Send the pictures to lane P.

Land-check:
product: 20-30
tests: 0-0
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/cloud-and-email.ts
- apps/dashboard/src/i18n/strings/cloud-services-gl.ts
- apps/dashboard/src/i18n/codes.ts
- apps/setup/src/i18n/strings/restore*.ts
- apps/setup/src/i18n/strings/shell*.ts
- apps/server/src/guide/*/backups.md
- docs/superpowers/plans/2026-12-24-a2341-cloud-backup-words.md
