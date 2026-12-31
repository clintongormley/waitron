# A2736 · Review names one item at a time

## Reuse search

- `rg 'TranslationDrafts|translationEditorHref|saveContentTranslations|listTranslationItems|listTranslationGapCounts' apps packages` found the links, drafts, conflict decisions, checked writes and gap queries. Keep them and Venue settings’ count response. Replace paging and staging.
- `rg 'slot="end"|still below|two actions|wt-banner' packages/{ui,ui-core}/src/components` found a measured input slot, banner and pinned actions. Extend them for purple suggestions, two actions and unseen languages.
- `git show 5dac228e3d:packages/menu/src/content-suggestion-store.ts` shows J’s source evidence on waiting suggestions only. **Out of date** (05) needs the source language and text saved per translation by every writer, compared on read, removed on deletion and advanced on Keep or an accepted AI correction. Trace writers and agree storage separately before offering that Show choice.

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

- [ ] After A2733, stop acknowledging on open. Share eligible suggestions between bell and page. In `content-suggestion-store.list.test.ts` count distinct items by language including spelling fixes, excluding staff notes, stale, locked and inherited cells. In `content-suggestions-api.test.ts` and `alert-sources.test.ts` open, partially accept, then clear the last. Check Translate all skips saved and waiting names in `content-suggestion-collect.test.ts`.

Land-check:
product: 180-340
tests: 180-310
files:
- packages/menu/src/content-suggestion-*
- apps/server/src/content-suggestions-api*
- apps/server/src/alert-sources*
- apps/dashboard/src/i18n/alert*
- docs/developers/products.md

## PR 3 · One shared Review window

- [ ] Replace both editors, obsolete tests, 50-row paging and the 100-field user limit together. Read ordered matching references and one item’s fields. Keep transport bounds. In `content-translations-dialog.{review,unsaved,drafts}.test.ts` cover 150 items × two languages, Languages (main always shown), Show, Kind, Search, two blocks across or one on phones, ↳, locks, units, Was, staff notes and item links. Typing removes purple only. Skip, back and Close ask only for typing. Enter never saves. Check last Save versus finished message.
- [ ] Save and next settles shown edits and Undo together. In `content-translation-save.test.ts` and `content-translations-api.test.ts` check suggestion identity, permissions and rollback. Preserve conflict choice and reread after uncertain saves.

Land-check:
product: 450-650
tests: 250-350
files:
- apps/dashboard/src/widgets/content-translations-*
- apps/dashboard/src/widgets/content-suggestions-bar*
- apps/dashboard/src/screens/content-languages-screen*
- apps/dashboard/src/api/*translat*
- apps/dashboard/src/api/live-queries*
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/*
- apps/server/src/content-translations-api*
- apps/server/src/guide/*/content-and-images.md
- packages/menu/src/content-translation*
- packages/menu/src/content-suggestion-*
- packages/menu/src/index.ts
- docs/developers/products.md

## PR 4 · Page and Accept all

- [ ] In `content-languages-screen.translate-all.test.ts` check the two-action bar, per-language item counts opening filtered Review, › for Everything, consent, running copy and refusals. In `content-accept-dialog.test.ts` confirm once by language, blanks by default, applicable replacement and main correction switches reset off. Exercise both, Cancel and 300 suggestions. Save by whole item in bounded parts, leave exclusions waiting, reread uncertain results and show confirmed totals and how many remain after part two fails.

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

Each PR starts with failing focused tests, fake Cloud only. Full review for saves. Update all five languages and guides, check phone and desktop in both themes, picture read then lane P, owner sees the finished whole.
