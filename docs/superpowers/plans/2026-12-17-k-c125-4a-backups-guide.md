# C125-4a · Group 8 · Dashboard Backups help in Catalan and Valencian

## Reuse search

- `rg` and `diff` on `apps/server/src/guide/{en,es}/backups.md` showed six matching sections and five matching links. Translate English alongside Spanish. Extend the [Servers guide](2026-12-16-k-c125-4a-servers-guide.md) checks.
- Searching for `backups.overview` and `backups.md#` found Dashboard’s whole-page link in `apps/dashboard/src/help-guide.ts`. Preserve the Servers links to `#configuration-export` and `#recovery-pack` and the link to `#bucket-copy` in both Box status translations from #6295.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and [rollout group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). Backups help has no separate drawing. Keep the guide on main under the [7 December 2026 rule](../../../DESIGN.md#screens-with-no-approved-drawing), including the 2 December plain-page design and existing formats.

## Pieces used

- In `apps/server/src/`, keep `guide-catalogue.ts` for file lookup, `guide-markdown.ts` for headings, paragraphs, bold labels, paths and links, and `guide-pages.ts` for the themed card, logo and section highlight. The recursive copy in `apps/server/scripts/copy-migrations.mjs` needs no change.
- In `apps/dashboard/src/`, check `screens/{backup-screen,recovery-pack-card,stream-settings-panel}.ts` and `widgets/recovery-pack-dialog.ts` against `i18n/strings/{backups,backup-recovery,menu-structure}.ts`. Separate pages match «Imprimeix el paquet de recuperació» / «Imprimix el paquet de recuperació», «Desa i activa» / «Guarda i activa» and «Treu Waitron Cloud» / «Trau Waitron Cloud».

## One pull request within three hours

In either local preview you can jump to what to do if the continuous copy stops. Allow 120–160 lines of copy across both guides, 8–12 test lines, two backlog edits and no runtime code.

- [ ] In `apps/server/src/guide-content.test.ts`, use `it.each(checkedLanguages)` to require `rendered(lang, "backups")` directly. Compare sorted link destinations with English, counting repeats. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Expect two missing pages. The existing section check skips absent files.
- [ ] Add `apps/server/src/guide/{ca,ca-ES-valencia}/backups.md`. Keep `recovery-pack`, `check-a-backup`, `configuration-export`, `archives`, `keys` and `bucket-copy` in order. Follow English line 43 for the master key, which opens backup files and continuous copies. Spanish omits the latter. Distinguish it from the backup key. Keep the warning to switch off a replaced box. Use «servidor», «emmagatzematge fora del servidor» in prose and «Emmagatzematge compatible amb S3» for the choice and «ubicació de la còpia de seguretat» for continuous copies. Reserve «contenidor» for «Nom del contenidor».
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts src/guide-pages.test.ts src/guide-box-word.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`. Require ordered sections and links to `servers.md#cloud-emergency`, `data-protection.md#breach-losses`, `backup-recovery.md#source` twice and `backup-recovery.md#proof`. The root and box-word checks cover English and Spanish. Check regional terminology and every bold label manually against the catalogues above, including the full Endpoint and automatic schedule labels. Use the 32-key comparison in Lane K’s Backups guide review notes. The automated checks cover presence, sections and links, and miss wording changes. Leave `backup-recovery.md` unchanged.
- [ ] In a private `mktemp -d` folder, preview each page with `renderGuide(markdown, GUIDE_PAGES)` and `renderBoxPage(lang, title, html)`. Check language, wrapping and highlights in Chromium. Keep Lane P pictures of `#recovery-pack` and `#bucket-copy` locally at 390 and 1280 px in both themes.
- [ ] Check both routes and links once by hand, without adding a test. Confirm `packages/ui/src/guide-page-href.ts` still gives `/help/en/backups` for `ca-ES` and `ca-ES-valencia`. With `mountGuidePages`, expect 200 at `/help/{en,es}/backups` and 404 at `/help/{ca,ca-ES-valencia}/backups`. Add Backups to the existing list of staged guides in `docs/backlog.md` and `docs/backlog/languages.md`. Leave routing and release for group 9 after Setup, Dashboard and till checks pass.
