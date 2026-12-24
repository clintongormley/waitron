# A2364, pull request 3: paper and invoices

"The code" is the saved `hardware_unit` (`kg`, `g`, `mg`, `l`, `ml`), which only Waitron's own units have. "Tried" means I ran it on 24 December 2026 on a prototype of tasks 1 to 3 in a throwaway worktree of `4f41a64dea`, since removed. "Read" means I only read the code.

**What people get:** every printed amount reads `200 g` or `1.25 kg`, and a receipt gives the price per kilogram of every weighed dish. No price, sum, VAT, hash or filed record changes, and no table changes. Two saved texts do: the lines kept for a reopened bill (`bill_reopenings.printed_lines`) gain the unit code, and a cancelled extra's notice saves `150 g HAM`.

**Cleared by the watcher, 24 December 2026, 19:47,** with four edits, which are in. At 19:44 it allowed the six printed-text checks at lines 4069-4071 and 4162-4164 of `till-api.fiscal-sale-paths.test.ts` to change (section 5), and nothing else in that file: the filed-row and hash checks stay as they are.
## 1. Reuse search
`rg` over `packages`, `apps`, `docs`: `quantityText|quantityForDisplay|quantityLead|formatNameWithQuantity|formatQuantityName`, `unitName|unit_name`, `hardwareUnit`, `extraLabel\(|ticketName\(`, `emitItem\(|\.qty`, `esc\(\)`, `perUnit`, `ticketLinesFrom|receiptLines\(`, `\bkg\b` in tests and guides.

| Found | Use |
| --- | --- |
| Something that turns kilograms into grams | None exists. One new function |
| `quantityForDisplay` (`packages/orders-sales/src/receipt-lines.ts`): the language's decimal sign, no zeros at the end | As is, after the new function |
| `formatNameWithQuantity`, `quantityLead`, `columnText` | As is. Screens share the first two, so neither may change |
| `quantityText` (`packages/orders-sales/src/receipt-figures.ts`): the amount on every receipt and invoice | Extended: reads the code |
| `emitItem`, `extraLabel` (`kitchen-ticket.ts`, `kitchen-ticket-items.ts`): every kitchen ticket, slip and reprint, and the bag slip | Extended the same way |
| `grossOf` (`packages/shared/src/money.ts`): price times amount, rounded as a line is | As is, for the price fault |
| `multiplyDecimal`, `compareDecimal` | As is, so nothing is rounded |
| The till's own `quantityText` (`dish-format.ts`) | Not touched: screens are pull request 4 |
## 2. Current design and pieces used
**Current design:** [the design](../specs/2026-12-24-a2364-units-that-belong-design.md), sections 3, 4, 5 and 8. The owner approved how amounts read on 24 December 2026, 13:01 ("1.25 kg (Recommended)"), and was shown `~/waitron-campaign/receipts/a2364/draw/receipt.png`. The A4 page: [layout design](../specs/2026-11-22-a4-invoice-layout-design.md), approved 22 November 2026. He has not seen the kitchen paper or the full invoice with the new amounts.

| On the paper | Drawn by |
| --- | --- |
| Receipt dish, extra, price under it | `apps/server/src/receipt-document.ts` |
| Full invoice on the roll | the same, and `packages/orders-sales/src/receipt-table.ts` |
| A4, PDF and the emailed copy | `apps/server/src/invoice-layout.ts` |
| Kitchen ticket, HOLD, cancelled, changed and moved slips, "Also on this order" | `apps/server/src/kitchen-ticket.ts` |
| Bag slip | `apps/server/src/order-number-slip.ts`, through `emitItem` |

**New shared pieces:** none drawn; one function.
## 3. What changes
**The function**, in `packages/shared/src/readable-quantity.ts`, exported from the package:

```ts
export interface ReadableQuantity { quantity: string; unit: HardwareUnit | null }
export function readableQuantity(
  quantity: string,
  unit: HardwareUnit | null | undefined,
): ReadableQuantity;
```

It takes and gives a plain decimal (`"1.25"`); the caller adds the language's decimal sign, so paper, till and phone can all use it. A line with no code comes back unchanged with `unit: null`, and the caller prints that unit's saved short name as today.

| Stored | English | Spanish and the other four |
| --- | --- | --- |
| 0.200 kg; 200 g | `200 g` | `200 g` |
| 0.999 kg | `999 g` | `999 g` |
| 1.000 kg; 1000 g | `1 kg` | `1 kg` |
| 1.005 kg | `1.005 kg` | `1,005 kg` |
| 1.250 kg; 1250 g | `1.25 kg` | `1,25 kg` |
| 1234.500 kg | `1234.5 kg` | `1234,5 kg` |
| 0.950 l / 1.500 l; 1500 ml | `950 ml` / `1.5 l` | `950 ml` / `1,5 l` |
| −0.350 kg, on a credit | `-350 g` | `-350 g` |
| 1500 mg | `1500 mg` | `1500 mg` |

All tried in the six languages.

**Typing is in the same file,** on the same table of units, because lane G needs it now; no screen calls it in this pull request:

```ts
export function typedUnit(unit: HardwareUnit): HardwareUnit; // kg → g, l → ml, others themselves
export function storedFromTyped(typed: string, unit: HardwareUnit): string; // "200", "kg" → "0.2"
export function typedFromStored(stored: string, unit: HardwareUnit): string; // "1.25", "kg" → "1250"
```

Typing never switches to kilograms: `1.25` kg opens again as `1250`.

**Where the code has to travel.** The field is optional, so the compiler does not notice a place that forgets it. Each arrow below has a test in section 4.
- Sale row or order line → `ReceiptSource` → `TillSaleLine.hardwareUnit` (`receipt-lines.ts`), filled in `transaction-receipt.ts` and `invoice-document.ts`. Reprints, corrected receipts and the lines kept for a reopened bill all go through these types.
- Order line → `KitchenTicketItem.hardwareUnit`, in `kitchen-ticket-items.ts`, `kitchen-ticket-corrections.ts`, `rest-of-order.ts` with `kitchen-ticket-plan.ts`, and `collection-release.ts`.
- **Convert only when printing.** `atFiredQuantity` replaces a ticket item's amount with one still in kilograms. If the item already said `g`, 0.5 kg would print as `0.5 g`.

**The price under a dish** (`receipt-facts.ts`): printed when `grossOf(price, amount)` is the printed amount. A dish with a code also prints it at exactly one. The unit after it is the saved code, never the unit the amount reads in: 200 g at 90.00 says `€90.00 / kg`. Corrections still print none. A discounted dish prints its list price above the discount. Tried: 235 g at 89.00, exactly 1 kg, 10% off 200 g, and a dish charged a shared amount (prints none).

**Full invoice:** a new `priceUnit` on `FiledFigureRow`, set when the line has a code and its price is for one unit. An extra priced per portion keeps its count and plain price.

**The roll's price column takes `81,82/kg`:** no spaces and no €, because the column's other prices have none and width is short. Tried on 80 mm:

```
    Uds Concepto            Precio Importe
  200 g Jamón ibérico de  81,82/kg   16,36
        bellota
1,25 kg Lubina            36,36/kg   45,45
```

On 58 mm the name takes one line and its figures the next, which is what the table already does when its columns run out of room.

**Screens until pull request 4.** They keep saying `0.2 kg`, which is true. One exception: when an extra is cancelled, the kitchen screen's notice repeats the words saved for the slip, so it says `150 g HAM` at once. Another, found in review: the till's picture of a receipt (`till-receipt-preview.ts`) is drawn from the same document as the paper, so it reads `200 g` and `90,00 € / kg` at once. The box's reply after a payment gains the code; the till does not read it.
**Not changed:** the daily report's bare numbers (design, section 5), and lines saved without a code, such as the demo's past sales.
## 4. Tasks
Run `pnpm --filter <package> exec vitest run <file> --maxWorkers=2 --reporter=default`, one at a time. See each new check fail as described, then change the code.
### Task 1. The function
- `@waitron/shared`, new `src/readable-quantity.test.ts`: most of the table above, plus 0, −1 kg and a line with no code. Fails: no such export. Also the three typing functions, both ways, for each unit. This is the only place the choice of unit is tested; later tests check one amount each. `shared` has a mutation floor, so keep both sides of 1000 for each pair.
### Task 2. Receipts and invoices
Files: `receipt-lines.ts`, `receipt-figures.ts`, `receipt-facts.ts` in `packages/orders-sales/src`; `transaction-receipt.ts`, `invoice-document.ts`, `receipt-document.ts`, `invoice-layout.ts` in `apps/server/src`.
- `@waitron/orders-sales`, `src/receipt-facts.test.ts`: 0.235 kg at 89.00 for 20.92, and 1 kg, give `{ price, unitName: "kg" }` (fails: none). One of a venue's own unit, and an amount that is not price times amount, give none; the existing credited-portion case covers a correction. A filed weighed row has `priceUnit: "kg"`; an extra priced per 0.350 kg has none.
- `@waitron/server`, `src/receipt-ticket.test.ts`: a full invoice's weighed row prints `200 g` and `81,82/kg` on both widths (fails: `0,2 kg`, `81,82`). On a receipt, a weighed dish with its own discount prints its price per kilogram above the discount, and one given back prints `-350 g` with no price.
- `src/invoice-layout.widths.test.ts`: `1081.82` per kg stays on one line in the five languages the file lists (tried in four: at most 62 of 64 points).
- `src/kept-bill-lines.test.ts`: a reopened bill's corrected receipt carries a weighed dish's amount and its unit code.
- The changed checks of section 5 for these files. `till-api.fiscal-sale-paths.test.ts` covers `transaction-receipt.ts` and `invoice-document.ts`: each was broken and it failed.
### Task 3. Kitchen paper and the bag slip
Files: `kitchen-ticket.ts`, `kitchen-ticket-items.ts`, `kitchen-ticket-corrections.ts`, `kitchen-ticket-plan.ts`, `rest-of-order.ts`, `collection-release.ts`, `order-number-slip.ts`, all in `apps/server/src`.
- `src/kitchen-print.fire.test.ts`: "Also on this order" says `500 g` for another station's 0.5 kg (fails: `0.5 kg`).
- `src/kitchen-print.test.ts:217` (section 5) is the check that amounts are converted only when printing: its CANCELLED slip must say `500 g`. Prove it by converting in `buildTicketItems` instead and seeing it fail.
- `src/bill-payments-loop.test.ts`, beside "prints one bag slip…": a released order with 0.2 kg says `200 g Ham`, and one with half a venue's own tray says `0,5 tray`. Tried: today's slip prints `0.2 × Ham`, with no unit.
- The changed checks of section 5 for the kitchen files.
### Task 4. Words
- **Guide**, `products.md` in `en`, `es`, `ca`, `ca-ES-valencia`, `gl`, where it says a receipt prints `250 ml` (line 96 in English). Say (lane P's wording): "In Waitron's own units it prints grams or millilitres below one kilogram or litre, such as 250 ml, and kilograms or litres from one up, such as 1.25 kg. Below a dish sold in one of Waitron's own units it prints the price per unit, such as €90.00 / kg." The guide does not say that a corrected receipt leaves the price out: staff do nothing about it (`.claude/rules/ui.md`; cut in review). The other guide pages that show `0.25 kg` describe screens: pull request 4.
- `docs/developers/design-system.md` (the paper paragraphs near line 2415) and `shared-pieces.md`: name the function and "convert only when printing". The design's section 8 and `docs/backlog.md`: paper is done. The design's section 5: the roll's column.
- **DESIGN.md is lane P's.** Put `Design rule change:` lines in the pull request for its Quantities and weights section: the kitchen, invoice and receipt examples in kilograms below one, and `81,82/kg` against `81,82 € / kg`.
### Finish
- **Must pass with no edit:** `@waitron/fiscal-verifactu` `src/write-path.e2e.test.ts` (the golden record) and `src/inmutabilidad.test.ts`; `@waitron/core` `src/record-sale.test.ts`. All 113 pass on the prototype.
- `scripts/product-file-size.test.ts` at the root: `kitchen-ticket-corrections.ts`, `kitchen-ticket.ts` and `receipt-facts.ts` are between 845 and 880 lines, limit 1,000. Then `/finish-branch`, with pictures of a receipt, both invoices, a kitchen ticket and a bag slip, one of them with an amount of 1 kg or more. Lane P reads them, and the owner sees them before landing (the watcher, 19:44).
## 5. Checks that change on purpose
Found by running the prototype against all of `orders-sales` and 111 server test files (5,743 tests, 15 failures) picked for naming a unit, a receipt, an invoice or a kitchen ticket. I then rewrote the function's arithmetic and ran only `orders-sales` and the table again. The rest of the server suite was not run.

| Where | Before | After |
| --- | --- | --- |
| `packages/orders-sales/src/receipt-facts.test.ts:520` | 0.333 kg at 5.00 for 1.67: no price | `5.00`, `kg` |
| `receipt-document.test.ts:691` | 0.01 kg at 6.60 for 0.07: no price | `6,60 € / kg` |
| `receipt-ticket.test.ts:4259` | 0.333 kg at 24.00 for 7.99: no price | `24,00 € / kg`; the test now charges 7.98, which prints none |
| `receipt-document.test.ts:1928` | `4,00 €/ud` on A4 | `4,00 € / ud` |
| `invoice-layout.test.ts:934` | `20,00 €/kg` on A4 | `20,00 € / kg` |
| `till-api.fiscal-sale-paths.test.ts:4069-4071` | `0,35 kg`, `0.35 kg`; A4 price empty | `350 g`; A4 price `24,90 € / kg` |
| `till-api.fiscal-sale-paths.test.ts:4162-4164` | `0,35 kg`, `0.35 kg` | `350 g` |
| `kitchen-print.extras.test.ts:173,218,222,223` | `0.15 kg HAM`, `0,15 kg HAM` | `150 g HAM`; use 1.5 kg in the language case, to keep testing the decimal sign |
| `kitchen-print.extras.test.ts:622,623` | `0.15 kg CHIPS` | `150 g CHIPS` |
| `kitchen-print.test.ts:174,217` | `0.5 kg Octopus` | `500 g Octopus` |
| `order-group-release.test.ts:770` | `0.375 kg K-HAM` | `375 g K-HAM` |
| `working-order-pricing.test.ts:136,168` | `+0.15 su Ham`, `+0.45 su Ham` | `+150 g Ham`, `+450 g Ham`. Found by CI: its test unit has the code `kg` and the short name `su`, which no real unit can have since pull request 2 |
| `kitchen-delete.integration.test.ts:253` | another station's dish, every field listed | the same, with `hardwareUnit: null`. Found by CI |

Files without a folder are in `apps/server/src`. Two fixtures change and keep their checks. `bill-payments-loop.test.ts`, "routes the dish and extra by pickup period…": its 50 g extra is now saved as 0.05 kg, because saved in grams it passed without the unit code. And `kitchen-print.extras.test.ts:287` gives a unit called `ES-g` the code `g`, which no real unit can have since pull request 2; the code goes.
## 6. Decisions the design left open
1. **Roll invoice price column:** `81,82/kg`.
2. **A4 writes ` / ` everywhere,** receipts included, so A4 receipts and invoices match the roll receipt and the design's `81,82 € / kg`.
3. **The unit printed for a coded line is the code itself.** Waitron's five short forms are the same in every language, so nothing needs looking up.
4. **A venue's own unit** gets the rounding fix too, but at exactly one it still prints no price, and a full invoice's price does not name it.
5. **The bag slip** gains the unit of every dish not sold by the piece, a venue's own unit included, as kitchen paper has it. It prints none today, for any dish. (First planned for Waitron's own units only; changed after lane P's read, 24 December 2026.)
6. **A weighed extra** prints no price per kilogram on a receipt, as today. The design asks for one under a dish.
## 7. Size and who lands it
The prototype added 111 lines of product code. **The owner lands it**, as the design says; `*invoice*` and `*fiscal*` files are on the landing gate's fiscal list.

Land-check:
product: 90-170
tests: 110-330
files:
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/collection-release.ts
- apps/server/src/guide/*/products.md
- apps/server/src/invoice-document*.ts
- apps/server/src/invoice-layout*.ts
- apps/server/src/kept-bill-lines.test.ts
- apps/server/src/kitchen-delete.integration.test.ts
- apps/server/src/kitchen-print*.test.ts
- apps/server/src/kitchen-ticket*.ts
- apps/server/src/order-group-release.test.ts
- apps/server/src/order-number-slip*.ts
- apps/server/src/receipt-document*.ts
- apps/server/src/receipt-ticket.test.ts
- apps/server/src/rest-of-order.ts
- apps/server/src/till-api.fiscal-sale-paths.test.ts
- apps/server/src/transaction-receipt.ts
- apps/server/src/working-order-pricing.test.ts
- docs/backlog.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-24-a-a2364-3-paper-and-invoices.md
- docs/superpowers/specs/2026-12-24-a2364-units-that-belong-design.md
- packages/orders-sales/src/receipt-*.ts
- packages/shared/src/index.ts
- packages/shared/src/readable-quantity*.ts
