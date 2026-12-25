# Units that belong together: a price per kilogram, an amount in grams

Status: the owner answered the one open question on 24 December 2026 at 13:01 (section 9). Pull
requests 1 to 3 of section 8 (the saved code, Waitron's own units fixed, and paper) and the first two
parts of 4 (staff screens read grams, and people type them) are built; the rest is not. Item A2364; A2356 (guests order by weight)
waits for it.

Drawings (never committed): `~/waitron-campaign/receipts/a2364/draw/`, named here by file. They are
the running screens of 24 December with the change drawn on them. Where one differs from a shared
component or DESIGN.md, the component wins. The owner was shown three: `till-amount-phone.png`,
`till-row-wide.png` and `receipt.png`. None of the drawings shows an amount of a kilogram or more.

## 1. Why

**Owner, 24 December 2026, 10:36**, on ordering 200 g of ham at 90.00/kg: "At the moment, we have
units, and we can have grams and we can have kilograms, but there's no relationship between them. But
it is normal to say 10 euros per kilogram and then price it in grams. So I think that means we need to
rework how our units work".

Today a product has one unit, used for its price and its amount. Ham at 90.00/kg is typed `0.2` and
reads `0.2 kg` everywhere (tried on the demo till). No code converts one unit to another.

**What people can do afterwards:** staff and guests type `200`, everybody reads `200 g`, and the price
still says €90.00/kg. A whole fish is typed `1250` and reads `1.25 kg`.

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
2. **People always type grams, or millilitres.** A price per kilogram is typed in grams, a price per litre
   in millilitres. Nothing to set, and no choice per product. An amount opened again to be changed shows
   grams too, `1250`. A price per gram or per millilitre is typed in that unit, and a price per milligram
   is typed and read in milligrams, as today.
3. **One rule for reading an amount, everywhere:** below one kilogram or litre, whole grams or millilitres
   (`200 g`, `950 ml`); from exactly one up, kilograms or litres (`1.25 kg`, `1.5 l`). Each amount follows
   its own size, so one bill can show both. The price beside it stays `€90.00/kg`. A dish priced per gram
   or millilitre reads by the same rule (the watcher's answer, 24 December 2026, 14:17).

   | Typed | English | Spanish, Catalan, Valencian, Galician, Basque |
   | --- | --- | --- |
   | 999 | `999 g` | `999 g` |
   | 1000 | `1 kg` | `1 kg` |
   | 1005 | `1.005 kg` | `1,005 kg` |
   | 1200 | `1.2 kg` | `1,2 kg` |
   | 1250 | `1.25 kg` | `1,25 kg` |
   | 1234500 | `1234.5 kg` | `1234,5 kg` |

   Up to three decimals, so every gram shows and nothing is rounded; no zeros at the end; the language's own
   decimal sign; no thousands separator. That is what today's code already writes: the table was printed by
   `quantityText` for screens in all six languages. `quantityForDisplay`, for paper, gave the same figures
   for 1, 1.25, 1.005 and 1234.5 in all but Valencian, which was not run. The only new step is choosing the
   unit, and multiplying by 1,000 below one.
4. **A unit a venue makes itself** (portion, bottle, tray) belongs to no other unit and works as today,
   its decimals and its **Sold by weight or volume** switch included (owner, 19 October 2026, A821).

**Not chosen** (section 9): always grams (`1250 g`, `1000 ml`). A choice on each product
(`alternative/`) was set aside before the owner's page, which did not offer it.

## 4. How 200 g at €90.00/kg is stored and added up

**As today: 0.200, in kilograms, at 90.00, with kilograms' three decimals.** The amount is a whole number
of thousandths, so one gram is the smallest step and turning 200 into 0.200 loses nothing. 0.200 × 90.00
= 18.00, rounded once, half up, on the line. Typing `200` in grams and `0.2` in kilograms store the same
number, so they give the same cents. **No sum, invoice total, or record sent to the tax agency
changes.** No quantity or unit was found in that record or its fingerprint.

The line's saved code (`kg`) is what tells a screen to show grams, or kilograms from one up. Sale lines
and the kitchen's notices save it since pull request 1.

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
- **A saved, unsent order is read in today's unit.** If a product's price changes from per kilogram to per
  gram, a saved `2` is read as 2 g at €0.18 (tried). The row says "Ham 2 g", but the
  "menu has changed" window lists only the dish and its new total. Pull request 4 adds the amount with its
  new unit there: "Ham 2 g €0.18". Blocking such a line was planned and set aside as too rare for its size
  (`../plans/2026-12-24-a-a2364-1b-unsent-orders.md`).

"Is this order line measured?" is already saved as `count_as_portions`, which also covers a venue's own
units.

## 5. The screens

- **Product window:** no change.
- **Units page** (`units.png`). Waitron's own units stay in the list so that their products can be found
  and moved. They carry the grey **Built in** («Integrado») badge that Themes uses (`listNameWithBadge`).
  Their row opens **Products sold in Kilogram** and ends in › (`rowLinkChevron`); a venue's own unit keeps
  its ⋮. Decimal places is empty, the phone row (`units-phone.png`) leaves that part out, and the column's
  filter ignores them. They leave the Translations page. A configuration import copies them as
  the source venue had them, and a file saved before they were fixed is refused.
  The help text becomes "Built-in units can't be edited or deleted. Your own units can." («Las unidades
  integradas no se pueden editar ni eliminar. Las tuyas sí.»), and the products window's subtitle only
  "15 products" («15 productos»), or "1 product" («1 producto»).
- **Till** (`till-amount-wide.png`, `till-amount-phone.png`, `till-row-wide.png`). The same field and
  keypad, with `g`. The row reads `Iberian ham 200 g`, or `Iberian ham 1.25 kg` for `1250`. In a unit without decimals a
  decimal point is refused with "The amount must be a whole number over 0." («La cantidad debe ser un
  número entero mayor que 0.»). Typing 2 for 2 kg is accepted as 2 g; the row and Pay then show €0.18.
- **Places that show an amount with no unit today** (by reading) get one: the unserved dishes named when
  a bill is printed or a credit cancelled (`dish-format.ts`, `unservedDishText`), Give back's rows
  (`give-back-lines.ts`), and the amount field of the dish options sheet (`modifier-picker-fields.ts`).
- **Kitchen screens and paper**, the cancellation notice included: `200 g Iberian ham`,
  `1.25 kg Sea bass`, in today's place and size. (Changed for paper by the owner, 24 December 2026,
  21:25: kitchen paper and the bag slip print the amount after the dish, `Iberian ham 200 g`,
  `Paella × 2`; kitchen screens and the notice keep it first. See section 8 of the
  [plan](../plans/2026-12-24-a-a2364-3-paper-and-invoices.md).)
- **Receipt** (`receipt.png`): `Iberian ham 200 g`, or `Sea bass 1.25 kg`, with the price per kilogram,
  `€90.00 / kg`, under every weighed dish. **One fault fixed on the
  way:** today that price is printed only when the sum comes out in whole cents, so 235 g at €89.00/kg
  prints none (tried), and neither does exactly 1 kg. The new rule: a weighed dish prints its recorded
  price when that price times the amount, rounded to the cent, is the amount printed. A corrected receipt
  still prints none, and a dish with its own discount prints the price above the discount's line (both
  tried). #3684 chose the exact match to stop invented prices; the price printed is now the
  recorded one. The test that pins the old rule (`receipt-facts.test.ts`, "weighed and rounded") changes.
- **Full invoice and A4:** `200 g` or `1.25 kg` in the amount column, and the price before tax says what it is per:
  `81,82 € / kg`. The till roll's column prints prices without € and is short of width, so there it says
  `81,82/kg`.
- **Guest's phone** (`guest.png`, lane G): `€90.00/kg`, and a field in grams; what was ordered reads by rule 3.
- **Order details, Our order, bag slip, refund, move:** rule 3 of section 3.
- **Extras with a portion:** typed in grams and read by the same rule (`50 g`), stored as now. The price
  beside it is for that portion and shows no unit.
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
   are involved, so the owner lands it. The owner's answer needs no second code.
2. **Waitron's own units are fixed.** Units page, Translations, import, and the guide's Units section.
3. **Paper and invoices** read by rule 3 of section 3, through one function in `packages/shared` that also
   picks grams or kilograms, with the price per kilogram fault. The owner lands it. Built:
   [plan](../plans/2026-12-24-a-a2364-3-paper-and-invoices.md).
4. **Staff screens read by the same function, and people type grams.** Split in three
   ([plan](../plans/2026-12-24-a-a2364-4-screens-in-grams.md)):
   - **Reading. Built:** the till, kitchen screens, Order details, cancel, move, extras' portions, the
     amount in "The menu has changed" (section 4), and the guides' examples of what a screen shows
     (English, Spanish, Catalan, Valencian, Galician). Also three places this design did not name: the
     bill the till shows a guest, an unpaid online order in Find a bill, and Finish table's heading,
     which counts a weighed dish as one dish.
   - **Typing. Built:** the till's two amount fields, an extra's Portion on the Dashboard, and the guides'
     words on typing (English, Spanish, Catalan, Valencian, Galician). People type whole grams or
     millilitres, and a dish's price stays per kilogram or litre. An extra's
     price is for its portion, so beside a Portion it shows no unit. An unsent dish's extras also show their
     weight, `Cabrales 100 g` for two portions of 50 g, as a sent dish's do.
   - **The demo,** whose weighed dishes lose "(per kg)" from their customer-facing names. It can land
     at any time.

   Our order, a guest's page, is in lane G's A2356. (2026-12-25: **Our order** reads grams since A2394;
   the rest of the guest's phone stays in A2356.)
5. **Guests:** lane G's A2356 reads the code with the menu and sends kilograms, as it already does.

Each gets its own plan with a `Land-check:` block.

## 9. The owner's answer

Asked on 24 December 2026 (desk page `20261224-1126-a-a2364-units.md`): "What does a big amount read as? A
whole fish of 1,250 g". **Owner, 13:01: "1.25 kg (Recommended)"**, in full on the page: '"1.25 kg" from one
kilo up, grams below; people always type grams'. The other choices were always grams, and changing something
first. The page also said, and the owner changed none of it:

- Waitron knows that a kilogram is 1,000 g and a litre 1,000 ml, and nobody sets anything.
- The receipt then shows the price per kilogram of every weighed dish.
- Prices per 100 g are not included.

**The Units page** (`units.png`, `units-phone.png`) was shown on a page of its own
(`20261224-1351-a-a2364-units-page.md`). **Owner, 13:57:** "this is good. how do we know to show the price in
€/kg but to ask for the weight in grams vs kgs?" The watcher answered with rule 2 of section 3 and asked for
it in the guide's Units section; the owner answered "ok" (14:01).

**Not shown to the owner:** the wide till entry, the kitchen or the full invoice, any drawing of
`1.25 kg`, or how a dish priced per gram reads from 1,000 g up. The table in section 3 is worked out from
today's code.

A fresh reader read the first draft on 24 December 2026 and ran the sums, the discount, the receipt and
the cancel check; this draft carries the changes.
