# A1796 — "your backup location" instead of "bucket", and "Point of Sale" where the app is named

Status: cleared by the watcher 2026-12-03 07:31 with six changes, folded in below; building (lane B).

**Ask (owner, 2026-12-02, on #4933):** "what do we mean by your "bucket". that's quite a techy term.
could we replace it with "backup location" or "your backup"? Till -> Point of Sale". The watcher's
reading, which the owner answered "yes" to: say "backup location" / "your backup" in sentences
everywhere, keeping "Bucket name" only on the field where the person types the storage provider's own
setting; call the app "Point of Sale" wherever it is named (links, headings, menus, the guide's
titles) and keep "till" as the everyday word in sentences.

**When it lands:** nobody setting up, restoring or watching a box reads the word "bucket" except on
the one field that asks for the provider's bucket name (and the sentences that tell them to fill that
field in). The app's tab title, its home-screen name, the guide's "Till notices" title and Setup's
buttons that open it say "Point of Sale".

**Not changed:** error codes, identifiers, settings keys, file names, routes (`/pos/` stays), the
operator docs under `docs/` and READMEs, and "till" in sentences ("the till asks how much").

## Words (final, after the watcher's review of 2026-12-03 07:31)

The continuous copy keeps its existing name, **Continuous copy** (it is already the feature's title,
"Continuous copy to your bucket"). Its place is **your backup location**. The scheduled backups'
off-box destination is a different thing and gets its own words, **Off-box storage**. Spanish uses
one form everywhere: "la ubicación de la copia de seguridad". Catalan and Valencian (Setup only) say
"contenidor" for bucket today; they follow the same table. The app's name follows the landed done
page: "Point of Sale" / "Punto de venta" / "Punt de venda", with each language's existing verb form.

| Now (EN) | New (EN) | New (ES) | New (CA) | New (VA, where it differs) |
| --- | --- | --- | --- | --- |
| your bucket / the bucket (a sentence about the continuous copy's place) | your backup location / the backup location | tu ubicación de la copia de seguridad / la ubicación de la copia de seguridad | la teva ubicació de la còpia de seguretat / la ubicació de la còpia de seguretat | la teua … |
| the bucket refused / took too long / did not answer (continuous copy, restore) | your backup location refused / … | la ubicación de la copia de seguridad ha rechazado / … | la ubicació de la còpia de seguretat ha rebutjat / … | — |
| the bucket copy (in a sentence) | the continuous copy | la copia continua | la còpia contínua | — |
| Bucket copy (status row, pack part, pack title) | Continuous copy | Copia continua | — | — |
| Continuous copy to your bucket | Continuous copy to your backup location | Copia continua en tu ubicación de la copia de seguridad | — | — |
| Changes not yet in the bucket | Changes not yet in your backup location | Cambios que aún no están en la ubicación de la copia de seguridad | — | — |
| Bucket check | Backup location check | Comprobación de la ubicación de la copia de seguridad | — | — |
| Change bucket (and quoted in alerts) | Change backup location | Cambiar la ubicación de la copia de seguridad | — | — |
| Folder inside the bucket (optional) | Folder (optional) | Carpeta (opcional) | — | — |
| Check the bucket details / You need the bucket details | Check your backup location's details / You need its details | Revisa los datos de la ubicación de la copia de seguridad / Necesitas sus datos | Comprova les dades de la ubicació de la còpia de seguretat / Necessites les seves dades | … les seues dades |
| The old box wrote to its bucket at | The old box wrote to its backup location at | El servidor anterior escribió en su ubicación de la copia de seguridad el | … va escriure dades a la seva ubicació de la còpia de seguretat: | … seua … |
| Restore from my bucket (Setup role, restore page, pack step, guide) | Restore from my backup location | Restaurar desde mi ubicación de la copia de seguridad | Restaura des de la meva ubicació de la còpia de seguretat | Restaura des de la meua ubicació de la còpia de seguretat |
| Waiting for the backup bucket (waiting page) | Waiting for your backup location | Esperando a la ubicación de la copia de seguridad | — | — |
| backup bucket (box email) | your backup location | la ubicación de la copia de seguridad | — | — |
| **Scheduled backups' picker:** Bucket (`backup.destination.bucket`) | Off-box storage | Almacenamiento fuera del servidor | — | — |
| No bucket (`backup.destination.bucket_none`) | None | Ninguno | — | — |
| An S3-compatible bucket (`backup.destination.choice_custom`) | S3-compatible storage | Almacenamiento compatible con S3 | — | — |
| the bucket (a sentence about a scheduled backup's S3 destination: `backup.archive_test.*`, `backup.destination.secret_needed`, `bucket_help`'s "folder inside the bucket") | the storage | el almacenamiento | — | — |
| archive bucket / a folder or bucket (guide) | off-box storage / a folder or off-box storage | almacenamiento fuera del servidor / una carpeta o almacenamiento fuera del servidor | — | — |
| Bucket name (the field: `stream.form.bucket`, `restore_bucket.field.bucket`) | **unchanged** | Nombre del bucket (unchanged) | Nom del contenidor (unchanged) | — |
| Enter the bucket's name (`stream.form.bucket_required`); "Enter the bucket name, …" (`backup.destination.bucket_help`); "Check the bucket name and folder" (`shell.bucket.pointer_missing`) | **unchanged** ("bucket name" tells them which field; `stream.form.bucket_required` becomes "Enter the bucket name.") | unchanged ("nombre del bucket") | unchanged | — |
| Bucket (row showing the provider's bucket name: `backup_evidence.bucket`); `backup_evidence.part.bucket(s)` | Bucket name / bucket name(s) | Nombre del bucket / el nombre del bucket, los nombres de los buckets | — | — |
| Bucket (the recovery pack's row, which shows the storage address and the bucket together: `bucketRow`) | Backup location | Ubicación de la copia de seguridad | — | — |
| Waitron Till (page title `apps/till/index.html`, manifest `name`) | Waitron Point of Sale (manifest `short_name` "Waitron" stays) | — (one name) | — | — |
| Till notices (guide title, `till-notices-guide.ts`) | Point of Sale notices | Avisos del Punto de venta (was "Avisos de la caja") | — | — |
| Reload to open the till (`shell.reload_open_till`) | Reload to open Point of Sale | Recargar para abrir Punto de venta | Recarrega per obrir Punt de venda | Recarrega per a obrir Punt de venda |
| Open the till (`handover.emergency.open_till`) | Open Point of Sale | Abrir Punto de venta | Obre Punt de venda | Obri Punt de venda |
| Go back to the till (`handover.emergency.leave_till`) | Go back to Point of Sale | Volver a Punto de venta | Torna a Punt de venda | — |

Two places need care, decided here so implementers do not guess:

- **"Restore from my backup location" sits beside "Restore from backup"** (ES "Restaurar desde una
  copia de seguridad") on Setup's first page. Their descriptions keep them apart: one says "an
  encrypted Waitron backup", the other "the continuous copy in your own storage" (today "…storage
  bucket"; "You need the bucket details" becomes "You need its details"). No other change.
- **Guide section headings that use "the till" as a sentence** ("Request cooking from the till",
  "Read a dish's nutrition at the till") are sentences, not the app's name, and stay. Only the
  guide's page title "Till notices" (and its index entry in
  `apps/server/src/i18n/till-notices-guide.ts`) is the app's name. "caja" in sentences (box emails'
  "la caja {device}") is the everyday word and stays.

## Where the words are (counted 2026-12-03 on 1872294c9d)

Strings mentioning "bucket" in prose, all locales of each file together:

- Dashboard: `apps/dashboard/src/i18n/strings.ts` (74), `alert-messages.ts` (30), `codes.ts` (24).
- Setup: `apps/setup/src/i18n/strings/shell.ts` (22), `start.ts` (12), `restore.ts` (12) — EN, ES,
  CA and Valencian.
- Box pages and emails: `apps/server/src/i18n/waiting-page.ts` (1 table), `box-emails.ts` (1).
- Recovery pack PDF: `packages/recovery-pack/src/i18n/pack-words.ts` (10).
- Guide: about 120 lines across `backups.md`, `backup-recovery.md`, `box-status.md`,
  `data-protection.md` and `servers.md`, EN and ES.
- The app's name: `apps/setup/src/i18n/strings/handover.ts` (`handover.emergency.open_till` and
  `leave_till`, EN/ES/CA/VA), `shell.ts`'s `shell.reload_open_till`, `apps/till/index.html`'s title,
  `apps/till/src/manifest.ts`'s `name`, `apps/server/src/i18n/till-notices-guide.ts`.
- Rough size (counted 2026-12-03 on 1549e98216, lines matching the words, keys included): about 410
  lines of string tables (code), 120 guide lines, and about 430 lines in about 110 test files, many
  of them server tests whose names say "bucket" and do not change.
- The till: none in prose (its `server.cover.bucket.*` keys already say "starting up").

About 90 test files mention these phrases; those that pin a changed sentence change with it, each
listed in the PR's "Changed test checks" (the owner's answer is the spec line). Tests that read the
expected words from the string tables need nothing.

## The guard: yes, inside the existing box-word guards

Each surface already has a box-word guard that walks every string table on that surface. A "bucket"
check is added to five of them: `apps/dashboard/src/i18n/box-word.test.ts`,
`apps/setup/src/i18n/box-word.test.ts`, `apps/server/src/i18n/box-word.test.ts` (plus the waiting
page and box email tables, which it does not read today), `packages/recovery-pack/src/i18n/box-word.test.ts`
and `apps/server/src/guide-box-word.test.ts`. The rule each checks is a phrase rule rather than a key
list: "bucket" (EN, ES) or "contenidor" (CA, VA) may appear only as part of "bucket name" / "nombre
del bucket" / "nom del contenidor", any case. That allows exactly the keys the table marks
unchanged or "Bucket name" (`stream.form.bucket`, `stream.form.bucket_required`,
`backup.destination.bucket_help`, `backup_evidence.bucket`, `backup_evidence.part.bucket(s)`,
`restore_bucket.field.bucket`, `shell.bucket.pointer_missing`), and a new
string naming the field passes without editing the guard. Weaker than its name in the same ways those
guards already are (it reads the tables they read, not rendered screens). Proved by putting one
"bucket" back and watching it fail; no permanent self-mutation test. A CLAUDE.md line is not added:
the rule is the owner's wording decision, and the guard names it. (2026-12-04: finish-branch's
convention review asked for one beside the "box" rule, its sibling, and it was added, with a section
in `docs/developers/conventions-ui.md`.)

## Tasks (one pull request, wording only, no database change)

1. **Dashboard** — strings, alert wording, code wording; the dashboard box-word guard; the
   dashboard tests that pin changed sentences. Check: `pnpm --filter @waitron/dashboard exec vitest run src/i18n`
   plus each changed test file.
2. **Setup, recovery pack, box pages and emails** — the four Setup string files in every locale
   (with "Restore from my backup location" and the three Point of Sale buttons), `pack-words.ts`,
   `waiting-page.ts`, `box-emails.ts`, `index.html`'s title and `manifest.ts`'s name; their guards and
   pinned tests.
3. **Guide, EN and ES** — every guide sentence above, including the dashboard labels it quotes
   ("Change backup location", "Restore from my backup location"), the "Till notices" page title and
   its index name; `guide-box-word.test.ts`; run `apps/server/src/guide-content.test.ts` and
   `scripts/guide-links.test.ts`.
4. **Look** — open Backup settings, Box status, Setup's first page and the restore page in both
   themes and at phone width, and the recovery pack PDF, to see the longer words fit.

Each task is one implementer, well under 100 tool calls. Light review path (no risk trigger: wording
and guards only); the Codex run-it seat still runs. If the diff passes about 1,500 changed lines
outside tests, split at the task 1 / tasks 2–3 boundary.
