# A1796 — "your backup location" instead of "bucket", and "Point of Sale" where the app is named

Status: plan for the watcher's review (lane B, 2026-12-03).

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

## Words

| Now (EN) | New (EN) | New (ES) | New (CA / Valencian, Setup only) |
| --- | --- | --- | --- |
| your bucket / the bucket (in a sentence) | your backup location | la ubicación de la copia de seguridad (tu …) | la ubicació de la còpia de seguretat |
| the bucket refused / took too long / did not list | your backup location refused / … | la ubicación de la copia de seguridad ha rechazado / … | la ubicació … |
| Bucket copy (status row, pack part, pack title) | Continuous copy | Copia continua | Còpia contínua |
| Continuous copy to your bucket | Continuous copy to your backup location | Copia continua en tu ubicación de copia de seguridad | — |
| Changes not yet in the bucket | Changes not yet in your backup | Cambios que aún no están en tu copia de seguridad | — |
| Bucket check | Backup location check | Comprobación de la ubicación | — |
| Change bucket | Change backup location | Cambiar de ubicación | — |
| No bucket | No backup location | Sin ubicación de copia de seguridad | — |
| An S3-compatible bucket (destination choice) | S3-compatible storage | Almacenamiento compatible con S3 | — |
| Restore from my bucket (Setup button; pack step; guide) | Restore from my backup location | Restaurar desde mi ubicación de copia de seguridad | Restaurar des de la meva ubicació de còpia de seguretat |
| Waiting for the backup bucket (waiting page) | Waiting for your backup | Esperando a tu copia de seguridad | — |
| Bucket name (the field) | **unchanged** | Nombre del bucket (unchanged) | unchanged |
| Folder inside the bucket (optional) | Folder (optional) | Carpeta (opcional) | — |
| Enter the bucket's name (that field's refusal) | **unchanged** | unchanged | — |
| Waitron Till (page title, home-screen name) | Waitron Point of Sale | — (one name, `index.html` and `manifest.ts`) | — |
| Till notices (guide title) | Point of Sale notices | Avisos del punto de venta (was "Avisos de la caja") | — |
| Open the till / Go back to the till / Reload to open the till (Setup buttons) | Open Point of Sale / Go back to Point of Sale / Reload to open Point of Sale | Abrir el punto de venta / Volver al punto de venta / Recargar para abrir el punto de venta | Obrir el punt de venda / Tornar al punt de venda / Recarregar per obrir el punt de venda |

Two places need care, decided here so implementers do not guess:

- **"Restore from my backup location" sits beside "Restore from backup"** (ES "Restaurar desde una
  copia de seguridad") on Setup's first page. Their descriptions keep them apart: one says "an
  encrypted Waitron backup", the other "the continuous copy in your own storage" (today "…storage
  bucket"; "You need the bucket details" becomes "You need its details"). No other change.
- **Guide section headings that use "the till" as a sentence** ("Request cooking from the till",
  "Read a dish's nutrition at the till") are sentences, not the app's name, and stay. Only the
  guide's page title "Till notices" (and its index entry in
  `apps/server/src/i18n/till-notices-guide.ts`) is the app's name.

## Where the words are (counted 2026-12-03 on 1872294c9d)

Strings mentioning "bucket" in prose, all locales of each file together:

- Dashboard: `apps/dashboard/src/i18n/strings.ts` (74), `alert-messages.ts` (30), `codes.ts` (24).
- Setup: `apps/setup/src/i18n/strings/shell.ts` (22), `start.ts` (12), `restore.ts` (12) — EN, ES,
  CA and Valencian.
- Box pages and emails: `apps/server/src/i18n/waiting-page.ts` (1 table), `box-emails.ts` (1).
- Recovery pack PDF: `packages/recovery-pack/src/i18n/pack-words.ts` (10).
- Guide: about 120 lines across `backups.md`, `backup-recovery.md`, `box-status.md`,
  `data-protection.md` and `servers.md`, EN and ES.
- The till: none in prose (its `server.cover.bucket.*` keys already say "starting up").

About 90 test files mention these phrases; those that pin a changed sentence change with it, each
listed in the PR's "Changed test checks" (the owner's answer is the spec line). Tests that read the
expected words from the string tables need nothing.

## The guard: yes, inside the existing box-word guards

Each surface already has a box-word guard that walks every string table on that surface. Adding a
"bucket" check to them costs about ten lines each, in five files: `apps/dashboard/src/i18n/box-word.test.ts`,
`apps/setup/src/i18n/box-word.test.ts`, `apps/server/src/i18n/box-word.test.ts` (plus the waiting
page and box email tables, which it does not read today), `packages/recovery-pack/src/i18n/box-word.test.ts`
and `apps/server/src/guide-box-word.test.ts`. Each allows "bucket" only in the field label and its
own refusal, by key, one occurrence each (the same shape as `OTHER_EQUIPOS`). Weaker than its name in
the same ways those guards already are (it reads the tables they read). Proved by putting one
"bucket" back and watching it fail; no permanent self-mutation test. A CLAUDE.md line is not added:
the rule is the owner's wording decision, and the guard names it.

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
