# C125-4a · Shared Catalan Servers guide

**16 December 2026, 22:58.** The watcher cleared both pages together before A1552.
Apply the steps below to both `ca` and `ca-ES-valencia`, with the same estimate per page.
This supersedes the proposed wait and separate later cut. Recheck both guides when the screens change.

## Reuse search

- I compared headings and links with `rg` and `diff` in `apps/server/src/guide/{en,es}/servers.md`. Both have the same 19 section IDs and 32 link destinations in order. Translate the whole English page, checking the Spanish alongside it.
- Searching for `servers#`, `#emergency` and `guidePageHref` found Dashboard’s `apps/dashboard/src/help-guide.ts` entries for handover, the old box and reconciliation. Setup links directly to `#emergency` after a failed copy check (`apps/setup/src/screens/handover-screen.ts:2107`). Keep both paths. `scripts/guide-links.test.ts` checks the named lists, so check Setup’s destination separately.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). Servers help has no listed drawing. Keep the page on main under the [7 December 2026 owner rule](../../../DESIGN.md#screens-with-no-approved-drawing). No layout or format changes.

## Pieces used

- Under `apps/server/src/`, reuse `guide-catalogue.ts` for files and page names, `guide-markdown.ts` for headings, paragraphs, lists and links, and `guide-pages.ts` for the themed card and section highlight. The recursive copy in `apps/server/scripts/copy-migrations.mjs:25` needs no change.
- Match Setup’s `apps/setup/src/i18n/strings/{start,handover}.ts` and Dashboard’s `apps/dashboard/src/i18n/strings/{servers,handover-intervals}.ts`. Use «Passa a aquest servidor» in Catalan. I propose a separate Valencian page with «Passa a este servidor» in a later cut, pending the watcher’s decision. Check «Uneix-te»/«Unix-te», «Atura»/«Para», «Treu»/«Trau» for removal from the venue or list, and «Esborra i treu del local»/«Esborra i trau del local».

## Group 8 · Box and backups

[Backlog A1552](../../backlog.md) leaves the Servers redesign open. I recommend waiting for its labels to settle before translating these instructions. If the watcher clears earlier staging, check the page again after A1552. Add a dated pointer beside group 8 in the rollout plan for Setup’s direct link and this first box guide. Count the current pages from `GUIDE_PAGES` when sizing later cuts.

In a local preview you can read the Catalan guide, jump to the emergency switch and see what to save before wiping the old box. One PR, up to three hours, 540–620 guide lines, 15–25 test lines and no runtime changes.

- [ ] In `apps/server/src/guide-content.test.ts`, allow `rendered` to take `ca` locally. Require the Catalan Servers page and its `emergency` section without fallback. Run that file and see it fail on the missing page. Include staged Catalan pages in the existing link target and ordered section checks. Keep every Spanish check. Link order may vary.
- [ ] Add `apps/server/src/guide/ca/servers.md` through Cloud emergency start. Check the screens for when to stop, which copy to use, possible missing sales, clock confirmation and download before wiping. Check the terms for box, backup location and Tables by hand.
- [ ] Rerun the content test. Run `guide-pages.test.ts`, `scripts/guide-links.test.ts` and Setup’s `handover-screen.test.ts` for regressions. Check both regional tags still produce `/help/en/servers#emergency` and the public Catalan URL returns 404.
- [ ] In a private `mktemp -d` folder, pass the translated Markdown through `renderGuide` and its HTML through `renderBoxPage("ca", …)`. Open the file at `#emergency` in Chromium at 390 and 1280 px in both themes. Check wrapping and highlighting. Other pages are absent from this preview. Keep Lane P’s pictures in local receipts.
- [ ] Update [backlog](../../backlog.md) and [detail](../../backlog/languages.md) to say the Catalan guide is staged and the link stays English. For group 9 record `GUIDE_LANGUAGES`, `GUIDE_FRAME_WORDS` and `packages/ui/src/guide-page-href.ts` for routing both locales once all surfaces including the till pass release checks.
