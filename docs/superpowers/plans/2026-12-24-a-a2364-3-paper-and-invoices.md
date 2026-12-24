# A2364, pull request 3: paper and invoices

"The code" is the saved `hardware_unit` (`kg`, `g`, `mg`, `l`, `ml`), which only Waitron's own units have. "Tried" means I ran it on 24 December 2026 on a prototype of tasks 1 to 3 in a throwaway worktree of `4f41a64dea`, since removed. "Read" means I only read the code.

**What people get:** every printed amount reads `200 g` or `1.25 kg`, and a receipt gives the price per kilogram of every weighed dish. No price, sum, VAT, hash or filed record changes, and no table changes. Two saved texts do: the lines kept for a reopened bill (`bill_reopenings.printed_lines`) gain the unit code, and a cancelled extra's notice saves `150 g HAM`.

**Cleared by the watcher, 24 December 2026, 19:47,** with four edits, which are in. At 19:44 it allowed the six printed-text checks at lines 4069-4071 and 4162-4164 of `till-api.fiscal-sale-paths.test.ts` to change (section 5), and nothing else in that file: the filed-row and hash checks stay as they are.

**Added after the build, 24 December 2026, 21:25: [section 8](#8-amount-after-the-dish-on-kitchen-paper-and-the-bag-slip-owner-24-dec-2125),** tasks 5 to 7, built after sections 1 to 6. Where they show an amount before a dish on kitchen paper or the bag slip, section 8 replaces them.

| Task | State |
| --- | --- |
| 1 the function, 2 receipts and invoices, 3 kitchen paper and the bag slip, 4 words | built |
| 5 the amount after the dish, 6 the other checks, 7 words, labels and pictures | built |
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

**Screens until pull request 4.** They keep saying `0.2 kg`, which is true. One exception: a cancelled extra's notice is saved already converted, so the kitchen screen says `150 g HAM` at once. The slip has its own wording (section 8). Another, found in review: the till's picture of a receipt (`till-receipt-preview.ts`) is drawn from the same document as the paper, so it reads `200 g` and `90,00 € / kg` at once. The box's reply after a payment gains the code; the till does not read it.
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
- `scripts/product-file-size.test.ts` at the root: `kitchen-ticket-corrections.ts`, `kitchen-ticket.ts` and `receipt-facts.ts` are between 850 and 895 lines, limit 1,000. Then `/finish-branch`, with pictures of a receipt, both invoices, a kitchen ticket and a bag slip, one of them with an amount of 1 kg or more. Lane P reads them, and the owner sees them before landing (the watcher, 19:44).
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
The prototype added 111 lines of product code, and tasks 1 to 4 as built add 164. Section 8 adds about 88 more, and about 875 lines of tests. **The whole pull request adds about 1,170 test lines; the watcher accepted that on 25 December 2026, 00:05.** **The owner lands it**, as the design says; `*invoice*` and `*fiscal*` files are on the landing gate's fiscal list.

## 8. Amount after the dish, on kitchen paper and the bag slip (owner, 24 Dec 21:25)
Owner, verbatim: "the first two show the quantities before the dish, while the others show it after the dish. i think the quantity should be after the dish; then, asked how far: Paper only". The first two were the kitchen ticket and the bag slip. The watcher, 21:25: weights and counts alike, extras too, on every kitchen ticket and slip; one counted dish keeps its count; one pull request if product lines stay near 80. They came to about 66, and the word on HOLD CHANGED adds 22. "Tried" here means I made the change in this worktree, ran the tests, and took it out again.

| Today | After |
| --- | --- |
| `2 × Paella`, `1 × Tortilla`, `200 g Jamón` | `Paella × 2`, `Tortilla × 1`, `Jamón 200 g` |
| `  + 2 × Queso`, `  + 250 g Queso`, `  + Salsa` | `  + Queso × 2`, `  + Queso 250 g`, `  + Salsa` |
| `+2 × Paella`, `-1 × Tortilla`, on HOLD CHANGED | `ADD: Paella × 2`, `CANCEL: Tortilla × 1`; by weight `CANCEL: Jamón 200 g` |
| `2 × Ensalada — Barra`, in "Also on this order" | `Ensalada × 2 — Barra` |
| `  QUITAR: 2 × Queso`; `  > con 2 × Queso de Barra` | `  QUITAR: Queso × 2`; `  > con Queso × 2 de Barra` |

**Reuse.** `formatNameWithQuantity` (`packages/shared/src/quantity.ts:3`) writes this form on receipts and joins the amount to the name's last word with no-break spaces, so the amount never starts a line. It drops a bare 1, so it gains an optional fourth input, `showOne`, which only a dish on kitchen paper sets. `formatQuantityName`, as is, for the kitchen screens' notice. No new drawn piece.

**Every place that prints it,** by following callers (`apps/server/src`):
- `kitchen-ticket.ts:311` `emitItem` draws every dish: tickets, HOLD, FIRE and reprints (`formatKitchenTicket`, 500); cancelled, changed, recalled, station-move and allergy slips (`formatCorrectionSlip`, 682); note changes (738); MOVED slips (840); and the bag slip (`order-number-slip.ts:39`). `kitchen-ticket.ts:562` draws "Also on this order".
- `kitchen-ticket-items.ts:81` `extraLabel` words each extra: under its dish (244), in "with … from …" (227), on the bag slip (`collection-release.ts:162`) and on the slip for an extra taken off (`kitchen-ticket-corrections.ts:537`). A pass release, a reprint and the print queue's preview use the same functions.
- The Dashboard's station editor words two choices as the ticket prints them: "One line: 3 × Burger" and "A line each: 1 × Burger, three times" (`packages/venue-service/src/dashboard/strings.ts:363, 1428, 3039, 3727`; Valencian takes the Catalan).

**Choices the owner did not make; they go to the owner as pictures.**
- **HOLD CHANGED says added or taken off in a word before the name** (lane P's second read of the pictures, 24 Dec 23:26): `ADD: Paella × 2`, `CANCEL: Tortilla × 1`. The first build kept a sign, `Paella × +2`, which came last on a long name, and a dish taken off still printed its extras with a `+`. `CANCEL:` is the word an extra taken off already prints, two characters in; `ADD:` is new in `i18n/kitchen-ticket.ts`: «AÑADIR:», «AFEGIR:» (Valencian inherits it), «ENGADIR:», «GEHITU:». A changed held dish's notice on the kitchen screens keeps its sign.
- **A wrapped name continues four characters in.** At the edge it would look like another dish, and at two like a line without its `+`. Four is where a dish counted 1 to 9 continues today, and where a wrapped extra does. A receipt continues at the edge, but there the price marks each dish. Tried on 58 and 80 mm: `Jamón ibérico de bellota` / `    cortado a cuchillo 200 g`.
- **No-break spaces need no handling:** `prepareText` keeps them, `wrapText` breaks only at plain spaces, and the printed dots are the same as a plain space's (tried, byte for byte).

**What changes, in product lines added:** `quantity.ts` 7 (`showOne`); `kitchen-ticket.ts` 20 (`quantityPrefix` becomes `printedAmount`, which returns the amount and its unit; a small `dishText` writes the line; the comments at 115, 301 and 679 follow); `kitchen-ticket-items.ts` 8 (`extraLabel` takes how to join, amount last unless told otherwise); `kitchen-ticket-corrections.ts` 20 and `working-order-removal.ts` 3 (below); `strings.ts` 8. The word on HOLD CHANGED adds 22 more: 5 for the new word, 10 in `kitchen-ticket.ts`, and 7 comment lines that spoke of `+N` and `-N`.

**The trap: one label is both saved and printed.** `readCancelledExtra` returns two: `label` for the slip, `PICK × 2` or `HAM 150 g`, and `noticeLabel` for the notice the kitchen screens read (`station-queue.ts:554`), still `2 × PICK` or `150 g HAM`.

**What stays:** kitchen screens and the notice; invoice tables and A4; receipts; amounts, merging, and the choice of grams or kilograms; saved bills and filed records.

### Task 5. The change, and the checks of the paper itself
New or changed first, each seen to fail:
- `packages/shared/src/quantity.test.ts`: one with `showOne` gives `Tortilla × 1`; an empty amount still gives the name. `shared` has a mutation floor.
- `kitchen-ticket.test.ts:598, 625, 959, 1453` and `kitchen-ticket.paper.test.ts:141`, the wrapped lines: a dish, another station's dish and a line that starts with `CANCEL:` continue four in, the amount beside the last word. Add a wrapped weight on both widths, and a weight added and taken off on HOLD CHANGED.
- `i18n/kitchen-ticket.test.ts` and `kitchen-ticket.language.test.ts`: the two words in the six kitchen languages, and each printed before a held dish.
- `adjustments-extra-cancel.test.ts:412-415, 435-438`: the slip says `PICK × 2`; the notice line beside it is **not edited**. `kitchen-print.extras.test.ts:160-173`: add the notice's `150 g HAM` beside the slip's `HAM 150 g`. Prove the first by saving `label` in the notice.
- `order-number-slip.test.ts`, `bill-payments-loop.test.ts`: the bag slip's dish, extra, weight and a venue's own unit.

Then the code, then the printed text in the `kitchen-ticket*` and `kitchen-print*` files and `kitchen-language.boundaries.test.ts` (whose call at 247 passes text and needs the two labels).
### Task 6. The other checks that name printed text
All other files of the list below. A script that turns `N × NAME` round inside quoted text did 679 lines and left 68 failing cases in 21 files, all for one of these reasons, or a wrapped line of task 5:
- a filter or pattern that looks for the amount first (`/^\d.* × /`, `endsWith(" × Burger")`, `startsWith("1 × ")`);
- a built name, or `extraLabel`'s no-break spaces;
- the two saved notices above, which must go back.

**Eighteen checks that something is not printed would pass for nothing** if left as they are. Turn each round, and see it fail once with the line present: `collect-at-counter:407`, `kitchen-print.extras:687, 961, 962` (962 becomes `/\+ CRM$/m`), `kitchen-print.portions:271`, `kitchen-print.shared-printers:720`, `kitchen-request.edit:216`, `kitchen-request.release:172, 175`, `order-group-transfer:136`, `split-bill:570`, `unpaid-departure-kitchen:846, 1065`, `waiting-course-copy:2518, 2576, 2581, 2918, 2920`.

**The list, found by running it.** I ran the 528 server test files that mention printing or `×`: 495 cases failed for this change, in 62 files, and one other because this worktree has no Litestream installed. CI runs the rest. In `apps/server/src`, with lines changed where 10 or more: `kitchen-ticket` 116, `move-merge` 84, `waiting-course-copy` 75, `order-group-hold-paper` 55, `kitchen-print.shared-printers` 26, `kitchen-print.extras` 25, `kitchen-request.hold-paper` 24, `kitchen-ticket.paper` 21, `pass-release` 18, `kitchen-print` 17, `order-group-transfer` 14, `kitchen-print.portions` 13, `kitchen-ticket.kitchen-note`, `kitchen-ticket.language` and `order-group-release` 11 each, `adjustments-extra-cancel` 10. The other 46, under 10 each, are in the Land-check. Plus `station-editor.test.ts:786-787` in `packages/venue-service`. The search missed `kitchen-language.look.test.ts:146`.

**Must not change:** `station-queue` tests and every other till test; receipts and invoices, also inside listed files (`order-portions.adjustments:528-623`, `close-without-paying-api:1976`); the group summaries (`order-group-release:78-82`); and the golden record, `inmutabilidad.test.ts` and `record-sale.test.ts` (113 cases, passed with the change in).
### Task 7. Words, labels and pictures
- The station editor's two choices, in the four languages: `One line: Burger × 3`, `A line each: Burger × 1, three times`.
- `docs/developers/design-system.md` 2408-2434 and `shared-pieces.md:262`: kitchen paper and the bag slip use `formatNameWithQuantity`, `printedAmount` replaces `quantityPrefix`, and `quantityLead` is left to a full invoice's rows outside its table. The design's section 5, its line on kitchen paper: a dated pointer here.
- **Guide:** nothing in the five languages shows an amount before a dish on paper. The first sentence of the extras paragraph in each `kitchen-service.md` now says printed kitchen tickets, like the Counter preview, show extras per portion. The `2 × …` sentences in `kitchen-service.md` are about kitchen screens and stay.
- **DESIGN.md is another lane's.** Old and new text is in `~/waitron-campaign/receipts/a2364/pr3-design-rule-change.md`; copy it into the pull request.
- **Pictures** for lane P and the owner, before landing: a kitchen ticket with counts, a single dish, an extra, a weight and a wrapped name; HOLD CHANGED for a dish added, one taken off, one with an extra and a weight; an extra taken off; the bag slip on both widths.

Land-check:
product: 200-270
tests: 950-1200
files:
- apps/server/src/adjustments-apply.test.ts
- apps/server/src/adjustments-extra-cancel.test.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/close-without-paying-api.test.ts
- apps/server/src/collect-at-counter.test.ts
- apps/server/src/collection-release.ts
- apps/server/src/custom-item-kitchen.test.ts
- apps/server/src/custom-item.test.ts
- apps/server/src/finish-party-collect.test.ts
- apps/server/src/finish-party-service.test.ts
- apps/server/src/goes-with.test.ts
- apps/server/src/guide/*/kitchen-service.md
- apps/server/src/guide/*/products.md
- apps/server/src/i18n/kitchen-ticket*.ts
- apps/server/src/invoice-document*.ts
- apps/server/src/invoice-layout*.ts
- apps/server/src/kept-bill-lines.test.ts
- apps/server/src/kitchen-delete.integration.test.ts
- apps/server/src/kitchen-language.boundaries.test.ts
- apps/server/src/kitchen-language.look.test.ts
- apps/server/src/kitchen-print*.test.ts
- apps/server/src/kitchen-request.alerts.test.ts
- apps/server/src/kitchen-request.cancel.test.ts
- apps/server/src/kitchen-request.edit.test.ts
- apps/server/src/kitchen-request.extras.test.ts
- apps/server/src/kitchen-request.hold-paper.test.ts
- apps/server/src/kitchen-request.move.test.ts
- apps/server/src/kitchen-request.release.test.ts
- apps/server/src/kitchen-request.send.test.ts
- apps/server/src/kitchen-request.tab-send.test.ts
- apps/server/src/kitchen-ticket*.ts
- apps/server/src/line-cancel.test.ts
- apps/server/src/line-recall.db.test.ts
- apps/server/src/line-service-projections.test.ts
- apps/server/src/made-here.routes.test.ts
- apps/server/src/move-merge.test.ts
- apps/server/src/order-group-edits.ts
- apps/server/src/order-group-hold-paper*.ts
- apps/server/src/order-group-release.test.ts
- apps/server/src/order-group-submission.ts
- apps/server/src/order-group-transfer.test.ts
- apps/server/src/order-kitchen-note.corrections.test.ts
- apps/server/src/order-number-slip*.ts
- apps/server/src/order-portions.adjustments.test.ts
- apps/server/src/party-arriving-dishes.test.ts
- apps/server/src/party-bill-actions.test.ts
- apps/server/src/party-table-actions.test.ts
- apps/server/src/pass-release.test.ts
- apps/server/src/print-job-reprint.test.ts
- apps/server/src/print-problems.test.ts
- apps/server/src/receipt-document*.ts
- apps/server/src/receipt-ticket.test.ts
- apps/server/src/rest-of-order.ts
- apps/server/src/split-bill.test.ts
- apps/server/src/split-off-extras.cancel.test.ts
- apps/server/src/split-off-extras.edit.test.ts
- apps/server/src/split-off-extras.groups.test.ts
- apps/server/src/tabs.test.ts
- apps/server/src/till-api.fiscal-sale-paths.test.ts
- apps/server/src/till-api.move-dishes.test.ts
- apps/server/src/till-api.service-periods.test.ts
- apps/server/src/transaction-receipt.ts
- apps/server/src/unpaid-departure-kitchen.test.ts
- apps/server/src/waiting-course-copy.test.ts
- apps/server/src/working-order-line-edits.ts
- apps/server/src/working-order-pricing.test.ts
- apps/server/src/working-order-removal.ts
- docs/backlog.md
- docs/backlog/till.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-24-a-a2364-3-paper-and-invoices.md
- docs/superpowers/specs/2026-12-24-a2364-units-that-belong-design.md
- packages/orders-sales/src/receipt-*.ts
- packages/shared/src/index.ts
- packages/shared/src/quantity.test.ts
- packages/shared/src/quantity.ts
- packages/shared/src/readable-quantity*.ts
- packages/venue-service/src/dashboard/station-editor.test.ts
- packages/venue-service/src/dashboard/strings.ts
