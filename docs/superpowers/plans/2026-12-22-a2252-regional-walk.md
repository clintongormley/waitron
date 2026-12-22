# A2252 · Walk Catalan, Valencian and Galician

## Reuse search

- In `~/waitron-campaign-g/receipts/a2242/`, repeat `release.md` using `offer.mjs` and `built.mjs`. Adapt `visible.mjs` and `settled.mjs` to Dashboard’s current `GUIDE_LINKS`, `guideHref` and live Help instead of copied links and rendered files.
- `rg 'NumberFormat|toLocaleString|galicianNumberFormat|shownRoleName' apps packages` confirmed the six callers from `fix/g-a2259-money:docs/backlog/languages.md`. Extend `number-format.ts` for counts alone. Its Galician fallback currently requires missing locale data. Keep `person-list-labels.ts`’s role labels.

## Current design

- [Owner approvals](../../../DESIGN.md#current-drawings), December 2026. A2010 §§1–7 t1–5/d1–3 (11th), staff phone rows, right half (7th), one-of-each rounds 11–13 report/filter A and pB-recovery 390/1280 (2nd). Keep Counts, Language names, Help patterns and undrawn views on main.

## Pieces used

- `account-menu.ts`, `wt-language-chooser.ts`, `till-own-account-editor.ts`, `wt-data-table.ts` ranges, `wt-help-tooltip.ts`, `guide-sheet.ts`, `guide-pages.ts`, `decode-ticket.ts`’s `printedLines`.

## One pull request · three hours

- [ ] After A2243, A2244 and A2251, record fresh main’s revision. Only in a separate local preview add `ca-ES`, `ca-ES-valencia`, `gl-ES` to `SUPPORTED_LOCALES` for `wa-wt onboarding` and `wa-wt demo`. Never push or merge it. Preserve staff choices, defaults and receipt languages.
- [ ] At 390 and 1280 px in both themes, complete setup, sign in, save Dashboard settings, pair, sell, refund, follow Help and open waiting, recovery and Cloud return pages. Inspect calibration, kitchen, receipts, drawer and sales rolls (58/80 mm), local account, role and daily mail, PDFs and workbooks. Label decoded paper, captured mail and accepted Cloud fallback.
- [ ] Check Valencian overrides and `receipts/languages/decisions.md` §7 (watcher 09:31). In pickers, sorted lists and messages, only the built-in Personal/Persoal or Responsable gets qualified on collision. Preserve custom names.
- [ ] Reload Dashboard immediately after each language save (204). Check persistence and late replies. Separately repeat A2242’s Help check (92/552 missed). Compare normal clicks, immediate reload and reload after fonts plus two frames with equal observation times. Require 200, correct language and heading visible without scrolling after layout.
- [ ] Name the product cause, fail a focused test, fix every English leak and any user-visible reload fault, then rerun. Use `pnpm exec vitest run` with `staff-catalogues.test.ts`, `guide-links.test.ts` and server `guide-content.test.ts`. Against `3e2f93211d` change only Sigue → Segue and sigue → segue at backups 11/21/55, servers 40/54/116/164 and backup-recovery 103/147.
- [ ] First fail on Galician point grouping. Export `formatCount` using `galicianNumberFormat` for Galician with or without native support. Assert `1\u00a0310` for 1310. Check both page ranges, adjustments, filing totals and progress. Extend “groups counts in %s without changing an order identifier” for alerts. Preserve other locales and forced alert grouping. Leave money and #6799 independent.
- [ ] Replay fixes. In `~/waitron-campaign-g/receipts/a2252/` give each surface/language/width one picture and verdict “right”, “English left” or “looks wrong”. Pass when all gaps close, otherwise name each cause. Limit owner or speaker questions to one page. Update both backlogs and formatter docs. Request landing after Lane P passes.

Land-check:
product: 25-75
tests: 25-95
files:
- docs/superpowers/plans/2026-12-22-a2252-regional-walk.md
- docs/backlog.md
- docs/backlog/languages.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- packages/shared/src/number-format.ts
- packages/shared/src/number-format.test.ts
- packages/shared/src/index.ts
- apps/dashboard/src/screens/orders-screen.ts
- apps/dashboard/src/widgets/staff-list.ts
- packages/adjustments/src/dashboard/adjustment-report-presentation.ts
- packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts
- packages/fiscal-verifactu/src/dashboard/filing-progress.ts
- packages/dashboard-kit/src/alert-messages.ts
- packages/dashboard-kit/src/alert-messages.test.ts
- apps/server/src/guide/gl/backups.md
- apps/server/src/guide/gl/servers.md
- apps/server/src/guide/gl/backup-recovery.md
