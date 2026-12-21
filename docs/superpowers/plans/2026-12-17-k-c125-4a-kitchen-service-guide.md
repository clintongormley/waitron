# C125-4a · PR 35 · Kitchen service in Catalan and Valencian

## Reuse search

- At `e473d2c6ec`, only `kitchen-service.md` is missing in each language (`git ls-files`, `comm`). English and Spanish share 19 ordered IDs and 17 links including repeats before A2213, 18 after (`rg`, `diff`). Extend the Printers loop. Section checks skip absent pages.
- `git show` confirms A2008 through #6684. Four discrepancies remain in both sources (English lines 295, 338, 361/542, 499). Keep the watcher’s English/Spanish correction PR first (17 Dec, 22:55). Recheck the sources after it lands.

## Current design

- [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [PR 35](2026-12-19-k-c125-4a-remaining.md). Keep [main’s Help layout](../../../DESIGN.md#screens-with-no-approved-drawing) (no drawing, 7 Dec) and plain-page frame `pB-recovery-390/1280` (round 13, 2 Dec).
- [Current drawings](../../../DESIGN.md#current-drawings), [A2008 §3](../specs/2026-12-11-a2008-kitchen-boards-design.md) k1–9, k12–19 and §3.14 k11 (11 Dec, ☰ 13 Dec). Follow #6684 for Fire Undo (`till-pass-screen.ts:434`). See DESIGN.md on main after #6698. The stacked base predates that update.

## Pieces used

- Keep server `guide-catalogue.ts` lookup, `guide-markdown.ts` text, lists and links, `guide-pages.ts` themed card, logo and highlight, UI `guide-page-href.ts` and `copy-migrations.mjs`. Group 6 covers notices. Lane H checks all three boards.

## One hidden preview PR · three hours · about 1,200–1,280 translated lines, six wording fixes, one test line

- [ ] Stack on A2213 (#6701) and retarget to main after it lands (watcher, 21 Dec 19:37). Keep the guide’s move or reopen instructions separate from the closed-station refusal. Check A2213’s regional `make_now.{title,dismiss}` and `counter_check.{closed,anyway,remove,dining,slip}` labels before quoting them.
- [ ] Check bold labels against till `i18n/strings/{kitchen,floor,order,corrections,sign-in,table-allergies}.ts`, Dashboard devices and `packages/venue-service/src/dashboard/strings.ts`. Match `i18n/kitchen-ticket.ts` on paper («PREPAREU ARA», «ESPERA MODIFICADA»). Align «passe» in both regional Printers guides and the Pass switch in both Staff guides.
- [ ] After Claude review and watcher clearance, add `"kitchen-service"` beside `"printers"`. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Expect two missing-page failures in “keeps every English link”.
- [ ] Translate both corrected sources using till `i18n/strings/kitchen.ts`. Held dishes use normal text without step buttons. Off disappears for the last visible station (`station-queue.ts:947`, `kitchen-station-settings.ts:105`). Keep row Undo, Start/Ready, Start all/All ready, Back to Preparing and one Move before cooking.
- [ ] In `#pass-screen` and `#station-waits`, quote Dashboard `i18n/strings/devices.ts` key `pass_actions` alone on dedicated Passe. Tills also need `marks_ready` (`device-profile-kitchen.ts:32`, `device-profiles-screen.ts:1570,2406`). View-only has no Fire or Ready. Match `pass.station_closed_dish`. A closed station blocks Fire for a dish but allows a separately routed extra (server `pass-card.ts:159`).
- [ ] Distinguish waiter holds from Pass requests. Fully held cards show current guests and allergens without notes (`kitchen-allergy.ts:645`). Preserve assigned versus shared warnings, advance HOLD copies, original reprints and separate changes/removals.
- [ ] Keep five-second card Undo on Station and Pass. Ready includes hidden stations. Undoing «Envia ara» returns dishes to «Per enviar». Original printers receive «ORDRE DE PREPARACIÓ ANUL·LADA · EN ESPERA» with current warnings (`kitchen-ticket-corrections.ts:780`, `i18n/kitchen-ticket.ts`). Retain «Avisa un responsable» for full disk.
- [ ] Rerun `src/guide-content.test.ts` for section order and links, `src/guide-pages.test.ts` for English and Spanish kitchen pages and `src/guide-box-word.test.ts` for storage terminology in the regional pages. Run `scripts/guide-links.test.ts` at the root for English and Spanish guide links. Require passing counts.
- [ ] Preview both via `renderGuide` and `renderBoxPage` in `mktemp -d`. Check wrapping, language and highlights (`#corrections`, `#kitchen-screen`, `#pass-screen`) in Chromium at 390/1280 px, light/dark. Verify English links and regional 404s. Update both backlogs. Keep choices hidden until parity including the till. After `finish-branch`, request watcher landing with Lane P’s picture review on that commit.

The watcher cleared the field names and «Trau» on 21 December at 20:04 and three Valencian Dashboard labels at 20:36 (lane K questions.md).

Land-check:
product: 0-6
tests: 1-2
files:
- apps/server/src/guide/ca/table-service.md
- apps/till/src/i18n/strings/kitchen.ts
- apps/till/src/widgets/station-queue.test.ts
- packages/venue-service/src/dashboard/strings.ts
- apps/server/src/guide/ca/kitchen-service.md
- apps/server/src/guide/ca-ES-valencia/kitchen-service.md
- apps/server/src/guide/ca/printers.md
- apps/server/src/guide/ca-ES-valencia/printers.md
- apps/server/src/guide/ca/staff.md
- apps/server/src/guide/ca-ES-valencia/staff.md
- apps/server/src/guide-content.test.ts
- docs/backlog.md
- docs/backlog/languages.md
- docs/superpowers/plans/2026-12-17-k-c125-4a-kitchen-service-guide.md
