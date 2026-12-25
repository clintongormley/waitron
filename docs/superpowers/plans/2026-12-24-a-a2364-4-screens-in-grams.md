# A2364, pull request 4: screens read grams, and the till types them

"The code" is the saved `hardware_unit` (`kg`, `g`, `mg`, `l`, `ml`), which only Waitron's own units have. "Tried" means I changed the code in a throwaway copy of `77a770fb72` on 24 December 2026 and ran the type checker. **No test was run:** the run was refused on this machine, so section 5 comes from reading the tests. Everything else is read.

**What people get:** every staff screen says `Iberian ham 200 g` or `Sea bass 1.25 kg`, and people type `200` or `1250`. The box still stores 0.200 and 1.250 kilograms at the price per kilogram, so no price, sum, VAT, hash or filed record changes, and no table changes.

**It is three pull requests:**
- **4a, reading:** every staff screen. People still type `0.2` beside `kg`, and the row then says `200 g`. Both are true.
- **4b, typing:** the two amount fields on the till and the extras' portion on the Dashboard. No screen says kilograms below one by then.
- **4c, demo names:** 15 weighed dishes lose "(per kg)". It depends on neither, and neither depends on it.

**4a is built on pull request 3's branch and lands after it** (the watcher, 24 December 2026, 20:16). That one brings `readableQuantity` and the typing functions, used here as they are. 4b follows 4a.

## 1. Reuse search

`rg` over `apps`, `packages` and `docs`: `quantityText|dishQuantityText|draftDishText|quantityLabel|unservedDishText`, `formatNameWithQuantity|formatQuantityName|dishLine`, `unitName|unit_name`, `hardwareUnit`, `staffDishUnit|readStaffDishUnits|readStaffUnitNames`, `amountEntry`, `assertQuantityPrecision`, `portion`, `localStorage`, `\.quantity\b` in screens, `per kg|por kg`, `kg` in tests and guides.

| Found | Use |
| --- | --- |
| `readableQuantity`, `typedUnit`, `storedFromTyped`, `typedFromStored` (`packages/shared/src/readable-quantity.ts`, pull request 3) | As they are |
| `apps/till/src/widgets/dish-format.ts`: the words for every amount on the till and kitchen screens | Extended: reads the code. Most screens change only through it |
| `apps/server/src/staff-unit-names.ts`: the unit words the box sends to staff screens | Extended: sends the code beside them |
| `formatNameWithQuantity`, `formatQuantityName`, `quantityLead` (`packages/shared/src/quantity.ts`) | As they are; paper shares them |
| `formatDecimalInput`: the language's decimal sign | As it is |
| `amountEntry` with the till keypad (`till-amount-entry.ts`) | As it is, given another unit |
| `isCountedInEach` (`packages/orders-sales/src/receipt-figures.ts`) | As it is, for Give back |
| `dishThousandths` (`kitchen-overview.ts`): a measured dish counts as one | As it is, for Finish table's heading |
| A screen helper that picks grams or kilograms | None exists |

## 2. Current design and pieces used

**Current design:** [the design](../specs/2026-12-24-a2364-units-that-belong-design.md), sections 3, 4, 5 and 8, and DESIGN.md, "Quantities and weights" and "Number entry". Drawings are in `~/waitron-campaign/receipts/a2364/draw/`.
- The owner approved on 24 December 2026, 13:01, how amounts read ("1.25 kg (Recommended)"), with `till-amount-phone.png` and `till-row-wide.png` on the page.
- At 14:01 he answered "ok" to typing grams for a price per kilogram, and to the guide saying so.
- On 16 December 2026 he chose that the amount follows the dish's name (A2086). Kitchen screens keep it in front.

**The owner has not seen:** any drawing of 1 kg or more, `till-amount-wide.png`, kitchen screens, the options sheet, cancel, move, refund, Pay, Finish table, Fire, "The menu has changed", the bill the till shows a guest, Order details, or the extras form. **The owner sees the built pictures before landing, for 4a and for 4b;** lane P's pass alone is not enough. Both landing requests say so in those words.

| On the screen | Drawn by |
| --- | --- |
| Amount field and keypad | `amountEntry`: `wt-price-input` and `till-numeric-pad` |
| New and sent rows, last added | `basket-dish-row.ts`, `sent-row.ts`, `last-added.ts` |
| Dish sheet and its heading | `sent-dish-sheet.ts`, `draft-row-open.ts`, `wt-dish-facts` |
| Rows to pick: move, split, Pay, refund | `wt-dish-pick-row`, `portion-picker.ts` |
| Extras and their portions | `dish-choice-groups.ts`, `wt-choice-tile`, `wt-count-row` |
| Kitchen cards and the pass | `station-queue.ts`, `pass-board.ts`, `kitchen-board-parts.ts` |
| "The menu has changed" | `basket-refresh-dialog.ts` |
| Order details; extras form | `order-detail-dialog.ts`; `extra-list-form.ts` with `wt-price-input` showing an amount and its unit, no currency |

**New shared pieces:** none drawn.

## 3. What changes

**What each screen says.** The stored amount is the same as today.

| Screen | 0.200 kg | 1.250 kg | 1.000 kg |
| --- | --- | --- | --- |
| Till rows, last added, sheets, Pay, move, cancel, Fire | `Iberian ham 200 g` | `Sea bass 1.25 kg` / `Lubina 1,25 kg` | `Hake 1 kg` |
| Kitchen, pass, Make now | `200 g HAM` | `1.25 kg SEA BASS` | `1 kg HAKE` |
| An extra under a dish | `Cheese 200 g`; kitchen `+ 200 g CHEESE` | `Cheese 1.25 kg` | `Cheese 1 kg` |
| Refund; unserved dishes named when a bill is printed or a credit cancelled | `Iberian ham 200 g` (today `× 0.2`) | `Sea bass 1.25 kg` | `Hake 1 kg` (today `Hake`) |
| "The menu has changed" | `Iberian ham 200 g` (today no amount) | `Sea bass 1.25 kg` | `Hake 1 kg` |
| The bill the till shows a guest, the amount after the dish | `Iberian ham 200 g` (today `0.2 Iberian ham`) | `Sea bass 1.25 kg` | `Hake 1 kg` (today `1 Hake`) |
| Find a bill's window for an unpaid online order | `Ham 200 g`, extra `Cheese 50 g` (today `Ham × 0.2`, `Cheese × 0.05`) | `Sea bass 1.25 kg` | `Hake 1 kg` (today `Hake`) |
| Order details | `Iberian ham 200 g` | `Sea bass 1.25 kg` | `Hake 1 kg` |
| Amount field, typed or opened again (4b) | `200` with `g` | `1250` with `g` | `1000` with `g` |

Prices keep their unit: `€90.00 / kg`. A venue's own unit, even one it named "kg", has no code and reads as today.

### 4a, reading

**The till's words**, `dish-format.ts`:

```ts
export interface DishUnit {
  unitName?: Record<string, string> | null;
  hardwareUnit?: HardwareUnit | null;
}
export function quantityText(quantity: string, dish?: DishUnit): string;
export function dishQuantityText(name: string, quantity: string, dish?: DishUnit): string;
export function draftUnit(product: Pick<TillProduct, "unit" | "pricingUnit">): DishUnit;
```

Callers pass the whole line, `dishQuantityText(line.name, line.quantity, line)`, so the code cannot be left behind. The unit beside a price (`sentUnitText`, `dishUnitPrice`) does not change.

**The type checker does not catch a caller that still passes `line.unitName`** (tried): it accepts the words as an object with neither field, and the amount loses its unit. Task 2 ends with a search for them. Those a plain replace missed: `till-table-order-sent-view.ts:170`, `counter-floor-row.ts:44`, `floor-job-list.ts:190`, `cancel-sheet.ts:340,348`, `late-send-dialog.ts:252`, `items-paid.ts:117`.

**Files that copy a line field by field** and must copy the code: in `state/`, `bill-payment.ts:473`, `table-set-menu-bill.ts:29,220,267`, `items-paid.ts:11,60`, `bill-windows.ts:62`, `portion-groups.ts:236`; in `widgets/`, `items-pay.ts:37`, `basket-adjustment-actions.ts:155`, `pass-board.ts:322`, `late-send-prompts.ts:69`, `sent-dish-sheet.ts:124`. The cancel sheet takes `unit: DishUnit` in place of `unitName`; `item-cancellation.ts` (994 lines of 1,000) then keeps its length.

**The box**, `staff-unit-names.ts`:

```ts
export interface StaffUnit { unitName: Record<string, string>; hardwareUnit?: HardwareUnit }
export const unitCode: (code: HardwareUnit | null | undefined) => { hardwareUnit?: HardwareUnit };
```

`staffDishUnit`, `draftDishUnits`, `pricedDishUnit` and `readStaffDishUnits` answer a `StaffUnit`, and their users spread it. The code is sent only when there is one. By hand (tried): `working-order-station-queue.ts`, `working-order-pass.ts`, `made-here.ts`, `table-signals.ts`, `dead-ends.ts`, `orders-detail.ts`, `kitchen-notices.ts` in `packages/venue-service`, and `StationNotice` in `packages/module`. `rest-of-order.ts` already sends it (pull request 3).

**Places that need more than that:**
- **Find a bill's window for an unpaid online order.** `collectionPreview` (`collection-view.ts:155`) sends no unit, and writes an extra's amount into its name. For staff, a measured dish, extra or set-menu dish sends its name, amount, unit and code apart (`staffDishUnit`). The till divides an extra's amount by the dish's (`storedExtraLabel`), so send it multiplied by the dish's, with `multiplyDecimal`. Two measured dishes stay two rows: today two of 200 g add up to 0.4. Counted ones, and what the guest reads from the same function, do not change. Lane G edits this function for the guest and still drops the unit here; whoever is second keeps both.
- **Closing without payment** (`close-without-paying.ts:405-425`) compares two readings of the bill with the unit left out. The code must be left out too, or a till is told that the bill changed.
- **Fire's window.** The till rebuilds the box's sentence and compares the two (`till-table-order-service-dialogs.ts:380`, `order-group-reads.ts:165`). If only one side changes, Fire also names dishes already sent. Both will call one new function in `readable-quantity.ts`: `groupSummaryText(rows: { name: string; quantity: string; unit: string; hardwareUnit?: HardwareUnit }[]): string`.
- **Unserved dishes** (`meal-end.ts`) and **refund rows** (`cancelled-lines.ts`, `give-back-read.ts`) send no unit today. They send it, hidden for Each.
- **The guest's bill on the till** (`state/guest-bill.ts`, `widgets/guest-bill.ts`) prints a bare `0.35`, always with a point. It gets the unit, in the bill's language. *Not in the design.* The amount goes after the dish, as on the order screen: `Iberian ham 200 g`, `Croquettes × 2`, and one counted dish or set menu by its name alone. The owner, 25 December 2026, 09:43: "Looks good. But on Aquí tiene su cuenta, i see the quantities are before the dish, unlike everywhere else". There is no amount column; names and discounts start at the row's left edge. `dishQuantityText` takes the bill's language for this.
- **Finish table's heading** adds amounts up, so 0.2 kg is "0.2 dishes". A measured dish counts as one. *Not in the design.*
- **"The menu has changed"** (`menu-refresh.ts`, `refreshBasket` and `partsRepriced`): a measured dish's name carries its amount in the unit it now has, "Ham 2 g". Counted dishes, extras and dishes that cannot stay keep their name alone.
- **Extras' portions** on the options sheet (`extraPortion`): a portion with a code reads `50 g`; others keep today's decimals.
- **Dashboard:** Order details (`order-detail-dialog.ts`), and the menu preview's portion change (`menu-preview-changes.ts`), whose facts come from `menu-document.ts`. The preview's warning about a portion's decimals stays as it is: it cannot appear for Waitron's kilogram or litre, which take three decimals (`packages/menu/src/provisioning.ts:39,56`) that nobody can edit (`updateUnit`, `packages/menu/src/units.ts`), because a portion holds at most three (`packages/menu/src/extra-contract.ts:59`) and the warning needs more than the unit takes (`packages/menu/src/menu-content-warnings.ts:36`).

**Saved orders and offline.**
- A table's unsent dishes are on the box as bare numbers in the price's unit, and a Counter order is in memory. Neither changes, so neither is misread.
- **Make now** is the only amount kept on the device (`make-now-controller.ts`, `localStorage`). Its check of saved entries must accept the code. An entry saved before the update has none and says `0.2 kg`: untidy, true.
- If a product's price moves from per kilogram to per gram, a saved `2` is 2 g, as today. The window above now says so.

### 4b, typing

**One check of the typed text,** beside `storedFromTyped` in `packages/shared/src/readable-quantity.ts`. The till and the Dashboard's extras form use it here, and lane G's phone field can later:

```ts
/** Digits only, and over 0: what a person may type in `typedUnit` of any of Waitron's units. */
export function isTypedAmount(typed: string): boolean;
```

New `apps/till/src/state/typed-amount.ts`, used by both till fields, and calling that check:

```ts
/** The amount to store, in the price's unit; null when the text is not an amount this dish takes. */
export function storedAmount(typed: string, product: TillProduct): string | null;
/** What the field shows for a stored amount. */
export function typedAmount(stored: string, product: TillProduct): string;
/** The short name beside the field. */
export function typedUnitName(product: TillProduct): string;
```

**The typed text is checked first, then converted.** So `1.250` is refused rather than read as 1.25 or 1250, and pull request 3's functions change in two ways: `storedFromTyped` drops leading zeros, and `typedFromStored` returns text that is no amount as it is.

- **Weighing** (`tender-pay-weighed-dish.ts`): the field shows `g`; Add stores the converted amount.
- **Options sheet** (`modifier-picker.ts`, `modifier-picker-fields.ts`): `editedQuantity` stays in the price's unit, and the typed text is kept beside it. While the text is refused, the price shows as refused does today, and nothing sends the text as kilograms: 12.5 must never become 12.5 kg. The confirm event and its change event stay in the price's unit. **A sent dish priced per kilogram or litre keeps its amount read-only** (`till-table-order-sent-dishes.ts:939`), so the lowest amount allowed never meets a converted amount and is not touched. `modifier-picker.ts` has 957 lines of 1,000, so the logic goes in the new file.
- **Extras form** (`extra-list-form.ts`), with `editedFromTyped`, which the options sheet also uses, and the typing functions: the Portion field shows `50` with `g`. An extra's price is for its portion, so beside a Portion it shows no unit, `€4.20`; a product sold as Each keeps `ea` (lane P's report on 4b, change 1). The draft keeps the stored portion. If the typed amount equals the saved one, keep the saved text: `0.05` against `0.050` would otherwise ask about unsaved changes.

**One new sentence** (`line.amount_whole` on the till, `extras.portion_whole` on the Dashboard), for a dish or portion whose typed unit has no decimals. `line.quantity_invalid` stays for a venue's own unit with decimals.

| Language | Sentence |
| --- | --- |
| English | The amount must be a whole number over 0. |
| Spanish | La cantidad debe ser un número entero mayor que 0. |
| Catalan, Valencian | La quantitat ha de ser un nombre enter superior a 0. |
| Galician | A cantidade debe ser un número enteiro maior que 0. |
| Basque (till only) | Kantitateak 0 baino handiagoa den zenbaki osoa izan behar du. |

English and Spanish are the design's. The others are built from sentences already in the same files; neither word list has these words, so the Basque and Galician go to the usual language read.

**An unsent dish's extras show their weight** (lane P's report on 4a, check 5): `Manchego 200 g · Cabrales 100 g`, the portion times its count for one dish, as the row reads once sent. Before, it read `Manchego · Cabrales × 2`. `orderExtraLabel` (`dish-format.ts`) now passes the portion from the dish's offered lists to `sentExtraText`, which writes a sent row's extras.
- **The amount is for one dish,** never multiplied by how many dishes the row has or by a weighed dish's own weight. The box divides a sent extra's amount by the dish's the same way (`order-group-reads.ts`).
- **Reads this way:** the order row, the basket's full row, the heading over matching dishes, the selection box's label, Move, Last added, a saved dish's sheet, the options sheet when it can only be read, a colleague's unsent order, the copy kept when an order moves to another department, and the extras named when a kitchen has closed.
- **Reads as before:** an extra sold as Each, `Bread × 2`, and an extra no list offers any more, whose portion the till does not know. "The menu has changed" and the set menu's bill name extras without a count.
- **A sent dish in the Counter's basket** reads the amount it was sent with, not today's portion.

### 4c, demo names

In `packages/country-es/src/demo/menu.ts`, 15 weighed dishes lose "(per kg)" from their customer-facing name in five languages. The guest's menu already prints `/kg` after the price.

**Not changed by any of the three:** Best sellers, the adjustments report and the daily report, which print bare numbers (design, section 5).

## 4. Tasks

Run `pnpm --filter <package> exec vitest run <files> --maxWorkers=2 --reporter=default`, one at a time, and read the `Tests` count. See each new check fail as described first. How an amount turns into grams is tested once, by pull request 3; a test here proves only that the code arrives.

### 4a

**Task 1. The box sends the code. It can start at once:** it needs nothing from pull request 3 and no other task here. Files: "The box" above, closing without payment, `collection-view.ts` and `find-bill-types.ts`.
- `@waitron/server`, `src/collection-view.test.ts`: the preview of an order with two 0.2 kg dishes, one with a 0.05 kg extra, answers two rows, each amount with its unit and code, and no amount in a name. Set the weights on the saved lines, so the check does not depend on what a guest may order.
- `@waitron/server`: `src/staff-unit-names.test.ts`: a dish in Waitron's kilograms, with an extra, answers `hardwareUnit: "kg"` in the order preview, sent rows, pass, station queue with "elsewhere", tab lines and floor signals; a venue's own unit named "kg" answers none.
- `src/made-here.test.ts`, `src/dead-ends.test.ts` and `src/orders-list.test.ts` (a filed line): the same, one case each.
- `src/close-without-paying-api.test.ts`, beside "shows the saved measure without changing confirmation": the code changes and `shown` does not. Fails if the code is not left out.
- `@waitron/venue-service`, `src/kitchen-notices.test.ts:480`: the notice answers the code.

**Task 2. The till's words.** Files: `dish-format.ts`, its callers, the copies listed above, and the types in `apps/till/src/api` (`find-bill-types.ts` included).
- `@waitron/till`: `src/widgets/dish-format.test.ts`: each exported function says `500 g` for 0.5 with a code and `0.5 kg` without; `sentUnitText` still says `kg`.
- One check each that the code survives the copy, in the existing files: `src/state/bill-payment.test.ts`, `src/state/table-set-menu-bill.test.ts`, `src/widgets/items-paid.test.ts`, `src/widgets/pass-board.dishes.test.ts`, `src/widgets/late-send-dialog.test.ts`, `src/widgets/cancel-sheet.test.ts`, `src/widgets/portion-picker.test.ts`, `src/till-app-floor-job-list.test.ts`.
- Finish with `rg -n -U '(dishQuantityText|quantityText)\([^;]*unitName' apps/till/src -g '!*.test.ts'`: no caller may be left.

**Task 3. Kitchen screens and Make now.** Files: `station-queue.ts`, `pass-board.ts`, `also-on-this-order.ts`, `queue-crossrefs.ts`, `kitchen-board-parts.ts`, `make-now.ts`, `make-now-controller.ts`.
- `src/widgets/station-queue.test.ts`: a dish, its extra, a notice and another station's dish say grams.
- `src/till-app-boot-and-counter.test.ts:2115`: a kept entry with a code says `250 g Cheese`; one with a code that is no unit is dropped; one without still says `0.25 kg`.

**Task 4. Lists with no unit today.** Files: `meal-end.ts`, `cancelled-lines.ts`, `give-back-read.ts`, `give-back-lines.ts`, `finish-table-dialog.ts`, the two `guest-bill.ts`, and their types.
- `@waitron/server`: `src/meal-end.test.ts` (a weighed unserved dish answers its unit and code); `src/give-back.test.ts` (a weighed line does; one sold in Each has neither).
- `@waitron/till`: `src/widgets/give-back-dialog.test.ts`: `Ham 200 g`. `src/widgets/finish-table-dialog.test.ts`: 0.2 kg and one soup make two dishes. `src/widgets/guest-bill.test.ts`: a Spanish bill on an English till says `Sea bass 1,25 kg`.

**Task 5. Fire, the changed menu and portions.** Files: `readable-quantity.ts`, `order-group-reads.ts`, `till-table-order-service-dialogs.ts`, `menu-refresh.ts`, `dish-choice-groups.ts`.
- `@waitron/server`, `src/order-group-reads.test.ts`: the summary says `Fish 375 g`.
- `@waitron/till`, `src/screens/till-table-order-screen.sent.test.ts`: with one of two weighed dishes sent, Fire names only the other, in grams. Fails if either side is left as it was.
- `src/state/menu-refresh.test.ts`: a saved `2`, now priced per gram, is "ham 2 g". `src/widgets/dish-choice-groups.test.ts`: a portion of 0.050 kg says `50 g`.

**Task 6. Dashboard.**
- `@waitron/dashboard`: `src/widgets/order-detail-dialog.test.ts` and `src/widgets/menu-preview.test.ts`: `350 g`; portion changed "from 50 g to 100 g". `@waitron/menu`, `src/menu-document.test.ts`: the change carries the code.

**Task 7. Words for reading.** Guides in `en`, `es`, `ca`, `ca-ES-valencia`, `gl`: `kitchen-service.md` (English line 23: `250 g Cheese`, still half a kilogram in all) and `table-service.md` (967: `Fish 500 g`; 1934: `Cheese 250 g`; `Fish 1 kg` stays). `design-system.md` (1468, the examples from 2405 to 2453, and 3572), `shared-pieces.md` (261 to 263), `products.md` in `docs/developers` (350), the design's section 8, and the A2364 entry in `docs/backlog.md`.

**Finish.** `scripts/product-file-size.test.ts` at the root (`station-queue.ts` has 991 lines, `item-cancellation.ts` 994, `order-detail-dialog.ts` 980, `close-without-paying.ts` 976). Then `/finish-branch`. **DESIGN.md is lane P's:** the pull request has `Design rule change:` lines for its kilogram examples below one (lines 791-945, 2111, 2816, 3829) and for each place that had no unit. The landing request says: "The owner sees the built pictures before landing."

### 4b

**Task 8. The check and the weighing field.** Files: `readable-quantity.ts`, `typed-amount.ts`, `tender-pay-weighed-dish.ts`, the till's words in six languages.
- `@waitron/shared`, `src/readable-quantity.test.ts`: `isTypedAmount` takes `200` and refuses `0`, `000`, empty, `12.5`, `1.250`, `1,250` and `-5`.
- `@waitron/till`, `src/state/typed-amount.test.ts`: `1250` for kilograms gives 1.25 and `12.5` gives null; a venue's own unit with and without decimals.
- `src/widgets/tender-pay-weighed-dish.test.ts`: `1250` at 10.00 rings 1.25 for €12.50; `200.` is refused with the new sentence.

**Task 9. The options sheet.** Files: `modifier-picker.ts`, `modifier-picker-fields.ts`.
- `src/widgets/modifier-picker.quantity.test.ts`: 1.25 kg opens as `1250` with `g`; `200` confirms 0.2 and the price follows; `12.5` never confirms and the change event does not say 12.5; typing `1250` again leaves nothing to save.
- No check for a sent dish: `sent-change.test.ts:703` and `:988` already hold its amount read-only, and must pass unchanged.

**Task 10. The extras form.** File: `extra-list-form.ts`, the Dashboard's words in five languages.
- `src/widgets/extra-list-form.test.ts`: a saved 0.050 shows `50` with `g`; typing `75` submits 0.075 and the inherited price follows; `12.5` shows the new sentence; a venue's own unit is as today.
- `src/widgets/extra-list-form.save-state.test.ts`: `75` then `50` again leaves nothing to save.

**Task 11. Words for typing.** The five guides: `products.md`, Units section and line 95 ("Type grams for a price per kilogram, and millilitres for a price per litre: 1250 for 1.25 kg. The price stays per kilogram."); `modifiers.md` (portions are typed the same way); `table-service.md:928-934`. The design's section 8, the backlog entry deleted, and a `Design rule change:` line for "Number entry". Then `/finish-branch`. The landing request says: "The owner sees the built pictures before landing."

### 4c

**Task 12. Demo names.** Files: `menu.ts` and its three fixtures. It can start at any time.
- `@waitron/country-es`, `src/demo/data.test.ts`; `@waitron/server`, `scripts/demo-seed/seed-names.test.ts`, `scripts/demo-seed/seed.madrid-baseline.test.ts` and `src/demo-seed.db.test.ts`. The two `madrid-before-move` files are the old capture and stay. Then `/finish-branch`.

### Pictures, for lane P and then the owner

At 390 and 1280, light and dark, in English and Spanish, plus one Galician picture of each new sentence:
- **4a:** one table with 200 g ham, **1.25 kg sea bass**, exactly 1 kg hake and a dish with a 200 g extra: rows, a sent dish's sheet, Pay, move, cancel, refund, Fire, Finish table, the guest's bill. An unpaid online order in Find a bill. The same order on a station, on the pass and in Order details. "The menu has changed" with "Ham 2 g". An extra's `50 g` portion.
- **4b:** weighing with `1250` typed, and the row it makes (**1.25 kg**); the options sheet opened on it; the refusal; the extras form with `50`.

Check that `1.25 kg` stays whole after the name on the guest's bill at 390 and 320.

## 5. Checks that change on purpose

Found by reading, so the list may be short of a few. After tasks 1 and 2, run the test files that name a unit (`rg -l 'unitName|hardwareUnit|pricingUnit' -g '*.test.ts'` in each package) and add any new line here with its before and after; a check on money that fails is a fault, not a line for this list. Paths are in `apps/till/src` unless they say otherwise. None covers VAT, permissions or filing.

**4a**

| Where | Before | After |
| --- | --- | --- |
| `apps/server/src/till-api.allergy-move.test.ts:516-528` | two extras with `unitName` only | and `hardwareUnit: "kg"` |
| `state/order-line.test.ts:128,137` | `0.32 kg`, `0.005 kg` | `320 g`, `5 g` (`2 kg` and `1.5 kg` stay) |
| `widgets/row-text.test.ts:153,154` | passes the words alone | passes `{ unitName }`; same text |
| `widgets/basket.test.ts:210,230,239,315` | `0.32 kg` | `320 g` |
| the same file, `:240,316` | the row says `kg` | the row does not say `kg` |
| `widgets/set-menu-bill-view.test.ts:71` | `Sea bass 0.5 kg` | `Sea bass 500 g` |
| `widgets/cancel-sheet.test.ts:296` | sets `unitName` on the sheet | sets `unit: { unitName }`; same text |
| `widgets/draft-row.test.ts:358` | `Ham 0.375 kg` | `Ham 375 g` |
| `widgets/last-added.test.ts:97,172,186,187` | `0.375 kg`, `0.5 kg`, `0,5 kg` | `375 g`, `500 g` |
| `widgets/modifier-picker.panel.test.ts:264,265,505` | `0.35 kg`, `0,35 kg` | `350 g` |
| `widgets/modifier-picker.quantity.test.ts:49,50` | `0.35 kg`, `0,35 kg` | `350 g` |
| `widgets/modifier-picker.test.ts`, the second portion check | `0.050 kg` | `50 g`. The first keeps `0.050 staff-kg`, on a unit without a code |
| `screens/till-table-order-screen.drafting.test.ts:145,149` | `Ham 0.25 kg` | `Ham 250 g` |
| `screens/till-table-order-screen.last-added-refresh.test.ts:75` | types `0.375`; `0.375 kg`, `0,375 kg` | types `1.375`; `1.375 kg`, `1,375 kg` |
| `screens/till-table-order-screen.new-order-quantities.test.ts:53,54` | 0.375 sold; `0.375 kg`, `0,375 kg` | 1.375 sold; `1.375 kg`, `1,375 kg` |
| `screens/till-table-order-screen.open-row.test.ts:475` | `0.25 kg` | `250 g` |
| `screens/till-table-order-screen.move-dishes.test.ts:347` | `Cheese 0.25 kg` | `Cheese 250 g` |
| `state/menu-refresh.test.ts:704,714,727,735` | `burger` | `burger 2 kg` |
| `widgets/guest-bill.test.ts:158,288,303` | `3 Beef burger` | `Beef burger × 3` (the owner, 25 December 2026, 09:43); same prices |
| the same file, `:279` | `1 Daily menu €14.00`, `1 Beef burger +€2.00` | `Daily menu €14.00`, `Beef burger +€2.00` |
| the same file, the case on a long name's room | the name starts where the amount column ends | every name and discount starts at the row's left edge, at 390 and 320; the price stays clear |
| `till-app-menu-refresh.test.ts:700` | `Lemonade €3.00 each → €3.00/kg` | `Lemonade 1 kg €3.00 each → €3.00/kg` |

Where a language case would lose its decimal sign, keep one with 1.375 kg.

These gain a case or a field and keep their meaning: `apps/server/src/orders-list.test.ts:160` (the measured bill line now has a code; the filed invoice's test keeps a line without one), `made-here.test.ts`, `dead-ends.test.ts` and `close-without-paying-api.test.ts` beside it, `packages/venue-service/src/kitchen-notices.test.ts`, and `apps/dashboard/src/widgets/order-detail-dialog.test.ts` (three labels become four). On the till: `state/portion-groups.test.ts` (the code is part of what keeps two portions apart), `widgets/dish-format.test.ts` (each amount's parts also say whether the unit is Waitron's own), `widgets/late-send-dialog.test.ts` and its `a11y` file (the unused `soldInEach` is gone, and Steak has no unit) and `widgets/cancel-sheet.test.ts` (`0.45` without a unit reads `How many: 0.45`).

**4b**

| Where | Before | After |
| --- | --- | --- |
| `widgets/tender-pay-weighed-dish.test.ts:91` | types `2.` kg, total 20.00 | the same check and total on a venue's own unit. **Covers a total** |
| the same file, `:76,163,200` | types `0.250`, stores `"0.250"` | types `250`, stores `"0.25"`. **The €7.50 at 219 stays** |
| the same file, `:177` | shows `0,250` | on a venue's own unit |
| `widgets/tender-pay.test.ts:444,456,469,538,1822,1846`, and the ham rows at 1760 and 1778 | types `0.320`, `0.250`, `0.12` | `320`, `250`, `120`; stores `0.32`, `0.25`, `0.12` |
| the same file, `:513,518` | asks for `kg` | asks for `g` |
| the same file, `:2577` | types `0.25` | types `250` |
| the same file, `:2594` | `line.quantity_invalid` | the new sentence |
| the same file, `:599-608` | `0.1234`, `line.quantity_invalid` | `12.5`, the new sentence, and a name that says so. `tender-pay-weighed-dish.test.ts` has the old check, `1.2345` in a venue's own unit |
| `widgets/basket.line-details.test.ts:969,972,976,1003` | `kg`; `0.300`; `line.quantity_invalid` | `g`; `300`, stored `0.3`; the new sentence |
| `widgets/menu-browser.test.ts:2460` | `0.5` | `500`, still stored `0.5` |
| the same file, `:4606,4621,4649,4659` | types `0.25` | types `250` |
| `widgets/tender-pay.unsaved.test.ts:46` | a unit with the code `kg` | a venue's own unit |
| `screens/till-counter-screen.menu.test.ts:637`, `screens/till-table-order-screen.wide.test.ts:2457` | `0.250` | `250` |
| `screens/till-counter-screen.layout.test.ts:578,582`, `screens/till-counter-screen.wide.test.ts:296,300` | types and stores `0.350` | types `350`, stores `0.35` |
| `screens/till-table-order-screen.line-detail.test.ts`, the trimmed weight in Options | a unit with the code `kg` | a venue's own unit with three decimals; still `0.35` |
| `screens/till-table-order-screen.menu-sheet.test.ts:1144,1159` | `0.25` | `250` |
| `screens/till-table-order-screen.drafting.test.ts:136,138,144` | `kg`; `0.250` | `g`; `250`, stored `0.25` |
| the same file, `:186` | `line.quantity_invalid` | the new sentence, on a venue's own millilitres (decision 4) |
| `screens/till-table-order-screen.last-added-refresh.test.ts:54` | `1.375` | `1375`, still stored `1.375` |

The Dashboard's Portion field becomes a `wt-price-input`, so its unit is drawn inside it. In `apps/dashboard/src/widgets`, these checks change only the element they name:

| Where | Before | After |
| --- | --- | --- |
| `extra-list-form.test.ts`, "keeps the quantity, portion and price fields clear of one another" | finds the portion as `wt-input`, the price as the row's only `wt-price-input` | finds each as `wt-price-input`, by its name |
| the same file, "shows a saved unit-sold item's portion as a plain 1" | no `wt-input` in the Portion cell | no `wt-price-input` there |
| the same file and `extra-list-form.a11y.test.ts` | the Portion field's type is `wt-input` | `wt-price-input` |

An extra's price shows no unit beside a Portion. In `extra-list-form.test.ts`:

| Check | Before | After |
| --- | --- | --- |
| "types a portion of a product priced per kilogram in grams, and saves kilograms" | the price's unit is `kg` | it is empty |
| "shows each price with its own product's unit…", now "shows each portion with its own product's unit… and no unit beside its price" | the prices' units are `kg` and `su` | they are empty, and the portions' units are `kg` and `su` |
| "reads a unit in the dashboard language before the configured default" | reads `kg` and `su` on the prices | reads them on the portions |
| "reads a product with no unit as sold by the each, as the product editor does" | the kilogram product's price says `kg` | it is empty. The other two prices do not change |
| "adds and reopens a measured variant under its staff name" | the price's unit is `kg` | it is empty |
| "shows the staff abbreviation on an extras item's price…", now "…portion…" | `st` on the price | `st` on the portion, and none on the price |
| "keeps an Extras price, its unit and its error readable on a phone in English and Spanish" | the gram product's price says `g`, and the unit fits | that price has no unit; the unit that must fit is the Each product's, `su` or `ud` |
| "puts the unit beside the amount on a phone and a wide screen" | measured on the kilogram product's price | measured on the Each product's price |

Without a unit, a phone drew the € over the price's first digit. `extra-list-form-phone.styles.ts` now lets that amount fill its box, and a new check measures the gap at 1280, 390 and 340.

The Dashboard's extras tests use a kilogram without a code, so their amounts do not change. No existing check changes for the unsent extras' weight; `widgets/unsent-extras.test.ts` is new. Thirteen till test files and `apps/till/test/dish-options.ts` give their counted extras the real id of Each instead of a made-up one, and check the same words.

**4c**

| Where | Before | After |
| --- | --- | --- |
| `packages/country-es/src/demo/data.test.ts:265,274,283,284,287,288` | names with "(per kg)" or "(por kg)" | without; and in `plain-names.json` and both `plain-name-changes` files |

## 6. Decisions the design left open

1. **Three pull requests:** reading, typing, demo names (the design says to split above 500 lines).
2. **Our order stays with lane G** (the watcher, 24 December 2026, 20:16). The design lists it in both pull requests, but it is a guest's phone screen and lane G has already written it on its branch. Both branches also change `stored-order-lines.ts`: lane G sends the code to guests only, this one to staff; whoever is second keeps both.
3. **`1.250` typed for grams is refused,** never read as 1.25 or 1250.
4. **The new sentence is used for every typed unit without decimals,** a venue's own included.
5. **The Dashboard's Portion field uses the same sentence:** "fits this product's unit" would puzzle someone typing grams for a product priced per kilogram.
6. **"The menu has changed" adds the amount to measured dishes only;** a counted dish's row does not change.
7. **The guest's bill on the till and Finish table's count are fixed here:** both show a bare amount, found by search. The owner put the bill's amounts after the dishes on 25 December 2026, 09:43.
8. **An unsent extra in a venue's own counted unit reads with that unit's short name,** its portion times its count, `Bread 6 pc` for two picks of 3, as the box writes it once sent. Only an extra sold as Each reads as a count.

## 7. Size

The prototype of tasks 1, 2 and part of 5 added about 210 lines of product code; the rest is estimated. No file matches the landing gate's list of fiscal files.

The files are named one by one from reading. If a run shows another test that must change, add it to the list, and its before and after to section 5, before asking to land.

### Pull request 4a: staff screens read grams

Land-check:
product: 450-690
tests: 650-1150
files:
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/widgets/menu-preview-changes.ts
- apps/dashboard/src/widgets/menu-preview.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/server/src/cancelled-lines.ts
- apps/server/src/close-without-paying-api.test.ts
- apps/server/src/close-without-paying.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/collection-view.ts
- apps/server/src/dead-ends.test.ts
- apps/server/src/dead-ends.ts
- apps/server/src/department-transfer-api.ts
- apps/server/src/find-bill-types.ts
- apps/server/src/finish-party-service.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back.test.ts
- apps/server/src/guide/*/kitchen-service.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/line-cancel-api.ts
- apps/server/src/made-here.test.ts
- apps/server/src/made-here.ts
- apps/server/src/meal-end.test.ts
- apps/server/src/meal-end.ts
- apps/server/src/order-group-reads.test.ts
- apps/server/src/order-group-reads.ts
- apps/server/src/order-preview.ts
- apps/server/src/orders-detail.ts
- apps/server/src/orders-list.test.ts
- apps/server/src/party-allergy.ts
- apps/server/src/staff-unit-names.test.ts
- apps/server/src/staff-unit-names.ts
- apps/server/src/stored-order-lines.ts
- apps/server/src/table-signals.ts
- apps/server/src/testing/order-venue.ts
- apps/server/src/till-api.allergy-move.test.ts
- apps/server/src/till-draft-routes.ts
- apps/server/src/working-order-pass.ts
- apps/server/src/working-order-station-queue.ts
- apps/till/src/api/close-without-paying-types.ts
- apps/till/src/api/department-transfers-api.ts
- apps/till/src/api/drafts-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/finish-table-types.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/api/kitchen-api.ts
- apps/till/src/api/line-cancel-types.ts
- apps/till/src/api/made-here-types.ts
- apps/till/src/api/orders-api.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/api/station-queue-types.ts
- apps/till/src/screens/floor-job-list.ts
- apps/till/src/screens/item-cancellation.ts
- apps/till/src/screens/sent-selecting.ts
- apps/till/src/screens/till-table-order-screen.drafting.test.ts
- apps/till/src/screens/till-table-order-screen.last-added-refresh.test.ts
- apps/till/src/screens/till-table-order-screen.move-dishes.test.ts
- apps/till/src/screens/till-table-order-screen.new-order-quantities.test.ts
- apps/till/src/screens/till-table-order-screen.open-row.test.ts
- apps/till/src/screens/till-table-order-screen.sent.test.ts
- apps/till/src/screens/till-table-order-sent-view.ts
- apps/till/src/screens/till-table-order-service-dialogs.ts
- apps/till/src/state/bill-payment.test.ts
- apps/till/src/state/bill-payment.ts
- apps/till/src/state/bill-windows.ts
- apps/till/src/state/guest-bill.test.ts
- apps/till/src/state/guest-bill.ts
- apps/till/src/state/items-paid.ts
- apps/till/src/state/make-now-controller.ts
- apps/till/src/state/menu-refresh.test.ts
- apps/till/src/state/menu-refresh.ts
- apps/till/src/state/order-line.test.ts
- apps/till/src/state/order-line.ts
- apps/till/src/state/portion-groups.test.ts
- apps/till/src/state/portion-groups.ts
- apps/till/src/state/table-set-menu-bill.test.ts
- apps/till/src/state/table-set-menu-bill.ts
- apps/till/src/till-app-boot-and-counter.test.ts
- apps/till/src/till-app-floor-job-list.test.ts
- apps/till/src/till-app-menu-refresh.test.ts
- apps/till/src/widgets/basket-adjustment-actions.ts
- apps/till/src/widgets/basket.test.ts
- apps/till/src/widgets/basket.unsent-more-sheet.test.ts
- apps/till/src/widgets/cancel-sheet-view.ts
- apps/till/src/widgets/cancel-sheet.test.ts
- apps/till/src/widgets/cancel-sheet.ts
- apps/till/src/widgets/close-without-paying-screen.ts
- apps/till/src/widgets/copied-bill-dialog.test.ts
- apps/till/src/widgets/copied-bill-dialog.ts
- apps/till/src/widgets/counter-floor-row.ts
- apps/till/src/widgets/dead-ends-section.ts
- apps/till/src/widgets/department-transfers.ts
- apps/till/src/widgets/dish-choice-groups.test.ts
- apps/till/src/widgets/dish-choice-groups.ts
- apps/till/src/widgets/dish-format.test.ts
- apps/till/src/widgets/dish-format.ts
- apps/till/src/widgets/draft-row.test.ts
- apps/till/src/widgets/finish-table-dialog.test.ts
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-lines.ts
- apps/till/src/widgets/guest-bill.test.ts
- apps/till/src/widgets/guest-bill.ts
- apps/till/src/widgets/items-paid.test.ts
- apps/till/src/widgets/items-paid.ts
- apps/till/src/widgets/items-pay.ts
- apps/till/src/widgets/kitchen-board-parts.ts
- apps/till/src/widgets/last-added.test.ts
- apps/till/src/widgets/late-send-dialog.a11y.test.ts
- apps/till/src/widgets/late-send-dialog.test.ts
- apps/till/src/widgets/late-send-dialog.ts
- apps/till/src/widgets/late-send-prompts.ts
- apps/till/src/widgets/modifier-picker.panel.test.ts
- apps/till/src/widgets/modifier-picker.quantity.test.ts
- apps/till/src/widgets/modifier-picker.test.ts
- apps/till/src/widgets/order-preview.ts
- apps/till/src/widgets/party-allergy-steps.ts
- apps/till/src/widgets/pass-board.dishes.test.ts
- apps/till/src/widgets/pass-board.ts
- apps/till/src/widgets/portion-picker.test.ts
- apps/till/src/widgets/portion-picker.ts
- apps/till/src/widgets/row-text.test.ts
- apps/till/src/widgets/row-text.ts
- apps/till/src/widgets/sent-dish-sheet.ts
- apps/till/src/widgets/set-menu-bill-view.test.ts
- apps/till/src/widgets/set-menu-bill-view.ts
- apps/till/src/widgets/station-queue.test.ts
- apps/till/src/widgets/station-queue.ts
- docs/backlog.md
- docs/developers/design-system.md
- docs/developers/products.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-24-a-a2364-4-screens-in-grams.md
- docs/superpowers/specs/2026-12-24-a2364-units-that-belong-design.md
- packages/menu/src/menu-document.test.ts
- packages/menu/src/menu-document.ts
- packages/module/src/module.ts
- packages/module/src/party-allergy.ts
- packages/shared/src/index.ts
- packages/shared/src/menu-document/menu-document-types.ts
- packages/shared/src/readable-quantity.test.ts
- packages/shared/src/readable-quantity.ts
- packages/shared/src/table-signals.ts
- packages/venue-service/src/kitchen-notices.test.ts
- packages/venue-service/src/kitchen-notices.ts

### Pull request 4b: people type grams

Land-check:
product: 280-330
tests: 910-1000
files:
- apps/dashboard/src/api/catalog-api.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/product-dialogs-gl.ts
- apps/dashboard/src/i18n/strings/product-dialogs.ts
- apps/dashboard/src/widgets/extra-list-form-phone.styles.ts
- apps/dashboard/src/widgets/extra-list-form.a11y.test.ts
- apps/dashboard/src/widgets/extra-list-form.save-state.test.ts
- apps/dashboard/src/widgets/extra-list-form.test.ts
- apps/dashboard/src/widgets/extra-list-form.ts
- apps/server/src/guide/*/modifiers.md
- apps/server/src/guide/*/products.md
- apps/server/src/guide/*/table-service.md
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order-eu.ts
- apps/till/src/i18n/strings/order-gl.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/menu-filter.test.ts
- apps/till/src/screens/till-counter-cleanup.look.test.ts
- apps/till/src/screens/till-counter-screen.layout.test.ts
- apps/till/src/screens/till-counter-screen.menu.test.ts
- apps/till/src/screens/till-counter-screen.wide.test.ts
- apps/till/src/screens/till-table-order-lines.ts
- apps/till/src/screens/till-table-order-screen.drafting.test.ts
- apps/till/src/screens/till-table-order-screen.last-added-refresh.test.ts
- apps/till/src/screens/till-table-order-screen.line-detail.test.ts
- apps/till/src/screens/till-table-order-screen.menu-sheet.test.ts
- apps/till/src/screens/till-table-order-screen.wide.test.ts
- apps/till/src/state/typed-amount.test.ts
- apps/till/src/state/typed-amount.ts
- apps/till/src/widgets/basket-adjustment-actions.ts
- apps/till/src/widgets/basket-dish-row.ts
- apps/till/src/widgets/basket-recorded-lines.ts
- apps/till/src/widgets/basket.line-details.atomic.test.ts
- apps/till/src/widgets/basket.line-details.look.test.ts
- apps/till/src/widgets/basket.line-details.test.ts
- apps/till/src/widgets/basket.ts
- apps/till/src/widgets/basket.unsaved.test.ts
- apps/till/src/widgets/basket.unsent-more-sheet.test.ts
- apps/till/src/widgets/department-transfers.ts
- apps/till/src/widgets/dish-choice-groups.test.ts
- apps/till/src/widgets/dish-format.ts
- apps/till/src/widgets/dish-options-recorded.ts
- apps/till/src/widgets/draft-portions.ts
- apps/till/src/widgets/draft-row.a11y.test.ts
- apps/till/src/widgets/draft-row.test.ts
- apps/till/src/widgets/draft-row.ts
- apps/till/src/widgets/last-added.ts
- apps/till/src/widgets/late-send-prompts.ts
- apps/till/src/widgets/menu-browser.test.ts
- apps/till/src/widgets/menu-index.ts
- apps/till/src/widgets/modifier-picker-fields.ts
- apps/till/src/widgets/modifier-picker.allergens.test.ts
- apps/till/src/widgets/modifier-picker.panel.test.ts
- apps/till/src/widgets/modifier-picker.quantity.test.ts
- apps/till/src/widgets/modifier-picker.ts
- apps/till/src/widgets/modifier-picker.unsaved.test.ts
- apps/till/src/widgets/tender-pay-weighed-dish.test.ts
- apps/till/src/widgets/tender-pay-weighed-dish.ts
- apps/till/src/widgets/tender-pay.test.ts
- apps/till/src/widgets/tender-pay.unsaved.test.ts
- apps/till/src/widgets/unsent-extras.test.ts
- apps/till/test/dish-options.ts
- docs/backlog.md
- docs/developers/design-system.md
- docs/developers/products.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-24-a-a2364-4-screens-in-grams.md
- docs/superpowers/specs/2026-12-24-a2364-units-that-belong-design.md
- packages/shared/src/index.ts
- packages/shared/src/menu-document/product-types.ts
- packages/shared/src/money.ts
- packages/shared/src/readable-quantity.test.ts
- packages/shared/src/readable-quantity.ts

### Pull request 4c: demo names without "(per kg)"

Land-check:
product: 70-90
tests: 60-130
files:
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- docs/backlog/setup.md
- docs/superpowers/plans/2026-12-24-a-a2364-4-screens-in-grams.md
- docs/superpowers/specs/2026-12-24-a2364-units-that-belong-design.md
- packages/country-es/src/demo/data.test.ts
- packages/country-es/src/demo/menu.ts
- packages/country-es/test-fixtures/demo/plain-names.json
- packages/country-es/test-fixtures/demo/weighed-dish-names.json
