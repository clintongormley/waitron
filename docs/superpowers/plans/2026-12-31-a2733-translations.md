# A2733 · Save translations by box name or number and refresh renamed dishes

## Reuse search

- `rg 'managementOriginFor|requireManagementChangeFromOwnPage'` found the shared check in `own-page.ts`, mounted at `boot.ts:983–987`. A1371 D5 (commit `c91bb2ccac`) left four stricter checks outside its scope.
- Extend `TranslationDrafts.submission` in `content-translations-model.ts`, reuse `translationColumns` and extend `suggestionStale` and `pruneSuggestions` in menu’s suggestion store and collector. The next run deletes old jobs (`content-suggestion-jobs.ts:69`), so keep source names with suggestions.

## Current design

- Keep frames 6, 7 and 9 of `2026-11-28-languages-split` and §§4.4–4.5 of `2026-11-28-languages-and-translations-design.md`, approved 28 November (`docs/design/dashboard.md:75–76`). No redesign, layout or wording changes.

## Pieces used

- Keep `content-languages-screen.ts` and `content-suggestions-bar.ts` for Translate all, `content-translations-window.ts` for rows and fields, and `content-translations-dialog.ts` for the modal, filters, notices, actions and `submitOnEnter`.

## One pull request · Lane J, queue A2733

Watch each fault fail in Vitest first, then fix and rerun its file. Use local fakes only.

- [ ] **Box address.** Mount the shared check in `content-translations-api.test.ts` and `content-suggestions-api.test.ts`. With a manager cookie and the configured name fixed, match URL and Origin at `https://waitron.local` and `https://192.168.10.135`. Verify PUT saves and POST queues once. From another untrusted port on each, expect 403 `management.origin_refused`, no write or job. Remove both extra checks and unused wiring. Keep permission, remote and proxy tests.
- [ ] **Watcher decision.** A696’s startup-zone spec (commit `929c1e70e0`, lines 133–137) and `cloud-connection.md:326` specify the configured address. With clearance, also accept the request’s own address via `sentFromThisOrigin` for `venue-zone-repair.ts` read/confirm and `cloud-services-screen.ts` connection, replacement, reporting, access and owner recovery controls. Keep explicit Origin on POST, `Sec-Fetch-Site: same-origin` on repair GET without Origin and remote restrictions. Keep sign-in start/return tied to the callback address and tab (`cloud-origin.ts:30–46`, `cloud-sign-in-callback.ts:24–31`). Repeat both address pairs in sibling API tests. Foreign pages trigger neither restart nor Cloud calls.
- [ ] **Save and Enter.** In `content-translations-dialog.drafts.test.ts` assert both send exactly the typed Catalan edit and listed Catalan suggestion. Exclude filtered, off-page, French and read-only main suggestions. Select suggestions by displayed editable cell keys in every view. Keep typed edits and accepted fixes across pages, limited to the active language unless showing all languages. Use that selection for Save availability, validation and submission. Retry identically. Keep unsent personal edits. Hidden suggestions alone neither enable Save nor prevent closing.
- [ ] **Rename.** In `content-suggestion-store.list.test.ts` rename staff and main text separately. Check stale status, reduced ready count and the next job’s missing names. Add effective main text to `suggestionSource`. Store staff and main names in generated suggestions’ `expected`. Check both on arrival, listing and pruning before collection. Missing evidence counts as stale. Preserve save tokens and spelling fixes. In `content-suggestion-evidence.test.ts` cover late replies, unchanged suggestions skipped and typed names preserved.

Update A1371 and developer notes. Run focused suites and lane guards, then two Claude branch reads and a fresh read of fixes.

Land-check:
product: 75-165
tests: 150-325
files:
- apps/server/src/boot.ts
- apps/server/src/own-page.ts
- apps/server/src/menu-api*.ts
- apps/server/src/content-translations-api*.ts
- apps/server/src/content-suggestions-api*.ts
- apps/server/src/venue-zone-repair-api*.ts
- apps/server/src/cloud-api*.ts
- apps/dashboard/src/widgets/content-translations-*.ts
- packages/menu/src/content-suggestion-*.ts
- packages/menu/test/suggestion-fixture.ts
- docs/backlog/box.md
- docs/developers/cloud-connection.md
- docs/developers/conventions-data.md
- docs/developers/products.md
- docs/superpowers/plans/2026-12-31-a2733-translations.md
