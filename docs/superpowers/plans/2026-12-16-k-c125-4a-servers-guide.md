# C125-4a · Shared Catalan Servers guide

## Reuse search

- I compared headings and links with `rg` and `diff` in `apps/server/src/guide/{en,es}/servers.md`. Both have the same 19 section IDs and 32 link destinations in order. Translate the whole English page, checking the Spanish alongside it.
- Searching for `servers#`, `#emergency` and `guidePageHref` found Dashboard’s `apps/dashboard/src/help-guide.ts` entries for handover, the old box and reconciliation. Setup links directly to `#emergency` after a failed copy check (`apps/setup/src/screens/handover-screen.ts:2107`). Keep both paths. `scripts/guide-links.test.ts` checks the named lists, so check Setup’s destination separately.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). Servers help has no listed drawing. Keep the page on main under the [7 December 2026 owner rule](../../../DESIGN.md#screens-with-no-approved-drawing). No layout or format changes.

## Pieces used

- Under `apps/server/src/`, reuse `guide-catalogue.ts` for files and page names, `guide-markdown.ts` for headings, paragraphs, lists and links, and `guide-pages.ts` for the themed card and section highlight. The recursive copy in `apps/server/scripts/copy-migrations.mjs:25` needs no change.
- Match Setup’s `apps/setup/src/i18n/strings/{start,handover}.ts` and Dashboard’s `apps/dashboard/src/i18n/strings/{servers,handover-intervals}.ts`. Where labels differ, name both at the relevant step, as in «Passa a aquest servidor» («Passa a este servidor» in Valencian). Check «Uneix-te»/«Unix-te», «Atura»/«Para», «Treu»/«Trau» for removal from the venue or list, and «Esborra i treu del local»/«Esborra i trau del local».

## One pull request · up to three hours

In a local preview you can read the whole guide in Catalan, jump to the emergency switch and see what to save before wiping the old box. Keep both choices hidden and public help in English or Spanish until all surfaces, including the till, pass release checks. Other guides follow separately. Allow 540–620 guide lines, 15–25 test lines, no runtime code and updates to [the backlog](../../backlog.md) and [language detail](../../backlog/languages.md).

- [ ] Add one independent case to `apps/server/src/guide-content.test.ts`. Read `ca/servers` directly with `readGuide(guideRoot(), …)`, without fallback. Run it first and see the missing file fail. Use `renderGuide` with `GUIDE_PAGES` to compare ordered section IDs and every link, including repeats, with `english("servers")`. Require `emergency` explicitly. Keep existing guards unchanged.
- [ ] Add `apps/server/src/guide/ca/servers.md`, from the opening instructions through Cloud emergency start. Check every section against the screens, especially when to stop, which copy to use, possible missing sales, clock confirmation and download before wiping.
- [ ] Run the server’s `guide-content.test.ts` and `guide-pages.test.ts`, the root link check and Setup’s `handover-screen.test.ts`. Verify `ca-ES` and `ca-ES-valencia` still produce `/help/en/servers#emergency` through `packages/ui/src/guide-page-href.ts` and `/help/ca/servers` returns 404. Open the local `renderBoxPage` preview at `#emergency` in Chromium at 390 and 1280 px in both themes. Check wrapping and highlighting. Keep pictures local for Lane P.
