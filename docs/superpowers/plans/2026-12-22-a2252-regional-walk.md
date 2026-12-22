# A2252 · Walk Catalan, Valencian and Galician

## Reuse search

- In `~/waitron-campaign-g/receipts/a2242/`, repeat `release.md` using `offer.mjs` and `built.mjs`. Adapt `visible.mjs` and `settled.mjs` to Dashboard’s current `GUIDE_LINKS`, `guideHref` and live Help instead of copied links and rendered files.
- `rg 'NumberFormat|toLocaleString|galicianNumberFormat|shownRoleName' apps packages` confirmed the six callers from `fix/g-a2259-money:docs/backlog/languages.md`. Reuse `numberFormat` from #6799, which exports it and uses spaces even with native Galician data. Keep `person-list-labels.ts`’s role labels.

## Current design

- [Owner approvals](../../../DESIGN.md#current-drawings), December 2026. A2010 §§1–7 t1–5/d1–3 (11th), staff phone rows, right half (7th), one-of-each rounds 11–13 report/filter A and pB-recovery 390/1280 (2nd). Keep Language names, Help patterns and undrawn views on main.

- The watcher settled the separator on 22 Dec at 09:31, “Galician amounts use the space everywhere”, and at 10:18 assigned “The plain counts (1.310 beside 1 310,00 €)” to A2252. Include a `Design rule change:` line for Counts. The same day at 08:44 the watcher assigned “the nine "segue" corrections” and at 09:31 said “check 7 in A2252”. Both themes follow RUNNER §4.

## Pieces used

- `account-menu.ts`, `wt-language-chooser.ts`, `till-own-account-editor.ts`, `wt-data-table.ts` ranges, `wt-help-tooltip.ts`, `guide-sheet.ts`, `guide-pages.ts`, `decode-ticket.ts`’s `printedLines`.

## One pull request · three hours

- [ ] After A2243, A2244 and A2251, record fresh main’s revision. Only in a separate local preview add `ca-ES`, `ca-ES-valencia`, `gl-ES` to `SUPPORTED_LOCALES` for `wa-wt onboarding` and `wa-wt demo`. Never push or merge it. Preserve staff choices, defaults and receipt languages.
- [ ] At 390 and 1280 px in both themes, complete setup, sign in, save Dashboard settings, pair, sell, refund, follow Help and open waiting, recovery and Cloud return pages. Inspect calibration, kitchen, receipts, drawer and sales rolls (58/80 mm), local account, role and daily mail, PDFs and workbooks. Label decoded paper, captured mail and accepted Cloud fallback.
- [ ] Check Valencian overrides and `receipts/languages/decisions.md` §7 (watcher 09:31). In pickers, sorted lists and messages, only the built-in Personal/Persoal or Responsable gets qualified on collision. Preserve custom names.
- [ ] Reload Dashboard immediately after each language save (204). Check persistence and late replies. Separately repeat A2242’s Help check (92/552 missed). Compare normal clicks, immediate reload and reload after fonts plus two frames with equal observation times. Require 200, correct language and heading visible without scrolling after layout.
- [ ] Name the product cause, fail a focused test, fix every English leak and any user-visible reload fault, then rerun. Use `pnpm exec vitest run` with `staff-catalogues.test.ts`, `guide-links.test.ts` and server `guide-content.test.ts`. Against `3e2f93211d` change only Sigue → Segue and sigue → segue at backups 11/21/55, servers 40/54/116/164 and backup-recovery 103/147.
- [ ] Walk independently of #6799. Once it lands, first fail the alert grouping test on native Galician point grouping. Use `numberFormat(locale, {})` in both ranges, adjustments, filing totals and progress, and `{ useGrouping: true }` in alerts. Require a no-break space in Galician 1 310 alongside 1 310,00 €, preserve Spanish 1310 in ranges, 1.310 in alerts and unchanged identifiers. Check missing locale data too. Leave money untouched.
- [ ] Replay fixes. In `~/waitron-campaign-g/receipts/a2252/` give each surface/language/width one picture and verdict “right”, “English left” or “looks wrong”. Pass when all gaps close, otherwise name each cause. Limit owner or speaker questions to one page. Update both backlogs and formatter docs. Request landing after Lane P passes.

The estimate covers known fixes. Add affected paths and revise estimates for reproduced leaks or reload faults, taking material growth back to the watcher.

## Walk and guide corrections

22 December, watcher 13:46. Split out counts while #6799 awaits the owner. The first
connection message appeared in English before the box answered. Reuse the browser
match in the till’s certificate instructions and check the language before any reply.
At 15:28 the watcher added Lane P’s corrections. Translate the reference to operator
commands in the four regional and Spanish guides. Use the existing first-read layout
in the shared danger panel for Try again (DESIGN.md, Couldn't load, 19 December).
Check six languages at 390 px and return the new pictures to Lane P.
At 15:50 the watcher asked to keep Review changes and Start the venue in the cloud
in their original positions and check the Spanish Counter at 10 and 9 seconds.

Land-check:
product: 30-50
tests: 15-55
files:
- apps/till/src/widgets/main-server-strip.ts
- apps/till/src/widgets/main-server-strip.test.ts
- apps/till/src/i18n/t.ts
- apps/till/src/till-app.phone-notices.layout.test.ts
- apps/server/src/guide/ca/backup-recovery.md
- apps/server/src/guide/ca-ES-valencia/backup-recovery.md
- apps/server/src/guide/es/backup-recovery.md
- packages/ui/src/components/wt-banner.test.ts
- packages/ui/src/danger-panel.ts
- packages/ui/src/danger-panel.test.ts
- packages/ui/src/first-read-notice.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/till/src/main.ts
- apps/till/src/main.popover.test.ts
- apps/till/src/trust-instructions.ts
- docs/superpowers/plans/2026-12-22-a2252-regional-walk.md
- docs/backlog.md
- docs/backlog/languages.md
- apps/server/src/guide/gl/backup-recovery.md
- apps/server/src/guide/gl/backups.md
- apps/server/src/guide/gl/servers.md

## Counts after the shared formatter

Land-check:
product: 6-30
tests: 5-55
files:
- docs/backlog.md
- docs/backlog/languages.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/dashboard/src/screens/orders-screen.ts
- apps/dashboard/src/widgets/staff-list.ts
- packages/adjustments/src/dashboard/adjustment-report-presentation.ts
- packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts
- packages/fiscal-verifactu/src/dashboard/filing-progress.ts
- packages/dashboard-kit/src/alert-messages.ts
- packages/dashboard-kit/src/alert-messages.test.ts
