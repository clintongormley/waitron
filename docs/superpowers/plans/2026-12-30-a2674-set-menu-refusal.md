# A2674 · Untick a refused dish and add the drink on a phone

## Reuse search

`rg` for `dashboard-section-add-products` and `tickList` found two Dashboard callers.
Reuse ordinary Menus’ standard window height (`menus-screen.ts:3287`). Set menus fixes
it at medium (`set-menu-dish-choices.ts:431`). The footer reaches Select all after refusal
(`~/waitron-campaign-h/receipts/a2674/mixed390.png`). Leave both callers’ shared
`section-add-products.ts` sticky footer, height measurement and tick list scroll margins alone.

**Current design**

- DESIGN.md’s `menus-list-tabs-desktop.png` (24 Nov) covers the lists. This window
  follows main (“Screens with no approved drawing”, owner, 7 Dec 2026) and “Refusal line”.
- `2026-11-17-set-menus-design.md` §1, editor frame `dashboard-v2` (owner, 17 Nov 2026),
  retained by `2026-11-24-set-menus-automatic-grouping-design.md` §1 (owner, 24 Nov).

**Pieces used**

- `packages/ui-core/src/components/` — `wt-modal.ts` and `wt-dialog.ts` (scrolling window),
  `wt-input.ts` (search), `wt-button.ts` (Copy, Cancel, Add), `wt-form-actions.ts`
  (unchanged `dishRefusal` above the buttons).
- `packages/ui/src/` — `components/wt-combobox.ts` (Category), `tick-list.ts` (Select all,
  rows and count), `empty-read-message.ts` (empty list). No new look or words.

## One small PR before A2684

Lane H watcher, `questions.md`, 30 Dec 2026 17:57 point 5. Audit closed. Set menus → Add products only.

- [ ] **Red** — In `set-menu-dish-choices.test.ts` add “unticks refused Anchovies and
  retries with only Coffee at %i px” (360 × 844 and 390 × 844, `es-ES`, restore both
  settings). Use `mountDishes`, translated labels, Copy dishes, both filters, Select all
  and a long list starting with these two products without variants. Tick both. Refuse
  `addSetMenuDishes` once with `set_menu.dish_sold_by_measure` and Anchovies’ ID.
  Once the named alert settles, check both ticks. Before any scroll or click, require
  the Anchovies row wholly inside the body above `.bottom`. The picker’s
  `shadowRoot.elementFromPoint` at the checkbox centre must return that input
  (see `section-add-products.window.test.ts`).
  Untick by pointer and retry. Expect only Coffee with no exclusions on call two, then closure.
  Run `pnpm --filter @waitron/dashboard exec vitest run src/widgets/set-menu-dish-choices.test.ts --maxWorkers=2`.
  Expect the covered row to fail the check at both widths.
- [ ] **Green** — In `set-menu-dish-choices.ts` reuse `MediaQueryController`
  (`packages/ui/src/media-query-controller.ts`) with `DRAWER_BREAKPOINT` from
  `../sidebar-fold.ts` as in `order-detail-dialog.ts`. Keep standard width. Unset height
  only on phones during product selection, from opening through retry. Keep medium
  on desktop and both variant steps.
  Rerun with `src/widgets/set-menu-dishes.test.ts` and
  `src/widgets/section-add-products.window.test.ts` added. Check all three pass.
- [ ] **Look** — In headless Chromium at both Spanish phone sizes, light and dark,
  check before and after refusal. Tap the visible checkbox and retry without filtering,
  bulk selection or reopening. Check the last row, count, full message and both actions.
  Compare desktop and variants. Give lane P the pictures and get its pass **before push**.
  File the watcher’s landing request with this plan and lane P’s report.

```
Land-check:
product: 3-8
tests: 35-75
files:
- docs/superpowers/plans/2026-12-30-a2674-dashboard-phone.md
- docs/superpowers/plans/2026-12-30-a2674-set-menu-refusal.md
- apps/dashboard/src/widgets/set-menu-dish-choices.ts
- apps/dashboard/src/widgets/set-menu-dish-choices.test.ts
```
