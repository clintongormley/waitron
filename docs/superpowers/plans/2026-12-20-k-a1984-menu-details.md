# A1984 · Lane K · Menu details

## Reuse search

Search in `apps/till/src` · `rg 'billRequestRow|checkColumnRowStyles|orderBillSheet|tablePartyActionStyles'`

- Order (`screens/table-party-menu.ts`) and Floor (`widgets/table-details-sheet.ts`) share `billRequestRow`. Extend it once. Dashboard’s `menu-online-save.ts` sets `--wt-switch-track-width` alone, which leaves the thumb flush with the edge.
- Keep `screens/check-column-rows.ts` for alignment. Move to uses it too, so size only the bill picker. Drop the shared comment’s fixed 20 px claim.
- `screens/{counter-bill-actions,counter-paid-order}.ts` share `billActionRow`. Editable orders already include the leading icon rule in `widgets/basket-styles.ts`. Reuse it for paid orders.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Owner approved 9 Dec 2026. [A1984 §§3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), b2 frames 4–6 and b6 frame 14, supersede `till/i` and `j`. Frame 5 also covers Floor.
- [Counter §4.4](../specs/2026-12-09-counter-on-the-new-order-column-design.md), c3 frame 5, same approval date. Use b2’s measurements from `order.html:123–135`.

## Pieces used

- `screens/order-bill-sheet.ts` keeps the sheet and actions. `widgets/table-party-actions.ts` supplies the rows and icons.
- `packages/ui/src/components/wt-{row-actions,step-sheet,menu-row,icon,switch}.ts` draw the sheet, rows, symbols and switch. Keep labels, amounts and alert wording unchanged.

## One PR · [Menu details only](../../backlog/till.md#a1984-a-quieter-order-screen-on-the-phone)

From `packages/ui` or `apps/till`, run `pnpm exec vitest run --reporter=default` with each test filename below. Watch the measurements fail first, then rerun to pass.

- [ ] **Bill requested** · `wt-switch.test.ts` “Menu switch keeps a 3 px inset on and off” checks the 44 × 26 px track, 20 px thumb, 44 px tap target and unchanged default. Add opt-in `size="menu"` in `wt-switch.ts` with token arithmetic (24 + 4/2 high, 16 + 4 thumb, half the difference inset). Keep the field-line grey. Show it in the UI demo. In `billRequestRow` alone use that size and reserve the empty arrow column with 48 px end padding. Extend “shows the saved request state” in `till-table-order-screen.parties.test.ts` to check placement alongside the single request.
- [ ] **Bill picker** · `till-table-order-screen.bill-switcher.test.ts` “Tick, timer and New bill plus scale together” measures the open sheet at 22 × 22 px and 44 × 44 with doubled text. Update “paints a named, divided sheet” from 20 to 22 px and its label start from 50 to 52, keeping the 10 px gap. The ask covers icon sizes, so retain that spacing instead of moving the label to the drawing’s 58 px. In `table-bill-controls.ts` use `--wt-font-size-xl` on direct row icons and remove the tick stretch and shift.
- [ ] **Full invoice** · In `till-app-counter-payment-window.test.ts`, extend “opens a paid %s order read-only” to check the 22 px square leading icon before opening the invoice. Include `tablePartyActionStyles` in `till-counter-screen-styles.ts`.

Keep Press buzz (till settings) and Dashboard’s online card unchanged. Neither is a bill or table action in b2. Flag the two switch sizes, the field-line grey and the picker gap to lane P. Check Floor by picture since Order exercises the same row.

Document the switch in both catalogues. Remove only the Menu details bullet. Leave Send, Floor counts, §8.3 and invoice behaviour alone. Include `Design rule change:` in the PR. Compare both Counter paths, Order and Floor at 390 and 1180 px in English and Spanish, light and dark. File the landing request with lane P’s current-head pass.

```
Land-check:
product: 18-36
tests: 35-70
files:
- packages/ui/demo/main.ts
- apps/till/src/screens/check-column-rows.ts
- packages/ui/src/components/wt-switch.ts
- packages/ui/src/components/wt-switch.test.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/screens/table-bill-controls.ts
- apps/till/src/screens/till-counter-screen-styles.ts
- apps/till/src/screens/till-table-order-screen.parties.test.ts
- apps/till/src/screens/till-table-order-screen.bill-switcher.test.ts
- apps/till/src/till-app-counter-payment-window.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog/till.md
```
