# A1913 · Shared quantity labels on sent Table rows

## Reuse search

- `rg -n 'perDishOptionQuantity|readStaffUnitNames' apps/server/src` found the Station queue's
  count and amount projection and the existing current-orders lookup for staff unit names. Use
  the same shared calculation and add measured extras to that lookup.
- `rg -n 'kitchenExtraLabel|sentRowPortionKey|dishFacts\(' apps/till/src` found the kitchen label,
  the sent-row fold and the More sheet's shared facts. Use those pieces in their existing roles.

Show `2 × Lime` and `0.25 kg Cheese` per dish on sent Table rows and their More sheet, including
folded and unfolded rows and another bill’s held dish. The owner wrote `"2 x Croqueta" and this
should be a shared component used everywhere` on 7 Dec at 12:18
(`desk/done/20261207-1148-p-a1906-quantity-times.md`, quoted in Lane E’s queue). The watcher named
sent rows on 12 Dec at 00:20 and said to start if independent on 13 Dec at 11:59 (`questions.md`).
The watcher cleared this plan on 13 Dec at 14:11 and confirmed that the folded row and More sheet
show extras per dish. At 14:15 the watcher relayed the owner’s rule to fold only identical dishes,
including extras and options. The sent rows use their existing `sentRowPortionKey`, which compares
the saved dish and extra lines and their option answers. The watcher’s 14:42 approval adds the
per-dish amount and saved unit to that key. Test that equal numeric extras in kg and lb stay on
separate rows, and matching units still fold. Items Pay, recorded details, the bill-lines fallback, the unsent More sheet
and paper stay in A1913’s remaining work. #5910 handles the pending draft-row wording separately.

**Current design**

- Keep the layout of A1984 b1/1–3, b3/11–12 and b6/13, approved 9 Dec 2026. Use [Current drawings](../../../DESIGN.md#current-drawings),
  [A1984 §§2, 4 and 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), its More sheet
  board b4/7–9 (also 9 Dec), and
  [Quantities and weights](../../../DESIGN.md#quantities-and-weights).

**Pieces used** (till paths start at `apps/till/src/`)

- `widgets/sent-row.ts` uses `row-text.ts` for folded, unfolded and held companion rows.
  `widgets/sent-dish-sheet.ts` uses `wt-dish-facts` for the sheet header. Both use `kitchenExtraLabel`
  in `widgets/dish-format.ts`, which calls the shared quantity formatter.

**Build and check**

1. Change assertions first. In `apps/server/src/current-orders.test.ts` use `groupedGroup` in the
   stored family amounts case and assert one parent with `quantity: "2.000"`. An extra saved as four
   units reads `perDish: 2`. A measured child saved as `2.000 kg` with a priced portion of `1.000 kg`
   reads `amount: "1.000"` and its saved unit. Keep the stored-amount,
   prices and unchanged bill snapshot assertions. In `widgets/sent-orders.test.ts`, pin `2 × Lime`
   on the held companion without bill lines, a bare single extra, and `0.25 kg Salsa 0.5, × suave` /
   `0,25 kg Salsa 0.5, × suave` on a
   measured extra of a counted dish. Keep the fractional dish and Serve checks with no extra on the
   fractional dish. In `screens/till-table-order-screen.{current-orders,sent-portions}.test.ts`,
   check the new labels and their totals. Keep the folded two-line case with two Limes per line.
   Also use one stored two-dish line with four Limes and assert `2 × Lime` on the row, the unfolded
   portions and the More sheet. Keep the price, service state and action assertions. Run both commands and
   see the missing per-dish fields and old labels fail, then rerun after step 2.

   ```sh
   pnpm --filter @waitron/server exec vitest run src/current-orders.test.ts -t 'reads stored family amounts'
   pnpm --filter @waitron/till exec vitest run src/widgets/sent-orders.test.ts src/screens/till-table-order-screen.{current-orders,sent-portions}.test.ts --reporter=default
   ```

2. Add the Station queue’s display fields to `CurrentOrderExtra` in `apps/server/src/order-group-reads.ts`
   and `CurrentOrderRow.extras` in `apps/till/src/api/kitchen-api.ts`. The current-orders response
   reaches held companions without relying on their bill lines. Add `soldInEach` to the existing
   lines select beside `unitName`. A measured
   child has `unitName != null && !soldInEach`. Include its ID in the existing `readStaffUnitNames`
   call and use those words or the saved unit. Calculate its `amount` by dividing the stored child
   amount by the stored dish amount at `QUANTITY_SCALE`. For a count use `perDishOptionQuantity`.
   Preserve the existing stored `quantity` and price fields for their other readers. Feed the
   projected fields into `kitchenExtraLabel` from `sent-row.ts` and `sent-dish-sheet.ts`. Require the
   box’s projection to carry either `perDish` or `amount` with `unitName`. The sheet’s
   shared `dishFacts` retains its existing label path for unsent inputs without those fields.

3. Use the row tests to catch a return to the old helper. Run the existing literal-join guard with
   `pnpm exec vitest run scripts/shared-quantity-names.test.ts`. Keep its allowance for the sheet and
   Pay helper. If #5910 has landed, its literal suffix checks also miss calls to that helper.
   The changes meet in `shared-pieces.md`, `design-system.md` and the backlog. Document the sent use,
   and remove sent rows from #5910’s backlog entry if present. EN/ES modifiers and table-service
   guide steps still apply.

Compare before and after for Lane P at 390 and 1180 px, EN/ES, light and dark. Show the row and its
sheet with a counted and a measured extra. Keep the captures outside Git. Put `Design rule change:`
in the PR so Lane P can update the sent-row exception in DESIGN.md. Estimate production +30–50/−8
lines, tests +40–65/−12 lines.
