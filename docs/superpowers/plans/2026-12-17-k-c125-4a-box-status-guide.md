# C125-4a · Group 8 · Box status help in Catalan and Valencian

## Reuse search

- I ran `renderGuide` on `apps/server/src/guide/{en,es}/box-status.md`. Both have the same 18 section IDs and 10 links, including repeats. Translate the whole English page (469 lines) alongside Spanish (511). Follow the [Servers guide](2026-12-16-k-c125-4a-servers-guide.md) and extend its existing four-language check.
- Searching for `box-status.` and `box-status.md#` led to `apps/dashboard/src/help-guide.ts` and `screens/box-status-screen.ts`. Keep the help bubbles for `free-space`, `retry-now`, `restart` and the clock (`clock-waiting` while payments wait, otherwise `clock-own-device`), plus the direct `network` link. Keep `diagnostics` as a guide section.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and [group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). No guide drawing is listed. Keep the page on main under the [7 December 2026 owner rule](../../../DESIGN.md#screens-with-no-approved-drawing), with the 2 December plain-page pattern and existing formats.

## Pieces used

- Under `apps/server/src/`, reuse `guide-catalogue.ts` for files and page names, `guide-markdown.ts` for headings, lists, paragraphs and links, and `guide-pages.ts` for the themed card, logo and highlighted section. Keep the recursive copy in `apps/server/scripts/copy-migrations.mjs`.
- Match Dashboard’s `src/i18n/strings/{box-status,servers,diagnostics,sign-in-shell,backups,payment-checks,alerts}.ts`. Both pages say «Estat del servidor». Catalan and Valencian respectively use «Cerca xarxes Wi-Fi» / «Busca xarxes Wi-Fi», «Fes servir aquesta hora» / «Usa esta hora», «Atura» / «Para» and «He desat la còpia» / «He guardat la còpia». Check both `carry` and `keep` in the server’s `i18n/waiting-page.ts`. Use `packages/ui/src/i18n/box-time.ts` for the clock window and `apps/setup/src/i18n/strings/shell.ts` for report downloads.

## One pull request within three hours

Reviewers can open either local guide and follow the steps for checking the clock, freeing space and shutting down. Allow 470–520 new lines per guide, tests +1/−1, runtime and test support +0/−0, plus two backlog edits. Other backup guides follow separately.

- [ ] In `apps/server/src/guide-content.test.ts`, change only the Box status case from `it.each(GUIDE_LANGUAGES)` to `it.each(checkedLanguages)`. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Expect two missing-file failures before adding either page.
- [ ] Add `apps/server/src/guide/{ca,ca-ES-valencia}/box-status.md` from `open` through `shutdown`. Distinguish confirming the time from setting it, and restarting from shutting down. Check every bold label against its catalogue. For `#invoice-conflict`, quote the English and Spanish control labels from the recovery page. Dashboard’s `src/main.ts` selects the first English or Spanish browser preference and defaults to English. Verify both with regional preferences first. Check «servidor» and «ubicació de la còpia de seguretat» by hand.
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts src/guide-pages.test.ts src/guide-box-word.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`. Require both pages, ordered IDs and valid targets. Compare all ten destinations with English separately, including `fiscal-filing#cases`, `backups#bucket-copy` and `till-notices#notices`. The root and box wording checks cover published languages only.
- [ ] In a private `mktemp -d` folder, render all four files with `renderGuide(markdown, GUIDE_PAGES)` then `renderBoxPage(lang, title, html)`. Check all six highlights, wrapping and document language in Chromium. Keep Lane P pictures of `#network` and `#clock-waiting` locally at 390 and 1280 px in light and dark. Other guides are outside this preview.
- [ ] Check `packages/ui/src/guide-page-href.ts` still gives `/help/en/box-status#<section>` for `ca-ES` and `ca-ES-valencia`. With `mountGuidePages`, expect 200 for `en` and `es`, 404 for `ca` and `ca-ES-valencia`. Record preview-only availability in `docs/backlog.md` and `docs/backlog/languages.md`. Correct the reference to a direct Diagnostics link. Track regional recovery labels before release and recheck spare and shutdown instructions after A1552. Keep both translations in sync with English edits. Leave staff choices, `GUIDE_LANGUAGES`, `GUIDE_FRAME_WORDS` and link routing for group 9 after Setup, Dashboard and the till pass release checks.
