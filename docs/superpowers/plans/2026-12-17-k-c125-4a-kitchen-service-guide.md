# C125-4a · Group 8 · Kitchen service help in Catalan and Valencian

## Reuse search

- I ran `renderGuide` on `apps/server/src/guide/{en,es}/kitchen-service.md` at `2f8cb333cd`. English (549 lines) and Spanish (601) share 19 ordered sections and 17 links, including eight within the page. Extend the [Printers link check](2026-12-17-k-c125-4a-printers-guide.md).
- Searching `apps` and `packages` for `kitchen-service` found three targets in `apps/till/src/help-guide.ts` and links from `{products,table-service,devices,content-and-images}.md`. Keep every ID. Use the board’s «Passe» in both languages. Match «passe» in both Printers guides (lines 46, 48) to the station printer setting in `packages/venue-service/src/dashboard/strings.ts:2210`.

## Current design

- Follow [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and [rollout group 8](2026-12-01-c125-4a-regional-staff.md#pull-requests). The owner chose “Catalan+Valencian first” (Lane K `archive/questions-to-2026-11-30.md:449`). No separate guide drawing. Keep [main’s layout](../../../DESIGN.md#screens-with-no-approved-drawing) (owner, 7 December 2026) and [plain-page frame](../../../DESIGN.md#drag-and-the-boxs-plain-pages) (`pB-recovery-390.png`, `pB-recovery-1280.png`, one-of-each round 13, approved 2 December).
- Check instructions against [A2008 §3](../specs/2026-12-11-a2008-kitchen-boards-design.md) and [Current drawings](../../../DESIGN.md#current-drawings) (k1–k9, k12–k19, approved 11 December, ☰ on 13 December). Proposed timing for watcher clearance is after A2008 changes card controls, Undo, held-card allergies and the Pass switch (`docs/backlog.md:450`). Recheck all four against main before translating and at release.

## Pieces used

- Reuse `apps/server/src/guide-catalogue.ts` for lookup, `guide-markdown.ts` for headings, lists, examples and links, `guide-pages.ts` for the themed card, logo and highlight, and `apps/server/scripts/copy-migrations.mjs` for copying.
- Match `apps/till/src/i18n/strings/{kitchen,floor,order,table-allergies}.ts` («Segueix» / «Seguix», «Surt amb» / «Ix amb»), `apps/dashboard/src/i18n/strings/devices.ts` and `packages/venue-service/src/dashboard/strings.ts`. Check paper against `apps/server/src/i18n/kitchen-{ticket,allergy,late-send}.ts` («PREPAREU ARA» on paper, «Envia ara» on Pass).

## One pull request within three hours

Reviewers can follow a correction from the original ticket through Station and Pass in either local preview. Keep both complete pages together. Estimate ten files including this plan (+30 lines), translations (+1,050–1,200), source and Printers corrections (+24/−24), test (+1/−1), backlog (+2/−2). One topic keeps the two missing-page checks together. No runtime, catalogue, helper or board changes.

- [ ] Add `"kitchen-service"` to the Printers loop in `apps/server/src/guide-content.test.ts:153`. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Expect two missing pages. The ordered section check skips absent twins.
- [ ] Check the following against main and correct remaining mismatches first in `apps/server/src/guide/{en,es}/kitchen-service.md`. At `#request-cooking`, Station shows held dishes in normal ink and tapping cannot advance them (`station-queue.test.ts:1338`). At `#kitchen-screen`, Off disappears for the last visible station (`kitchen-station-settings.ts:105`). At `#pass-screen`, use `pass.station_closed_dish`. A closed station blocks Fire for a dish but allows a separately routed extra (`apps/server/src/pass-card.ts:155`). Keep the full-disk exception «Avisa un responsable» in both translations (`apps/till/src/i18n/codes.ts:1968–1975`).
- [ ] At `#station-waits` and `#pass-screen`, replace “Prepares orders” and “Runs the pass” with `device_profiles.till.pass_actions` alone on dedicated Pass. A till also needs `device_profiles.till.marks_ready` (`apps/dashboard/src/widgets/device-profile-kitchen.ts:32`, `screens/device-profiles-screen.ts:2356`). Match «donar sortida» / «donar eixida».
- [ ] Align «passe» in the two regional `printers.md` pages. Add `apps/server/src/guide/{ca,ca-ES-valencia}/kitchen-service.md` from English alongside Spanish. Keep all 19 IDs in order and repeated destinations. Preserve per-portion extras, assigned versus shared allergies, original copies on reprints, separate corrections, HOLD versus FIRE and last-order warnings.
- [ ] Rerun with `src/guide-pages.test.ts src/guide-box-word.test.ts` added, then `pnpm exec vitest run scripts/guide-links.test.ts`. Require all to pass. Those additional checks cover English and Spanish. The extended loop compares all 17 destinations. “Every link” checks local sections and uses English for untranslated Card readers, Opening hours, Products and Table service.
- [ ] In private `mktemp -d` scratch, preview with `renderGuide(markdown, GUIDE_PAGES)` then `renderBoxPage(lang, title, html)`. Check labels, document language, wrapping and highlights in Chromium. Keep local Lane P pictures of all three till targets (`#corrections`, `#kitchen-screen`, `#pass-screen`) in all four languages, 390 and 1280 px, light and dark.
- [ ] Repeat my route check. For `ca-ES` and `ca-ES-valencia`, `guidePageHref` gave `/help/en/kitchen-service#<section>` for all three. `mountGuidePages` returned 200 for `en, es` and 404 for `ca, ca-ES, ca-ES-valencia`. Update `docs/backlog.md:827` and `docs/backlog/languages.md:104`. Keep both choices and routes hidden until group 9 verifies parity across all surfaces including the till.
