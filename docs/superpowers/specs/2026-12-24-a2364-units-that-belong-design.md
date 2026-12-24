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
| `units` rows seeded by Waitron, with `seed_key`, `hardware_unit`, `measure` (`packages/menu/src/provisioning.ts`); order lines already save `hardware_unit` | Extended: that code (`kg`, `g`, `mg`) also covers `l` and `ml`, and says "this is a kilogram" |
| `price_quantity` on order and sale lines, with `grossOf(price, amount, priceQuantity)` (`packages/shared/src/money.ts`) | Not used: see section 4 |
| `quantityText`, `dishQuantityText`, `formatNameWithQuantity`, `formatQuantityName` | Used as they are; the conversion goes in front of them |
| `wt-price-input` with a unit, `amountEntry` and the keypad (`apps/till/src/widgets/till-amount-entry.ts`) | Used as they are, given `g` |
| Lane G's phone window for a dish by weight (A2356, `guest.png`) | Used as drawn |

**Current design:** the Units page and form, approved 28 November 2026
(`2026-11-28-units-screen-design.md`); the product window, the till's weight entry and the receipt as
built on `main`; amounts after a name, 16 December 2026 (DESIGN.md, Quantities and weights).
**New shared pieces:** none.

## 3. The rules

1. **Waitron knows its own units** (kilogram, gram, milligram, litre, millilitre) and what each is worth.
   Nobody types a conversion. Their names, short forms and decimals come from Waitron in every language,
   so a venue cannot edit or delete them.
2. **A price per kilogram is typed and read in grams; a price per litre, in millilitres.** Nothing to
   set. A price per gram or per millilitre is typed and read in that unit, as today.
3. **One rule for showing an amount, everywhere:** `200 g` beside `€90.00/kg`. It never switches by size
   and has no thousands separator in any language: a whole fish reads `1250 g`, a litre of soup `1000 ml`.
   "1.250 g" would be read as one and a quarter.
4. **A unit a venue makes itself** (portion, bottle, tray) belongs to no other unit and works as today,
   its decimals and its **Sold by weight or volume** switch included (owner, 19 October 2026, A821).

**The alternative** is a choice on each product, "Amounts in g or kg" (`alternative/draw-product-wide.png`,
`alternative/draw-product-phone.png`), for a venue that prefers `1.25 kg` of fish. It costs a setting on every such
product, a second saved code on every line, and a control in every language. It can be added later
without changing anything already sold. Recommended: without it.

**A middle way:** typed in grams, read as `950 g` below one kilogram and `1.25 kg` from there up (`950 ml`, `1.25 l`).
Large amounts are easier to read. It needs
no setting and stores the same thing, but what is typed and what is read differ, and one bill can mix both.

## 4. How 200 g at €90.00/kg is stored and added up

**As today: 0.200, in kilograms, at 90.00, with kilograms' three decimals.** The amount is a whole number
of thousandths, so one gram is the smallest step and turning 200 into 0.200 loses nothing. 0.200 × 90.00
= 18.00, rounded once, half up, on the line. Typing `200` in grams and `0.2` in kilograms store the same
number, so they give the same cents. **No sum, invoice total, or record sent to the tax agency
changes.** No quantity or unit was found in that record or its fingerprint.

The line's saved code (`kg`) is what tells a screen to show grams. Sale lines and the kitchen's
cancellation notices do not save it today and gain it.

**Why not store 200 and a price per 1,000?** The columns exist, and the sums agree: 160,000 cases (eight
prices, 1 g to 20 kg) gave no difference. But it fails badly wherever a place is missed:

- Several places take a price for more than one unit to mean "sold in packs". The receipt drops the
  price per kilogram, and a full invoice prints 2,000 g as `2` (both tried).
- Others take "no decimals" to mean "countable dishes" (`bill-discounts.ts:52`, `line-cancel.ts:262`),
  so 200 g becomes 200 dishes.
- A saved, unsent order holds a bare number, so 0.2 would change meaning.

Stored in kilograms, a missed place says `0.2 kg`: untidy, but true.

**Two things found on `main` on the way:**

- **€1.00 off 200 ml at €0.09/ml splits it into two rows of 100 ml. That stays.** Unit prices are whole
  cents, so on one row the discount would come to €0.00 (tried twice). The two rows take exactly €1.00.
- **A saved, unsent order does not know its unit.** If a product's price changes from per kilogram to per
  gram, a saved `2` is read as 2 g at €0.18 (tried). The menu check names the dish and its new total, but
  not the unit. The saved order keeps the code, and a line whose code no longer matches needs its amount
  typed again. A dish that is merely not on offer at that moment keeps its code and is not blocked.

"Is this order line measured?" is already saved as `count_as_portions`, which also covers a venue's own
units.

## 5. The screens

- **Product window:** no change.
- **Units page** (`units.png`). Waitron's own units stay in the list so that their products can be found
  and moved. They carry the grey **Built in** («Integrado») badge that Themes uses (`listNameWithBadge`).
  Their row opens **Products sold in Kilogram** and ends in › (`rowLinkChevron`); a venue's own unit keeps
  its ⋮. Decimal places is empty, the phone row (`units-phone.png`) leaves that part out, and the column's
  filter ignores them. They leave the Translations page, and a configuration import does not change them.
  The help text becomes "Built-in units can't be edited or deleted. Your own units can." («Las unidades
  integradas no se pueden editar ni eliminar. Las tuyas sí.»), and the products window's subtitle only
  "15 products" («15 productos»), or "1 product" («1 producto»).
- **Till** (`till-amount-wide.png`, `till-amount-phone.png`, `till-row-wide.png`). The same field and
  keypad, with `g`. The row reads `Iberian ham 200 g`. In a unit without decimals a
  decimal point is refused with "The amount must be a whole number over 0." («La cantidad debe ser un
  número entero mayor que 0.»). Typing 2 for 2 kg is accepted as 2 g; the row and Pay then show €0.18.
- **Places that show an amount with no unit today** (by reading) get one: the unserved dishes named when
  a bill is printed or a credit cancelled (`dish-format.ts`, `unservedDishText`), Give back's rows
  (`give-back-lines.ts`), and the amount field of the dish options sheet (`modifier-picker-fields.ts`).
- **Kitchen screens and paper**, the cancellation notice included: `200 g Iberian ham`, in today's place
  and size.
- **Receipt** (`receipt.png`): `Iberian ham 200 g`, with `€90.00 / kg` under it. **One fault fixed on the
  way:** today that price is printed only when the sum comes out in whole cents, so 235 g at €89.00/kg
  prints none (tried), and neither does exactly 1 kg. The new rule: a weighed dish prints its recorded
  price when that price times the amount, rounded to the cent, is the amount printed. A corrected receipt
  still prints none, and a dish with its own discount prints the price above the discount's line (both
  tried). #3684 chose the exact match to stop invented prices; the price printed is now the
  recorded one. The test that pins the old rule (`receipt-facts.test.ts`, "weighed and rounded") changes.
- **Full invoice and A4:** `200 g` in the amount column, and the price before tax says what it is per:
  `81,82 € / kg`. The till roll's column prints prices without €; pull request 3's plan says which form it
  takes there.
- **Guest's phone** (`guest.png`, lane G): `€90.00/kg`, and a field in grams.
- **Order details, Our order, bag slip, refund, move:** rule 3.3.
- **Extras with a portion:** typed and shown in grams (`50 g`), stored as now.
- **Best sellers and the adjustments report** print a bare number with no unit today. They stay as they
  are.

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
- **Centilitres and length.** A venue can make its own unit.
- **Reading a scale.** Nothing reads one today. The saved code is what it would need.
- **Stock, recipes and amounts on purchases:** none exist today.
- **Units on Best sellers and the adjustments report.**

## 8. The pull requests, each leaving `main` working

Typing in grams comes last, so nobody types grams while a screen still says kilograms.

1. **The saved code.** The code covers `l` and `ml`; sale lines
   and kitchen notices save it. Nothing looks different. Database shape changes: a venue reset. Sale lines
   are involved, so the owner lands it, after answering question 1 below.
   **1b. Unsent orders save it** (section 4), in the same reset if it is ready.
2. **Waitron's own units are fixed.** Units page, Translations, import, and the guide's Units section.
3. **Paper and invoices** read grams through one conversion in `packages/shared`, with the price per kilogram fault. The owner lands it.
4. **Every screen reads grams and the till types them:** till, kitchen screens, Order details, Our
   order, cancel, move, extras' portions, the demo (whose weighed dishes lose
   "(per kg)" from their customer-facing names), and the guides (English, Spanish, Catalan, Valencian,
   Galician). If its plan passes 500 lines it splits, staff's reading first.
5. **Guests:** lane G's A2356 reads the code with the menu and sends kilograms, as it already does.

Each gets its own plan with a `Land-check:` block once the owner has answered.

## 9. For the owner

1. **Always grams, grams with kilograms from 1 kg up, or a choice on each product?** Recommended: anything priced per kilogram is always
   typed and read in grams, by staff and guests, on screens and on paper.
2. **A price per 100 g:** recommended, not for now.
3. **The receipt always shows the price per kilogram of a weighed dish:** recommended, yes.

A fresh reader read the first draft on 24 December 2026 and ran the sums, the discount, the receipt and
the cancel check; this draft carries the changes.
