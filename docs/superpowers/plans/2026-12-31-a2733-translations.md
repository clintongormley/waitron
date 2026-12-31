# A2733 · Save translations by box name or number and refresh renamed dishes

## Reuse search

- `rg 'managementOriginFor|requireManagementChangeFromOwnPage'` found the shared check in `own-page.ts`, mounted at `boot.ts:983–987`. A1371 D5 (commit `c91bb2ccac`) left four stricter checks outside its scope.
- Extend `TranslationDrafts.submission` in `content-translations-model.ts`, reuse `translationColumns` and extend `suggestionStale` and `pruneSuggestions` in menu’s suggestion store and collector. The next run deletes old jobs (`content-suggestion-jobs.ts:69`), so keep source names with suggestions.

## Current design

- Keep frames 6, 7 and 9 of `2026-11-28-languages-split` and §§4.4–4.5 of `2026-11-28-languages-and-translations-design.md`, approved 28 November (`docs/design/dashboard.md:75–76`). No redesign, layout or wording changes.

## Pieces used

- Keep `content-languages-screen.ts` and `content-suggestions-bar.ts` for Translate all, `content-translations-window.ts` for rows and fields, and `content-translations-dialog.ts` for the modal, filters, notices, actions and `submitOnEnter`.

## One translation pull request · Lane J, A2733

The owner asked for the three fixes on 31 December (watcher inbox, translations session 17:05, “yes (queue in the watcher) and yes”). Claude reviewed the draft. Watch each fault fail in Vitest first, fix it and rerun its file with local fakes only.

- [ ] **Box address.** Mount the shared check in `content-translations-api.test.ts` and `content-suggestions-api.test.ts`. With a manager cookie and the configured name fixed, match URL and Origin at `https://waitron.local` and `https://192.168.10.135`. Verify PUT saves and POST queues once. From another untrusted port on each expect 403 `management.origin_refused`, no write or job. Remove both extra checks and unused wiring. Update the exact-origin assertions (translations lines 1239, 1382, 1459 and suggestions 229, 584). A tool omitting both headers passes the page check. Exercise the configured proxy and remote staff paths and preserve permission checks.
- [ ] **Save and Enter.** Open `content-translations-dialog.drafts.test.ts` cases with `languageView: true` and Show every language off. Both actions send exactly the typed Catalan edit and listed Catalan suggestion. Select personal edits and accepted fixes across pages in that language, plus suggestions in displayed editable cells only. Exclude filtered, off-page, French and read-only main suggestions. Use this selection for the edited count, Save availability, validation and submission. Retry identically. Keep unsent personal edits. Hidden suggestions alone neither enable Save nor prevent closing. Preserve all-language batches (lines 1614 and 1665).
- [ ] **Rename.** In `content-suggestion-store.list.test.ts` rename staff and main text separately. Check stale status, reduced ready count and the next job’s missing names. Keep line 493’s language-list and requirements checks. Apply the new source comparison only to generated names. Compare the sent staff name and any previously nonblank effective main name on arrival, listing and pruning before collection. Carry main text separately from the comparison used for corrections. Store staff name alongside the existing baseline in the suggestion’s private `expected`, unpack before strict parsing and reuse `effectiveDefaultText`. Keep public save tokens unchanged. Missing source evidence makes generated names stale and may cost another run. In `content-suggestion-evidence.test.ts` cover late replies, unchanged spelling fixes, typed names preserved and first filling a blank main name leaving sibling suggestions current.

Update the A1371 decision and developer notes. Run focused suites and lane guards, then two Claude branch reads and a fresh read of fixes.

**Separate watcher decision before changes.** Time-zone repair (A696 startup-zone spec at `929c1e70e0:133–137`) and Cloud writes (`cloud-connection.md:326`) expressly require the configured address. Both have Dashboard callers. Keep them out of this PR. Ask whether to accept the box’s own address separately, preserving repair GET’s browser evidence, remote restrictions and Cloud sign-in’s fixed callback.

Land-check:
product: 65-150
tests: 140-300
files:
- apps/server/src/boot.ts
- apps/server/src/menu-api*.ts
- apps/server/src/content-translations-api*.ts
- apps/server/src/content-suggestions-api*.ts
- apps/dashboard/src/widgets/content-translations-*.ts
- packages/menu/src/content-suggestion-*.ts
- packages/menu/test/suggestion-fixture.ts
- docs/backlog/box.md
- docs/developers/conventions-data.md
- docs/developers/products.md
- docs/superpowers/plans/2026-12-31-a2733-translations.md
