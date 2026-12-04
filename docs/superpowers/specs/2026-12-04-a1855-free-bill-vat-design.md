# A whole bill given free: VAT on the estimated cost, chosen by discount reason (A1855)

Status: DRAFT for the owner's review. The owner decides choices C1 to C5 (section 6) before any
build. FISCAL: the owner lands every pull request. The tax adviser confirms after it is built
(owner, 4 Dec 16:49: "this should be confirmed with the adviser (after implementing)").

**Words used here.** A *receipt* is a simplified invoice (AEAT's F2). A *full invoice* names its
customer (F1). A *self-supply* (Spanish *autoconsumo*) is something a business gives away for
nothing, which VAT law can treat as if it were sold. A *whole free bill* is a bill whose value after
discounts is €0.00. The *estimated margin* is a department's setting, the share of a dish's price
(without VAT) that is left after what it cost to make.

## 1. What the owner decided

O1 to O3 are the owner's words as the watcher relayed them verbatim into lane L's queue (item A1855,
4 Dec 16:52 and 18:04); O4 and O5 are the watcher's readings, cited where they come from.

| # | Decision | Words |
|---|---|---|
| O1 | A whole free bill still produces an invoice, whether every line is priced €0.00 or a discount takes it to zero. | 4 Dec 16:44: "if the bill only has zero priced items on it or if a 100% discount has been issued, we should still create an invoice" |
| O2 | VAT is worked out on the cost price of the goods, from the department's estimated margin. | 4 Dec 16:44: "The VAT should be calculated on the cost price of the goods. That's why we have the estimated margin setting in departments, no?" |
| O3 | It depends on the discount's reason: a reason that could be marketing means no VAT; any other means VAT on cost. | 4 Dec 18:04: "if it could be considered marketing then there is no vat, otherwise we record the vat from the cost price" |
| O4 | One free dish on a bill that is otherwise paid is not covered here. It keeps the adviser's treatment that A445 (#4166) built: the price paid is shared across every line by menu price, and nothing is valued at cost. | Watcher 4 Dec 18:02, from the owner's question; adviser answer 1.10 (`docs/compliance/2026-11-15-adviser-answers.md:264-267`) |
| O5 | The cost includes making the dish, staff time included, so the margin is what is left after ingredients and preparation. | Watcher 4 Dec 17:56, from LIVA art. 79.Tres (section 3) |

The owner's earlier view (18 Nov, `docs/compliance/2026-11-19-adviser-meeting.md:180`), set beside
O3: an influencer, a loyal customer and a guest after a bad experience "could be considered
marketing, not autoconsumo"; "Feeding your employee is also not autoconsumo"; "inviting somebody in
exchange for services would be considered autoconsumo and would attract VAT"; and then "This is way
too complex for us to handle automatically in Waitron, instead this should be part of some report
that we make available to the accountant". O3 replaces the last sentence: Waitron now does it, by
reason. The report stays (section 5.6).

## 2. What Waitron does today

Read from the code at main 9b78912f0b.

- **A whole free bill files an F2 at €0.00.** Pay closes it through `closeZeroBill`
  (`apps/server/src/bill-payments.ts:285-329`), which writes the sale with `recordSale`
  (`apps/server/src/bill-payment-settlement.ts:412-427`). Each VAT rate on the bill gives one row with
  base 0.00 and VAT 0.00 (`packages/menu/src/pricing.ts:224-304`), filed as `ClaveRegimen` 01,
  `CalificacionOperacion` S1 (`packages/fiscal-verifactu/src/detalle-desglose.ts:11-19`). AEAT's
  test service accepted that shape as `Correcto` (`docs/compliance/verifactu-findings.md:1441`).
  Lane I's probe saw it for a 100% bill discount
  (`~/waitron-campaign-i/receipts/a1841-discount-probe-20261204/browser-observations.json`: an F2,
  total 0.00). So O1 already holds; this spec changes what the invoice carries.
- **Every discount has a reason.** `bill_discounts.reason_id` and `adjustments.reason_id` are NOT NULL
  (`packages/db/src/schema/adjustments/bill-discounts.ts:56-61`). Reasons live in
  `adjustment_reasons` (`packages/db/src/schema/adjustments/reasons.ts:22-53`), managed by holders of
  `adjustment.manage`. The standard discount reasons are "Complaint", "On the house" (es
  "Invitación"), "Staff meal" (up to 50% before approval) and "General discount"
  (`packages/adjustments/src/provisioning.ts:50-64`). No reason carries anything about VAT.
- **The estimated margin** is `departments.estimated_margin_bp`, empty unless set, 0 to 10000
  (`packages/db/src/schema/venue-service/service.ts:53,76-79`), edited under `venue.configure`. Only
  the accountant workbook's **Given free** sheet reads it, live, when the report runs
  (`apps/server/src/free-items.ts:95-111,238-245`): estimated cost = menu price without VAT × (1 −
  margin), rounded once over all the lines of one discount. For a whole-bill discount it uses the
  bill's department for every line; for a line's own discount, the line's offer department, else the
  bill's (`free-items.ts:265-268`). With no margin set it gives no estimate (`null`). Nothing keeps
  the margin used with a sale.
- **Core refuses a breakdown that does not add up to the total** (`assertSumsTo`,
  `packages/core/src/record-sale.ts:121-126`, error `sale.total_mismatch`).
- **Modelo 303** sums each rate's base and VAT from the sales' stored breakdown
  (`packages/reporting/src/vat-movements.ts:176-224`, `modelo-303.ts:48-63`), not from the records.

## 3. The law (quote, then paraphrase)

Each row says who read the source. "Checked" rows were fetched for this spec on 4 Dec 2026; the AEAT
PDF was fetched without certificate checking (the machine's curl refused AEAT's chain).

| Source | Spanish, verbatim | In short | Read by |
|---|---|---|---|
| RD 1619/2012 art. 2.1 (BOE-A-2012-14696) | «los empresarios o profesionales están obligados a expedir factura … por las entregas de bienes y prestaciones de servicios que realicen en el desarrollo de su actividad, incluidas las no sujetas y las sujetas pero exentas» | An invoice is due even for a supply outside VAT. Self-supply is not among art. 3's exceptions. | research seat (curl) |
| DGT V5091-26 | «existe obligación de expedir factura en las operaciones de autoconsumo sujetas al Impuesto» | A taxed self-supply needs an invoice. | research seat (curl) |
| LIVA art. 12 (BOE-A-1992-28740) | «serán autoconsumos de servicios las siguientes operaciones realizadas sin contraprestación: … 3.º Las demás prestaciones de servicios efectuadas a título gratuito por el sujeto pasivo …, siempre que se realicen para fines ajenos a los de la actividad empresarial o profesional.» | A service given free is taxed as a self-supply only when given for purposes outside the business. This is the footing for O3's "marketing, no VAT". | checked |
| LIVA art. 79.Cuatro | «En los casos de autoconsumo de servicios, se considerará como base imponible el coste de prestación de los servicios incluida, en su caso, la amortización de los bienes cedidos.» | A free service is taxed on what it costs to provide. | checked |
| LIVA art. 79.Tres, 2.ª | «… la base imponible será el coste de los bienes o servicios utilizados por el sujeto pasivo para la obtención de dichos bienes, incluidos los gastos de personal efectuados con la misma finalidad.» | Goods the venue prepares are taxed on what they cost to make, staff included. | watcher (boe.es) |
| DGT V2347-24 | «la entrega de consumiciones de bebidas … es una prestación de servicios conforme al artículo 11 … que, al realizarse sin contraprestación (como invitación) estará sujeta al Impuesto sobre el Valor Añadido como autoconsumo de servicios en virtud de lo dispuesto en el artículo 12» | Free drinks given as an invitation are a taxed self-supply of services. This goes against O3's "marketing, no VAT"; the adviser cited it as the reason the self-supply treatment is the risk-free one. | research seat (curl); adviser B5 |
| DGT V1154-09 | «no resulta procedente entender que la prestación del servicio de comedor satisface necesidades privadas del personal … sirve primordialmente a los fines de la empresa» | A free staff canteen serves the business, so it is not a taxed self-supply. Supports "staff meal: no VAT". | research seat (curl) |
| AEAT, Validaciones v1.2.2, revision 1.0.3 | «Se elimina validación de NIFs iguales entre emisor y destinatario (Facturas de autoconsumo).» | AEAT stopped refusing an invoice whose customer is the issuer itself, for self-supply invoices. | checked |
| AEAT developer FAQ §20 | «[ImporteTotal] Se validará que sea igual a Σ (BaseImponibleOimporteNoSujeto + CuotaRepercutida + CuotaRecargoEquivalencia) … aviso de error (no generará rechazo) … margen de error de +/- 10,00 euros.» | A total that is not base plus VAT is accepted with a warning beyond €10. | `docs/compliance/verifactu-faq-notes.md:191-199` |
| Adviser, 15 Nov (B5) | "Risk-free: treat it as a self-supply (autoconsumo), valued at what it cost the venue … It needs an invoice and a record." "Defensible: an invitation made for business reasons … is outside VAT altogether (LIVA 12.3.º …). But ruling V2347-24 goes the other way" | Two treatments; each venue chooses with its own adviser. | `docs/compliance/2026-11-15-adviser-answers.md:284-301` |

What follows for the build: a meal is most likely a service (V2347-24; the adviser cited 79.Cuatro),
so its base is the cost of providing it; for a can or bottle given as bought, 79.Tres 1.ª would use its
purchase price. Both are costs that the estimated margin approximates, so the build does not depend
on which article applies. The marketing side rests on art. 12.3.º, which the adviser calls
defensible, not risk-free. AEAT's Veri*Factu FAQ says nothing about free supplies (research seat:
all pages read, no mention).

## 4. Scope

**In:** a bill whose value after every discount is €0.00, closed through Pay as today.

**Out:**
- a bill with anything to pay, even €0.01: its free lines keep A445's sharing (O4);
- a bill whose remaining amount is zero because an advance paid it: that bill was not given free,
  and its value after discounts is above zero;
- recipes or real dish costs (none exist; the margin is the estimate);
- changing how a "no VAT" free bill is filed (today's F2 at €0.00 stays; adviser point A4);
- tips (`closeZeroBill` refuses a tip today).

## 5. Design

### 5.1 Each discount reason says how a whole free bill is treated

A comp-kind reason gains one required setting, **When it makes a whole bill free**:
- **Given for the business: no VAT** (marketing, goodwill, a staff meal), or
- **Self-supply: VAT on the estimated cost**.

Holders of `adjustment.manage` set it on the reasons page, as they set a reason's other limits. A
new reason starts at "Self-supply" (the adviser's risk-free choice) until the manager changes it.
Changing it affects only bills closed afterwards; an issued invoice never changes. Void reasons have
no such setting: a voided line is not on the bill.

Proposed marks for the standard reasons (choice C2):

| Reason | Mark | Why |
|---|---|---|
| Complaint | No VAT | the owner's "a bad experience" |
| On the house (Invitación) | No VAT | the owner's influencer and loyal customer |
| Staff meal | No VAT | the owner's "also not autoconsumo"; DGT V1154-09 (choice C3) |
| General discount | Self-supply | a catch-all with no stated business reason, so the risk-free side |
| **new** Personal guests (Invitados personales) | Self-supply | the adviser: an invitation for personal reasons is a self-supply either way |
| **new** In exchange for services (A cambio de servicios) | Self-supply | the owner's "would attract VAT" |

### 5.2 Which reason counts, line by line

Each line priced above €0.00 on the menu is judged separately, against every discount that reduced
it: its own discounts and any whole-bill discount. A line is **self-supply** when any of those
discounts has a reason marked "Self-supply" (for example a 50% Staff meal, then a 100% General
discount on the bill); otherwise it is "No VAT". A line priced €0.00 on the menu (tap water, bread)
has no value and carries no VAT whatever the reasons. *(Builder check, 4 Dec: my call; it never
under-declares.)*

If at least one line is self-supply, the bill is a self-supply and only those lines are valued at
cost; the others stay at €0.00 on it. If none is, the bill is filed exactly as today. Mixed reasons on
one free bill are expected to be rare.

**Where it is decided:** wherever the bill's sale is issued, not only at Pay. A Counter order set to
"ticket then pay" is invoiced when placed (`apps/server/src/bill-payments.ts:161-165`), so a free one
is judged then. *(My call.)*

### 5.3 The cost, and keeping it

Per valued line: menu price without VAT × (1 − department margin), at the line's VAT rate on the
day the meal ends, as for any sale. The department is the line's offer department, else the bill's,
for every self-supply line, including those freed by a whole-bill discount. That differs from today's
Given free sheet, which uses the bill's department for a whole-bill discount; the sheet moves to the
same rule (5.6), so the sheet and the invoice give the same cost for the same bill. *(My call: drinks
and food usually sit in departments with different margins.)* Rounding: the plan chooses; core keeps
each line at the cent and builds each rate's figures from the lines.

**No margin set** (choice C4): treated as 0%, so the cost is the menu price without VAT. That
over-declares rather than under-declares. This is new: today's sheet gives no estimate for such a
department. The department settings page and the Given free sheet both say when a department has no
margin.

**Kept with the invoice:** at issue, the sale stores, per valued line, the margin used, the
department it came from and the base worked out. Reprints, reports and corrections read those stored
figures and never the department's current margin, so a later edit to a margin changes no issued
invoice and no report of it.

### 5.4 The document and the record (choice C1)

**Recommended (A): a full invoice from the venue to itself.** One F1 in the full-invoice series whose
customer is the venue's own legal name and tax number. Per rate: `ClaveRegimen` 01,
`CalificacionOperacion` S1, base = the cost, VAT = base × rate; `ImporteTotal` = base + VAT, so
core's `assertSumsTo` and AEAT's §20 check both hold. AEAT changed its checks to accept exactly this
(revision 1.0.3, section 3). The guest gets no invoice, because the guest bought nothing; they get
the bill printed as an **invitation**, with no QR code and the words "Not an invoice" (5.5).

(B) A receipt (F2) with the cost figures, handed to the guest. Simpler to build (today's receipt
path, with valued rows), but the guest's paper would show a total of €52.80 on a meal they did not
pay for, with a QR code a guest can check at AEAT.

Rejected: an F2 whose total stays €0.00 while it carries base and VAT. AEAT accepts it only "with
errors" once the gap passes €10 (§20), and core refuses it.

**The self-supply invoice is the bill's sale** (one supply, one invoice), not a second document beside
a €0.00 receipt. It settles with no money: core's settlement refuses a total above what was paid
today (`sale.tender_shortfall`, `packages/core/src/settle-sale.ts:89-101`), so the plan adds a
"given free" settlement for it. Money reports (takings, the drawer, payments) leave it out; the
accountant export lists it as a self-supply; dish-sales reports count its dishes at €0.00. The plan
traces every reader of `sales.total` and the sale lines (among them `sale-due.ts`,
`deferred-payment-export.ts`, `accountant-export.ts`) and says which counts it. *(My call.)*

Under (A) the venue's own legal name, tax number and address fill the customer block. The builder
check found nothing in Waitron or `@waitron/verifactu` that refuses a customer whose tax number is the
venue's own (`packages/core/src/counterparty.ts`, `packages/orders-sales/src/invoice-selection.ts`;
a search, not a test); the plan proves it with a test.

**A guest who asked for a full invoice** in their own name, on a bill that becomes a self-supply: the
guest bought nothing, so the self-supply invoice goes to the venue and the guest's saved choice is set
aside; the confirmation (5.5) says so. A "No VAT" free bill keeps today's behaviour, a full invoice at
€0.00 to the guest. *(My call.)*

### 5.5 What staff and the guest see

Staff close the bill with **Confirm payment** as today. When the bill is a self-supply, the
confirmation says so before it is pressed: "Given free: the venue declares €4.80 VAT on the
estimated cost." (Spanish: "Invitación: el local declara 4,80 € de IVA sobre el coste estimado.")
Exact words go to the owner in the build's pictures.

The guest's paper (option A), 80 mm:

```
       Bar Ejemplo
   INVITACIÓN — NO ES FACTURA
 Mesa 7 · 04/12/2026 21:40
 2 Croquetas            0,00
 1 Paella               0,00
 2 Copa vino tinto      0,00
 ---------------------------
 TOTAL A PAGAR          0,00
 Invitación de la casa.
```

The self-supply F1 appears in the Invoices list and Find a bill like any full invoice, under the
venue's own name, and can be printed or downloaded from there. It is not emailed to anyone.

A "No VAT" free bill is unchanged: its F2 at €0.00 prints as today.

### 5.6 Reports

- **Modelo 303** needs no change: it reads each sale's stored breakdown, so a self-supply's base and
  VAT land in its rate's boxes (04–06 at 10%) like any sale.
- **The accountant workbook's Given free sheet** gains, per line, the treatment, the margin used and
  the base and VAT declared, read from the stored figures (5.3). Lines of "No VAT" bills keep a live
  estimate, worked out by the same department rule as 5.3 and marked as an estimate.

### 5.7 Corrections

Reopening or crediting a self-supply bill credits its F1 to zero by differences, through the same
full-invoice paths A1643 Part A built (R4 for a reopen, R1 for **Nothing was served**), naming the
venue itself. A changed mark or margin never corrects an issued invoice.

### 5.8 Money

No money moves: nothing reaches the drawer, a card or the payments list. The VAT is a cost to the
venue, paid with its VAT return.

## 6. Choices for the owner

| # | Choice | Recommended |
|---|---|---|
| C1 | The document for a self-supply bill: (A) a full invoice from the venue to itself, the guest gets an invitation slip; or (B) a receipt handed to the guest showing the cost and VAT. | (A) |
| C2 | The standard reasons' marks and the two new reasons in 5.1. | as listed |
| C3 | Staff meal: "No VAT" (your 18 Nov view; DGT V1154-09) or "Self-supply". | No VAT |
| C4 | A department with no margin: cost = menu price without VAT (margin 0%), or refuse to close the bill until a margin is set. | margin 0%, with a warning on the settings page |
| C5 | Who may set a reason's mark: managers (`adjustment.manage`, as for the reason's other limits), or owners and administrators only. | managers |

**Calls made in this spec, for the owner to check while reading** (each marked "my call" where it
appears): a line is self-supply if any discount on it has a self-supply reason (5.2); the decision is
made wherever the sale is issued, including a Counter order invoiced when placed (5.2); each line uses
its own department's margin, and the Given free sheet moves to the same rule (5.3); the self-supply
invoice is the bill's one sale, settled with no money and left out of money reports (5.4); a guest's
saved full-invoice choice is set aside on a self-supply bill (5.4).

## 7. For the adviser (after it is built)

- A1. Is a "marketing" invitation (a regular, an influencer, a complaint) outside VAT under LIVA
  12.3.º, given DGT V2347-24 and V5091-26?
- A2. Is a free restaurant meal a service (art. 12, base 79.Cuatro) or goods (art. 9.1.º b), base
  79.Tres)? Does a drink poured from a bottle or tap count as prepared?
- A3. Is one estimated margin per department an acceptable estimate of cost, staff included?
- A4. Is a self-supply invoiced as an F1 to the venue's own tax number, or may it be an F2? Is a
  "no VAT" free bill rightly filed as an F2 at €0.00 with S1 rows, or should its rows be N1 (not
  subject)?
- A5. Staff meals: does the hospitality collective agreement oblige the venue to feed staff
  (LIVA 7.10.º)? Is "no VAT" right?
- A6. "In exchange for services" is a swap, not a gift: is its base the cost (as built) or the agreed
  value of the services (LIVA 79.Uno)?

## 8. Size and cut (for the plan)

Two pull requests, both fiscal:
1. **The mark on each reason** (database: one required column on `adjustment_reasons`; resets venues;
   the reasons page; the two new standard reasons with their translations). Nothing changes for
   bills yet.
2. **The self-supply invoice** (the issue path for a whole free bill, the stored cost figures, the
   invitation slip, the confirmation words, the Given free sheet, guides in English and Spanish).

Not decided here, for the plan: where the stored per-line figures live; the F1 numbering and
`DescripcionOperacion` text; how the invitation slip reuses the receipt layout.
