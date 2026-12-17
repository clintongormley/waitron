# C125-4a · Group 8 · Printers help in Catalan and Valencian

## Reuse search

- I ran `renderGuide` on `apps/server/src/guide/{en,es}/printers.md` at `6c5d549f36`. English (187 lines) and Spanish (201) share six ordered sections and three links. Extend the [Restore guide](2026-12-17-k-c125-4a-restore-guide.md) link check.
- Searching for `printers.md#` and `page: "printers"` found the Table service link to `#print-queue`, the guide’s own link to `#print-agents` and five Dashboard targets in `apps/dashboard/src/help-guide.ts`. Keep all five. Keep the sixth section as a link to the separate Card readers guide.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and [rollout group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). The guide has no separate drawing. Keep main’s guide under the [7 December owner rule](../../../DESIGN.md#screens-with-no-approved-drawing). Both stay hidden until parity. The watcher recorded the owner’s “Catalan+Valencian first (Recommended)” on 30 November at 19:28 (Lane K `archive/questions-to-2026-11-30.md:449`).
- Keep the [plain-page pattern](../../../DESIGN.md#drag-and-the-boxs-plain-pages) and existing formats. The owner approved the shared frame (`pB-recovery-390.png` and `pB-recovery-1280.png`) and one-of-each round 13 on 2 December 2026 (`DESIGN.md:1433`). The Printers drawings cover Dashboard controls only.

## Pieces used

- Keep `apps/server/src/guide-catalogue.ts` for lookup, `guide-markdown.ts` for headings, paragraphs, lists, bold labels and links, `guide-pages.ts` for the themed card, logo and highlighted section, and `apps/server/scripts/copy-migrations.mjs` for the recursive copy.
- Match `apps/dashboard/src/screens/{printers-screen,printer-calibration,printer-queue-view,print-agents-view}.ts` to `i18n/strings/printers.ts` and `i18n/domain.ts`. Separate pages preserve «Afegeix una impressora» / «Afig una impressora», «Amplada del paper» / «Amplària del paper» and «Pot haver-se imprès» / «Pot haver-se imprés». Use «Agents» for the tab and «Agents d’impressió» for the section.

## One pull request within three hours

Reviewers can follow setup, calibration and recovery from a stalled print job in either local preview. Estimate six files including this plan (+26 lines), two guides (+380–430), one test (+1/−1) and two backlog edits (+2/−2). No runtime, catalogue, hardware, test helper or other guide changes.

- [ ] Add `"printers"` to the `["backups", "backup-recovery"]` loop in `apps/server/src/guide-content.test.ts`. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Expect two missing-page failures. The ordered twin check alone skips missing pages.
- [ ] Add `apps/server/src/guide/{ca,ca-ES-valencia}/printers.md` from English alongside Spanish. Keep `add-printer`, `calibrate`, `printer-details`, `print-queue`, `print-agents`, `card-readers` in order. Keep the English steps for adding a deleted printer again and reassigning its devices. Keep the drawer balance warning, the distinction between held and possibly printed A4 invoices, and the warning about queued jobs when an agent returns. Never suggest resending a drawer command.
- [ ] Rerun with `src/guide-pages.test.ts src/guide-box-word.test.ts` added, then `pnpm exec vitest run scripts/guide-links.test.ts`. Require all to pass. The root link and box-word checks cover English and Spanish. The extended loop requires both regional pages and matches all three destinations against English. “Every link” checks `printers.md#print-agents` locally and `table-service.md#drawer-cash-entry` against English until translated. `card-readers.md` has no fragment.
- [ ] Check every bold label by hand, including Dashboard’s `i18n/strings/{devices,products,users-and-access-roles,sign-in-shell}.ts`, `packages/{venue-service/src/dashboard,dashboard-kit/src}/strings.ts` for stations and columns, and `apps/till/src/i18n/strings/{floor,recovery}.ts` for «Tanca el calaix» and «Obre el calaix» / «Obri el calaix». Use «servidor» for the box. In a private `mktemp -d` folder preview with `renderGuide(markdown, GUIDE_PAGES)` then `renderBoxPage(lang, title, html)`. Check document language, wrapping and all five section highlights in Chromium. Keep local Lane P pictures of `#calibrate`, `#print-queue` and `#print-agents` in both regional languages only (proposed here following the watcher’s Restore instruction of 17 December at 08:27), at 390 and 1280 px in light and dark.
- [ ] Repeat the route check by hand. For `ca-ES` and `ca-ES-valencia`, `packages/ui/src/guide-page-href.ts` gave `/help/en/printers#<section>` for all five targets. `mountGuidePages` returned 200 for `/help/{en,es}/printers` and 404 for `/help/{ca,ca-ES,ca-ES-valencia}/printers`. Add Printers to the staged lists in `docs/backlog.md:834` and `docs/backlog/languages.md:104`. Keep English Help and leave public routes and choices to group 9 after parity across all surfaces including the till.
