# C125-4a · Group 8 · Restore help in Catalan and Valencian

## Reuse search

- I ran `renderGuide` on `apps/server/src/guide/{en,es}/backup-recovery.md` on main (`cbfc7b18d6`). English (303 lines) and Spanish (331) share nine ordered sections and seven links. Extend the [Backups guide](2026-12-17-k-c125-4a-backups-guide.md) check.
- Both regional `backups.md` pages link to `#source` twice and `#proof` once. With either regional browser preference alone, `mountReplacementPage` (`apps/server/src/waiting-page.ts:158`) returned its own link to `/help/en/backup-recovery#replaced-box`.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and [rollout group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). Keep [main’s plain guide page](../../../DESIGN.md#screens-with-no-approved-drawing). Both languages stay hidden.
- Use main’s `apps/setup/src/screens/{restore-screen,recovery-copy,restore-check,restore-bucket-screen,cloud-restore-screen}.ts`. A file uses **Restore backup** and a countdown. A backup location and Waitron Cloud use **Proceed** and separate final actions. [#6259](https://github.com/clintongormley/waitron/pull/6259) (`12a0abcc9c`, reserved for the owner) extends the file review to both. Leave it untouched. If it lands, recheck `#source`, `#proof` and `#series` against updated main for confirmations, second keys and the countdown.

## Pieces used

- Reuse `apps/server/src/guide-{catalogue,markdown,pages}.ts` and the recursive guide copy in `apps/server/scripts/copy-migrations.mjs`.
- Separate pages match `apps/setup/src/i18n/strings/restore.ts` («Obre Waitron Cloud» / «Obri Waitron Cloud», «Més sobre aquesta còpia» / «Més sobre esta còpia») and `packages/fiscal-verifactu/src/setup/{check-venue,clock-wait}.ts` («Edita aquestes dades» / «Edita estes dades», «Aquest dispositiu» / «Este dispositiu»).

## One pull request within three hours

Reviewers can read all three procedures in either local preview. Estimate six files including this plan (+26 lines), two guides (+600–680), one test (+5–10/−3–5) and two backlog edits (+2/−2). No generated files, test helpers, routing, restore logic or fiscal changes.

- [ ] In `apps/server/src/guide-content.test.ts`, run the existing Backups link case for both `backups` and `backup-recovery`. Keep the non-English `checkedLanguages` rows, required page and sorted destinations including repeats. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Expect two missing Restore pages. The existing twin check skips absent files.
- [ ] Add `apps/server/src/guide/{ca,ca-ES-valencia}/backup-recovery.md` from English alongside Spanish. Keep `disk-unlock`, `replaced-box`, `interrupted-setup`, `source`, `proof`, `series`, `resume`, `after-recovery`, `invoice-conflict` in order. Preserve the old-box shutdown and data-loss warnings, `--confirm-old-box-gone` and `--confirm-successor-gone`, master-key checks and warning against re-entering sales. Keep invoice conflict recovery distinct from restoring a copy.
- [ ] Rerun with `src/guide-backup-recovery.test.ts src/guide-pages.test.ts src/guide-box-word.test.ts` added, then `pnpm exec vitest run scripts/guide-links.test.ts`. Require all checks to pass. The Restore route, box-word and root link checks cover only English and Spanish. In `guide-content.test.ts`, “a %s twin keeps the English sections in order” covers both previews. “every link” checks targets in `servers.md` (`#hand-over`, `#emergency`, `#reconciliation`), `backups.md#bucket-copy` and `box-status.md#invoice-conflict`, using English for `fiscal-filing.md#missing-history` and `table-service.md#copied-bill`.
- [ ] Check quoted controls by hand against Setup, Dashboard, till and server wording. Retain the literal **Disk locked** prompt. Recheck pending repair and filing labels against `apps/server/src/i18n/{start-again-page,recovery-page}.ts` and `packages/fiscal-verifactu/src/dashboard/strings.ts` before release. Use «servidor» and «ubicació de la còpia de seguretat», reserving «contenidor» for «Nom del contenidor». In a private `mktemp -d` folder preview with `renderGuide(markdown, GUIDE_PAGES)` then `renderBoxPage(lang, title, html)`. Check language, wrapping and highlights in Chromium. Keep Lane P pictures of `#replaced-box`, `#source` and `#series` locally in all four languages at 390 and 1280 px, light and dark.
- [ ] Once by hand, without a new test, check `mountReplacementPage` and `guidePageHref` both give `/help/en/backup-recovery#replaced-box` for `ca-ES` and `ca-ES-valencia`. With `mountGuidePages` expect 200 for `/help/{en,es}/backup-recovery` and 404 for `/help/{ca,ca-ES-valencia}/backup-recovery`. Add Restore to the existing staged-guide lists in `docs/backlog.md:839` and `docs/backlog/languages.md:104`, retaining the English fallback and Servers caveats. Leave release to group 9 after Setup, Dashboard and till checks pass.
