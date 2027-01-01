# A2736 · Review names one item at a time

## Reuse search

- `rg 'TranslationDrafts|translationEditorHref|saveContentTranslations|listTranslationItems|listTranslationGapCounts' apps packages` found the links, drafts, conflict decisions, checked writes and gap queries. Keep them and Venue settings’ count response. Replace paging and staging.
- `rg 'slot="end"|still below|two actions|wt-banner' packages/{ui,ui-core}/src/components` found a measured input slot, banner and pinned actions. Extend them for purple suggestions, two actions and unseen languages.
- `git show 5dac228e3d:packages/menu/src/content-suggestion-store.ts` shows J’s source evidence on waiting suggestions only. **Out of date** (05) needs the source language and text saved per translation by every writer, compared on read, removed on deletion and advanced on Keep or an accepted AI correction. Tracked separately in A2740. Until then omit its Show choice, amber counts, old source and Keep.

## Current design

[31 December spec](../specs/2026-12-31-a2736-translations-one-at-a-time-design.md) at 557e563172, One window, From the page and The page. Owner approved 31 December, frames 01–06 in `2026-12-31-translations` supersede November §§4.4–4.5. Text wins. Opening never asks AI. J’s A2736-2 adds forms (translations under each field) and a separate press for AI. D847 and the owner trial precede descriptions and improved main names.

## Pieces used

In `packages/ui-core/src/components/wt-*.ts` use input, icon-button, banner, modal, button and form-actions for Undo, prompts, refusals and actions. In `packages/ui/src/components/wt-*.ts` use combobox, data-table, switch, toast and spinner for filters, language rows, choices and feedback. Keep `leave-controller.ts`, `empty-read-message.ts`, `dashboard-read-notice.ts` and `content-translations-window.ts` for drafts, empty results, retry and links.

## PR 1 · Workbench

- [ ] Show each piece to lane P before use. In `contrast-rules.test.ts` check 75% station tint over surface and dot underline in both themes (teal ≥4.5, line ≥3). Component tests check spoken suggestions, reserved Undo space, two reachable actions and the phone line scrolling to the first unseen language then disappearing at the end.

Land-check:
product: 260-430
tests: 220-380
files:
- packages/ui-core/src/tokens/colors*
- packages/ui-core/src/theme/contrast-rules*
- packages/ui-core/src/components/wt-input*
- packages/ui-core/src/components/wt-banner*
- packages/ui-core/src/components/wt-form-actions*
- packages/ui/demo/main.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md

## PR 2 · Keep the bell until nothing waits

- [ ] After A2733, remove the opened and preview flow, keeping the unused openedAt column to avoid a venue reset for cleanup alone. (Dropped on 1 January 2027, A2740.) Replace the raw waiting gate with live eligibility even for corrections alone. Hide and prune a staff typo once the wrong text is gone, preserving any other note. Share eligible suggestions between bell and page. In `content-suggestion-store.list.test.ts` count distinct items by language including spelling fixes, excluding staff notes, stale, locked and inherited cells. In `content-suggestions-api.test.ts` and `alert-sources.test.ts` open, partially accept, then clear the last. Check corrected staff notes disappear and Translate all skips saved and waiting names in `content-suggestion-collect.test.ts`.

Land-check:
product: 180-340
tests: 180-310
files:
- packages/menu/src/content-suggestion-*
- apps/server/src/content-suggestions-api*
- apps/server/src/alert-sources*
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/api/*translat*
- apps/dashboard/src/screens/content-languages-screen*
- apps/dashboard/src/widgets/content-translations-*
- packages/menu/src/index.ts
- apps/dashboard/src/i18n/alert*
- docs/developers/products.md

## PR 3 · Accept all before replacing the editor

- [ ] In `content-languages-screen.translate-all.test.ts` check PR 1’s two-action bar, Review opening today’s editor, consent, running copy and refusals. In `content-accept-dialog.test.ts` confirm once by language, blanks by default, applicable replacement and main correction switches reset off. Exercise both, Cancel and 300 suggestions. Use the existing checked save by whole item in bounded parts, leave exclusions waiting, reread uncertain results and show confirmed totals and how many remain after part two fails.

Land-check:
product: 350-550
tests: 230-390
files:
- apps/dashboard/src/screens/content-languages-screen*
- apps/dashboard/src/widgets/content-suggestions-bar*
- apps/dashboard/src/widgets/content-accept-*
- apps/dashboard/src/api/*translat*
- apps/dashboard/src/i18n/*
- apps/server/src/guide/*/content-and-images.md
- docs/developers/products.md
- docs/backlog.md

## PR 4 · Read one item in every language and save decisions

- [ ] Use the cells route for fields beyond the eight-language page limit. Exercise nine in the existing editor’s All view. Add ordered matching references for Review, keeping permissions. In `content-translations-api.test.ts` and `content-translation-save.test.ts` save edits and dismissed suggestion IDs together, including Undo alone. Check identity and baseline in one transaction. First reproduce the loss of a waiting French suggestion when you accept a Spanish correction with only Catalan shown. Check that the next run preserves the French suggestion. Retry an already settled ID without deleting its replacement. Check rollback, refused kinds, byte limits and uncertain replies.

Land-check:
product: 280-490
tests: 220-390
files:
- apps/dashboard/src/widgets/content-translations-*
- apps/dashboard/src/api/*translat*
- apps/server/src/content-translations-api*
- packages/menu/src/content-translation*
- packages/menu/src/content-suggestion-*
- packages/menu/src/index.ts
- docs/developers/products.md

## PR 5a · Review one item at a time

- [ ] In `content-translations-dialog.review.test.ts`, check that the language row still opens the image suggestion when it is the only one left and Accept all excludes it (watcher, 31 December 22:56).

- [ ] Replace the suggestions review with To review. In `content-translations-dialog.{review,unsaved,drafts}.test.ts` cover 150 items × two languages, Languages (main always shown), two blocks across or one on phones, ↳, locks, units, Was, staff notes and item links. Typing removes purple only. Undo, Save and next, Skip, back and Close handle drafts and conflicts. Ask before leaving only for typing. Enter never saves. Check last Save versus finished message.
- [ ] Use PR 1’s input and footer. Keep language blocks independent so J can return drafts with Done. No Translate or Suggest again yet. Remove Review waiting fixes and notes, waitingFixes and fixesOnly end to end. Preserve navigation, accessibility and uncertain-save tests.

Land-check:
product: 500-700
tests: 350-500
files:
- apps/dashboard/src/api/client-routes.test.ts
- packages/db/src/english-only-dashboard-widgets-keeps.ts
- apps/dashboard/src/widgets/content-translations-*
- apps/dashboard/src/widgets/content-suggestions-bar*
- apps/dashboard/src/screens/content-languages-screen*
- apps/dashboard/src/api/*translat*
- apps/dashboard/src/api/live-queries*
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/*
- apps/server/src/content-translations-api*
- apps/server/src/content-suggestions-api*
- apps/server/src/guide/*/content-and-images.md
- packages/menu/src/content-translation*
- packages/menu/src/content-suggestion-*
- packages/menu/src/index.ts
- docs/developers/products.md

## PR 5b · Find and edit names

- [ ] Add Missing, Everything, Kind and Search. Test the counts and › opening the matching filtered window in `content-languages-screen.translate-all.test.ts`. Remove the old editor, staging, 50-row paging and the 100-field user limit with their obsolete tests. Check size and English guard lists with the watcher before editing them.

Land-check:
product: 300-500
tests: 250-400
files:
- apps/dashboard/src/widgets/content-translations-*
- apps/dashboard/src/widgets/content-suggestions-bar*
- apps/dashboard/src/screens/content-languages-screen*
- apps/dashboard/src/api/*translat*
- apps/dashboard/src/api/live-queries*
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/*
- apps/server/src/content-translations-api*
- apps/server/src/content-suggestions-api*
- packages/db/src/english-only-dashboard-widgets-keeps.ts
- scripts/product-file-size-limits.json
- scripts/english-only.test.ts
- apps/server/src/guide/*/content-and-images.md
- packages/menu/src/content-translation*
- packages/menu/src/content-suggestion-*
- packages/menu/src/index.ts
- docs/developers/products.md

Include a `Design rule change:` line in each PR that brings one. Each PR starts with failing focused tests, fake Cloud only. Full review for saves. Update all five languages and guides, check phone and desktop in both themes, picture read then lane P, owner sees the finished whole.
