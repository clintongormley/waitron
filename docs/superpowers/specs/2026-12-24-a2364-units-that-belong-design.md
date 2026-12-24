# Units that belong together: a price per kilogram, an amount in grams

Status: draft for the owner, 24 December 2026. Nothing is built. Item A2364; A2356 (guests order by
weight) waits for it.

Drawings (never committed): `~/waitron-campaign/receipts/a2364/draw/`, named here by file. They are
the running screens of 24 December with the change drawn on them. Where one differs from a shared
component or DESIGN.md, the component wins.

## 1. Why

**Owner, 24 December 2026, 10:36**, on ordering 200 g of ham at 90.00/kg: "At the moment, we have
units, and we can have grams and we can have kilograms, but there's no relationship between them. But
it is normal to say 10 euros per kilogram and then price it in grams. So I think that means we need to
rework how our units work".

Today a product has one unit, used for its price and its amount. Ham at 90.00/kg is typed `0.2` and
reads `0.2 kg` everywhere (tried on the demo till). No code converts one unit to another.

**What people can do afterwards:** staff and guests type `200`, everybody reads `200 g`, and the price
still says €90.00/kg.

## 2. Reuse search

Searched `packages` and `apps` for `priceQuantity`, `hardwareUnit`, `takesExtras`, `quantityText`,
`quantityForDisplay`, `dishQuantityText`, `formatQuantityName`, `kilo|gram|1000` and unit conversion.

| Found | Used? |
| --- | --- |
| `units` rows seeded by Waitron, with `seed_key`, `hardware_unit`, `measure` (`packages/menu/src/provisioning.ts`) | Extended: the code in `hardware_unit` becomes what says "this is a kilogram" |
| `price_quantity` on order and sale lines, with `grossOf(price, amount, priceQuantity)` (`packages/shared/src/money.ts`) | Not used: see section 4 |
| `quantityText`, `dishQuantityText`, `formatNameWithQuantity`, `formatQuantityName` | Used as they are; the conversion goes in front of them |
| `wt-price-input` with a unit, `amountEntry` and the keypad (`apps/till/src/widgets/till-amount-entry.ts`) | Used as they are, given `g` |
| `wt-segmented-control`, the pick-one bar (DESIGN.md, two to four options) | Used for "Amounts in" |
| Lane G's phone window for a dish by weight (A2356, `guest.png`) | Used as drawn |

**Current design:** the Units page and form, approved 28 November 2026
(`2026-11-28-units-screen-design.md`); the product window, the till's weight entry and the receipt as
built on `main`; amounts after a name, 16 December 2026 (DESIGN.md, Quantities and weights).
**New shared pieces:** none.

## 3. The rules

1. **Waitron knows five units:** kilogram and gram; litre, centilitre and millilitre, and what each is
   worth. Nobody types a conversion, and a venue cannot edit or delete them. Their short forms are the
   same in every language. Milligram goes (nothing is sold by it); centilitre is new.
2. **A unit a venue makes itself is counted** (portion, bottle, tray). It belongs to no other unit and
   works as today, decimals included. The switch **Sold by weight or volume** goes: only Waitron's own
   units are weight or volume.
3. **A product priced by weight or volume also has "Amounts in":** the unit people type and read.

   | Price per | Amounts in | Starts as |
   | --- | --- | --- |
   | kg | g, kg | g |
   | l | ml, cl, l | ml |
   | cl | ml, cl | cl |
   | g, ml | the same; the choice is not shown | |

   Whole numbers for g and ml. One decimal for cl. Three for kg and l.
4. **One rule for showing an amount, everywhere:** the amount is in the product's "Amounts in" unit, and
   a price is per its price unit. `200 g`, `€90.00/kg`. It never switches by size: 1,250 g of a product
   in grams reads `1250 g`. A venue selling whole fish chooses kg.
5. **The total of many sales is in the price's unit** (12.4 kg of ham sold).

## 4. How 200 g at €90.00/kg is stored and added up

**As today: 0.200, in kilograms, at 90.00.** The amount is a whole number of thousandths, so one gram is
the smallest step and turning 200 into 0.200 loses nothing. 0.200 × 90.00 = 18.00, rounded once, half
up, on the line. Typing `200` in grams and `0.2` in kilograms store the same number, so they give the
same cents. **No sum, invoice total, or record sent to the tax agency changes.** No fingerprint or
record builder is touched: no quantity or unit was found in either.

Beside the amount the line saves two short codes, the price's unit and the unit to show (`kg`, `g`). An
old order keeps reading as it did when the product changes.

**Why not store 200 and a price per 1,000?** The columns exist, and the sums agree: 160,000 cases (eight
prices, 1 g to 20 kg) gave no difference. But it fails badly wherever a place is missed:

- Several places take a price for more than one unit to mean "sold in packs". The receipt drops the
  price per kilogram (tried), and by reading `receipt-figures.ts:287` a full invoice would print 2,000 g
  as `2`.
- The Dashboard's Order details multiplies price by amount with no divisor
  (`order-detail-dialog.ts:81`): €18,000 of ham.
- Others take "no decimals" to mean "countable dishes", so 200 g becomes 200 dishes
  (`bill-discounts.ts:52`, `line-cancel.ts:262`).
- A saved, unsent order holds a bare number, so 0.2 would change meaning when the product changes.

Stored in kilograms, a missed place says `0.2 kg`, which is still true.

## 5. The screens

- **Product window** (`draw-product-wide.png`, `draw-product-phone.png`). Under **Price per kg**, a
  pick-one bar **Amounts in** with `g` and `kg`, 12 px below the price as every field in that group,
  shown only when there is a choice. Changing the price's unit sets it to the table's start.
  A variant follows its product.
- **Units page** (`units.png`). The **Weight or volume** column goes. Waitron's five units stay in the
  list so that their products can be found and moved; their row opens **Products sold in Kilogram**,
  their ⋮ holds only **Products**, and Decimal places is empty. **Add unit** makes a counted unit and
  loses the weight or volume switch.
- **Till** (`till-amount-wide.png`, `till-amount-phone.png`, `till-row-wide.png`). The same field and
  keypad, with `g`. The row reads `Iberian ham 200 g`. A decimal point in grams gets the refusal it
  gets today in a unit without decimals.
- **Kitchen screens and paper:** `200 g Iberian ham`, in today's place and size.
- **Receipt** (`receipt.png`): `Iberian ham 200 g`, with `€90.00 / kg` under it. **One fault fixed on
  the way:** today that price is printed only when the sum comes out in whole cents. 235 g at €89.00/kg
  prints no price per kilogram (tried); at that price only weights in tens of grams do. It will print for
  every weighed dish charged at that price.
- **Full invoice and A4:** `200 g` in the amount column. The price before tax is per kilogram, and the
  invoice says so: `81,82 €/kg`.
- **Guest's phone** (`guest.png`, lane G): `€90.00/kg`, and a field in grams. A liquid's field is in its
  own unit.
- **Orders, Our order, bag slip, cancel, refund, move, reports:** the rule in 3.4 and 3.5.
- **Extras with a portion:** typed and shown in the product's "Amounts in" unit (`50 g`), stored as now.

Words, English and Spanish: Amounts in / Cantidades en. Centilitre / Centilitro. Catalan, Valencian,
Galician and Basque in the plan.

## 6. What the law asks

Read at boe.es on 24 December 2026.

- **Weighed in front of the customer** (a deli counter): Real Decreto 3423/2000 (BOE-A-2000-24118), article
  3.4: «Respecto de los productos vendidos a granel, deberá indicarse únicamente el precio por unidad de
  medida.» Article 2.b names that unit: «un kilogramo, un litro, un metro, un metro cuadrado o un metro
  cúbico del producto o una unidad de producto». Annex II allows 100 g only for a few goods, such as food
  supplements.
- **A dish served in a restaurant:** article 1.2.a leaves out «Los productos suministrados con ocasión de
  una prestación de servicios». That this covers a restaurant's dish is our reading. The consumer code
  (RDL 1/2007, article 20.1.c) asks for «la base de cálculo que permita al consumidor o usuario comprobar
  el precio»: `€90.00/kg` gives it.
- **Receipt:** a simplified invoice need not state amount or unit price (RD 1619/2012, article 7.1). A
  full invoice must include «el precio unitario sin Impuesto» (article 6.1.f).

Weighing on a separate, approved scale and typing the figure is still adviser question S17.

**Other tills, from their own guides.** Lightspeed Restaurant (K-Series) sells in grams with the price
per 100 g or 1,000 g, the same idea as here. Loyverse has staff type 2.8 for 2.8 kg. Toast shows an error
when the scale's unit differs from the item's. Square's guide describes no conversion.

## 7. Not in this work

- **A price per 100 g** (`€9.00/100 g`, seen on seafood menus). The counter rule above does not list it
  for ordinary food, and it needs the divisor of section 4.
- **Length** (pizza by the metre). A venue can make its own unit "Metre", with decimals.
- **Reading a scale.** Nothing reads one today. The saved codes are what it would need.
- **Stock, recipes and amounts on purchases:** none exist today.
- **Best sellers mixing units:** it ranks kilograms against portions today and still will.

## 8. The pull requests, each leaving `main` working

The choice appears last, so no screen says grams before every screen can.

1. **The units and the saved codes.** The five units and one conversion function in `packages/shared`;
   `units`, products, order lines and sale lines carry the codes; every product starts as today, so
   nobody sees a change. Database shape changes: a venue reset. Sale lines are involved, so the owner
   lands it.
2. **Staff read it.** Till rows, table, kitchen screens and paper, cancel, move, Orders.
3. **Paper and invoices**, with the price per kilogram fault. The owner lands it.
4. **The choice.** "Amounts in", the Units page, typing in grams on the till, extras' portions, the demo
   and the guides in every language.
5. **Guests:** lane G's A2356 reads the code with the menu, sends kilograms as it already does.

Each gets its own plan with a `Land-check:` block once the owner has answered.

## 9. For the owner

1. **The whole idea and the drawings.** Anything priced per kilogram starts in grams, for staff and
   guests, on screens and on paper.
2. **No price per 100 g for now** (recommended).
3. **The receipt always shows the price per kilogram of a weighed dish** (recommended).
