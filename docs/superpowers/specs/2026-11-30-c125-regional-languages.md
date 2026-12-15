# C125 · Catalan, Valencian, Galician and Basque

You can run Waitron in the language your staff use and give a customer a receipt in the language
they ask for. The staff-language choice covers setup, dashboard and till. The words people need to
complete work are part of that choice too, including sign-in, refusals, help and kitchen tickets.

This is C125 step 1. The [backlog](../../backlog/languages.md) records the owner's “Receipt + whole
app”, “the staff screens should be offered in every official language” and “Treat it like the
others” for Basque. It also records that Valencian is a variant of Catalan and that kitchen
translations should exist. Lane K's C125 queue entry dated 2026-11-30 assigns the spec and staged
plan to this step. The product slices follow review and recorded clearance.

## What each language setting controls

| Choice | What it controls |
| --- | --- |
| Staff interface | The words on the screen and its linked help, including before sign-in. After sign-in use the saved person preference when there is one. |
| Venue content | The languages in which the venue maintains names and other content, with a main language. Starter content supplies words at setup. Staff can maintain their own translations afterward. |
| Kitchen | The venue's main content language supplies the ticket language, including allergy and late-send wording. The language shown in the Languages window should agree with what prints. |
| Receipt | The venue's receipt setting supplies the default. The sale can use an offered language and keeps the language and names recorded with the sale. |

Use the product's existing language-code model. Offer Catalan, Valencian, Galician and Basque
beside English and Spanish on staff surfaces as they become complete. Keep Valencian exact as
`ca-ES-valencia` when matching, choosing, saving and retrieving language-specific content. For
staff interface wording, try the explicit Valencian override, then shared Catalan, then English.
Publish the Valencian option when the shared Catalan catalogue is complete and the Valencian
differences have been checked in their screens. Receipt resources follow the exact lookup
described below. Keep existing Spanish and English behavior.

Accept-Language and setup's ordered browser preferences should use the same matching rule. Match a
supported exact tag before falling back to its base at the same preference. Treat `ca-valencia`
and `ca-ES-valencia` as the same Valencian request and store the pack's `ca-ES-valencia` spelling.
IANA registers `valencia` with «Prefix: ca». [IANA language subtag registry](https://www.iana.org/assignments/language-subtag-registry/language-subtag-registry)

For header input, preserve weight and header order, observe specificity and exclude q=0 ranges without letting a base
fallback restore an excluded locale. Use the existing venue or English default when negotiation has
no eligible match. A late browser or server locale response must preserve an explicit or signed-in
choice. Retain the whole tag for lookup before asking Intl for the language subtag or using a
base-language fallback.

Keep the current separation of text, formatting and sale data. Locale-aware dates, plural forms and
relative dates can follow the interface. Money, rates, quantities, fiscal payloads, rounding, stored
receipt data and receipt formatting semantics are preserved. Fiscal QR legends are provided by the
fiscal backend and keep their legal wording.

## Staged implementation plan

Each stage below is a separately reviewed, independently landing slice or a group of slices with
the same acceptance test. Begin each behavioral change with a failing check, then run it after the
change and take the normal branch and CI gates on the current head. Keep main green. Record the
watcher's clearance and any owner choice against the exact slice before building it.

1. **Receipts.** Use the sourced overrides and settle the duplicate mark with the fiscal reviewer.
   Land Valencian labels, sample items and the invoice email opening with the Spain pack choice
   and its validation.
   The owner chose “Ship on sourced wording” on 30 November 2026. Use customer reports to
   identify wording to fix. Keep BIKOIZKARIA while the adviser considers [Q68](../../compliance/asesor-questions.md#q68-the-duplicate-mark-on-a-basque-invoice-added-2026-11-30).
   Pin existing defaults, exact enabled-content lookup, fresh sale language and recorded reprint
   data in the server and till receipt suites. Exercise simplified and full invoices, refund and
   payment slips, and 58 mm print layout. Check the stored amounts and the printed QR legend.
2. **Locale plumbing and starter content.** Share matching across setup and login. Pass the
   supported list into the matcher so regional fixtures can run before release. Trace the new
   values through the chooser, person writes and setup/provisioning, with fixtures for rejected
   tags, q=0, ordered ties, exact Valencian, stale responses and existing EN/ES preferences. Keep
   public choices tied to complete surfaces. Add Basque to starter content and review the four
   language groups' starter and course names in real setup.
3. **Kitchen.** Translate tickets, allergy warnings, late-send labels and the Languages preview
   through the same resolved kitchen locale. Resolve ticket formatting from the kitchen resources
   and the country pack so the tickets work before the staff chooser offers that locale. Extend the
   kitchen notice display contract with its consumers. Print and reprint in each language with real
   kitchen names, shared Catalan and a Valencian override. Check narrow rolls and unchanged
   English/Spanish tickets.

   **11 December 2026:** the [stage 4 rollout plan](../plans/2026-12-01-c125-4a-regional-staff.md#pull-requests)
   records how the existing kitchen notice and #5755 cover the display work in group 6.
4. **Staff screens and surrounding flows.** Fill the existing typed catalogues and module-owned
   wording in batches. Complete setup, dashboard and till with their sign-in/recovery flows,
   alerts, linked guide anchors and related mail and export copy before adding that language to the
   shared supported list. Stage the catalogue work for Catalan and Valencian together and for
   Galician and Basque separately.
   Run parity on the staged maps. Exercise normal setup, dashboard and till flows on the release
   candidate with the supported-list change present. Land that final list change after those checks pass.
5. **Rollout verification.** Check switches before and after sign-in, retained preferences after
   reload, plural/date and accessible language, print and help routes, saved content and receipt
   replays. Keep the checks for existing EN/ES. Confirm the public language choices agree with
   the coverage actually shipped on those surfaces.

## Valencian receipts in private venues

For an ordinary private venue, Valencian is a permitted invoice language. Offering it helps the
venue serve consumers who use it. The sources below establish bilingual consumer rights and
rules for menus and price lists. This review found no categorical Valencian-only printed invoice
default for these venues. The receipt picker serves one part of the venue's obligations. Public operators have separate
duties. See the [previous compliance research](../../compliance/regional-language-rules.md#valencian-community).

| Source in its own words | What it establishes |
| --- | --- |
| «Las facturas podrán expedirse en cualquier lengua» and «una lengua no oficial». [RD 1619/2012, art. 12.2](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a12) | The national invoicing rule permits any language. The translation power in that paragraph concerns nonofficial languages in specified VAT cases. [Article 7](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a7) sets the required content of simplified invoices. |
| «El idioma valenciano es el oficial» and «al igual que lo es el castellano». [Estatuto, art. 6.2](https://www.boe.es/buscar/act.php?id=BOE-A-1982-17235#a6) | Valencian and Spanish are co-official in the Comunitat Valenciana. Article 6.7 and [Ley 4/1983, arts. 35–36](https://www.boe.es/buscar/act.php?id=BOE-A-1984-1851#a35) address predominant use by territory, including «términos municipales de predominio lingüístico valenciano» in art. 35. Articles 35 and 36 list both Valencian- and Spanish-predominant municipalities within these provinces. |
| «Empresas de carácter público» and «actividades profesionales, mercantiles». [Ley 4/1983, arts. 16–17](https://www.boe.es/buscar/act.php?id=BOE-A-1984-1851#a16) | Public companies and directly administered public services must ensure front-line staff can serve in Valencian. Article 17 gives people a right to conduct commercial activities in Valencian. Article 16 addresses staff capability. |
| «Alicante/Alacant» (03), «Castellón/Castelló» (12) and «Valencia/València» (46). [INE province codes](https://www.ine.es/en/daco/daco42/codmun/cod_ccaa_provincia_en.htm) | These are the three provinces in the Comunitat Valenciana. Use the codes to identify the region for a setup suggestion. The INE table is a geographic classification. |
| «derecho a utilizar cualquiera de las lenguas oficiales» and «por razón de la lengua oficial que empleen». [Decreto Legislativo 1/2019, art. 8](https://www.boe.es/buscar/act.php?id=DOGV-r-2019-90594#a8) | Consumers have a right to use either official language and to receive service without discrimination for the official language they use. |
| «recibo, factura detallada o documento acreditativo». [Decreto Legislativo 1/2019, art. 20.7 and 20.17](https://www.boe.es/buscar/act.php?id=DOGV-r-2019-90594#a2-2) | Article 20 directs public authorities to protect consumers. Paragraph 7 covers clear, readily understood documents proving the transaction, and paragraph 17 covers respect for language rights. |
| «en las dos lenguas oficiales de la Comunitat». [Decree 36/2023, arts. 9.9 and 12.4, DOGV](https://dogv.gva.es/datos/2023/04/03/pdf/2023_3255.pdf) | Restaurant menus and bar price lists must be available in both official languages and at least one foreign language, preferably English. These provisions name menus and price lists. Article 1.2.g exempts exclusively takeaway or delivery businesses from the decree. [Generalitat procedure](https://sede.gva.es/es/detall-tramit?id_proc=14372) |
| «Factura verificable en la sede electrónica de la AEAT» or «VERI\*FACTU». [Orden HAC/1177/2024, art. 20.1.b](https://www.boe.es/buscar/act.php?id=BOE-A-2024-22138#a20) | Fiscal wording has its own source and owner. Veri\*Factu supplies the short legend and caption «QR tributario:» in `packages/fiscal-verifactu/src/backend.ts`. The caption is specified separately. [AEAT QR specification, §3](https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/DetalleEspecificacTecnCodigoQRfactura.pdf) |

Product recommendation. Add Valencian to the Spain pack's receipt choices everywhere that pack
already supports receipt setup. Keep Catalonia's fixed Catalan venue default and keep any existing
configured Spanish receipt value. The owner decision at the end applies to the initial suggestion
for new setups in 03, 12 and 46. Continue to apply the pack's separate Valencian and Spanish
content rules and display the foreign-language notice where it applies.

### Receipt path to verify

- `packages/country-es/src/spain.ts` lists Valencian under official content locales and omits it
  from `invoiceLocales`. `packages/country/src/country.ts` returns pack choices and the fixed
  regional default. Setup also pins its own `RECEIPT_LANGUAGES` labels in
  `apps/setup/src/receipt-languages.ts`. Follow the pack change through setup, the command-line
  planner, dashboard Languages and its venue-settings write, till choices, and preview and
  reprint choices. `packages/country-packs/src/registry.ts` looks up labels and samples by exact
  receipt locale. Compose the Valencian pack entry from the reviewed Catalan table and the
  reviewed overrides so that the exact lookup finds a full resource. Today an unrecognised
  receipt locale returns the Spanish labels and sample items. Land both complete Valencian
  entries with the pack choice and keep the Spanish backstop for unknown receipt locales.
- `offeredReceiptLanguages` in `packages/shared/src/content-languages.ts` keeps the venue
  default first. Each extra offer requires the exact content code enabled locally. The server
  applies this in `apps/server/src/venue-locale.ts`, including when an existing order's choice
  has ceased to be offered. The till needs actual Valencian content to offer and use it in this
  path. Test with different Catalan and Valencian names. Use the existing missing-name behavior.
- `saleLanguageFor` keeps the venue's name locale first in `invoiceLocales`, with the offered
  sale language setting the receipt wording. `apps/server/src/till-sale.ts`,
  `transaction-receipt.ts`, `invoice-document.ts` and `receipt-print.ts` consume recorded
  facts and names on the receipt and reprint paths. `transaction-receipt-api.ts` accepts the
  recorded language or a currently offered alternative. The print path applies that override to
  receipt wording and reads names through the recorded name locale. Preserve the sale, queued job
  and fiscal record when changing the fixed wording available to a fresh render.
- The invoice email opening in `apps/server/src/i18n/invoice-email-message.ts` also matches the
  exact receipt locale. Give Valencian the reviewed Catalan opening or a Valencian override in
  the receipt slice. In `apps/server/src/invoice-email.test.ts`, verify the subject, opening and
  attached document from one Valencian invoice. The broader copy slice covers the separately
  selected privacy and cloud notices.
- Use `apps/server/src/receipt-language.test.ts`, `venue-settings-api.test.ts`,
  `receipt-preview-api.test.ts`, `receipt-ticket.test.ts` and
  `apps/till/src/widgets/reprint-language-dialog.test.ts` as regression homes. Cover the stored
  payload and the rendered result with distinct names and an unchanged QR legend. Keep existing
  legal marks subject to their separate compliance review.

## Receipt evidence

The historical inventory comes from
`git show 0068ef4ce2:packages/country-es/src/receipt-labels.ts`. There are 18 labels for
each of the three C113 languages. Use the tables below to review the actual C113 strings.
Today's [Spain receipt map](../../../packages/country-es/src/receipt-labels.ts) has retired
`comp` and split `practice` into `practice` and `noRealCharge`. The combined historical
value appears in each table. “Keep” means the cited usage supports the current label. English
and Spanish now spell out “Test document”. The regional headings use `PROVA` or `PROBA`
next to the separate no-charge warning. Compare the complete warning on paper before changing
it, including whether to spell out “Test document” in the regional headings. A
dictionary headword or grammatical composition is evidence for vocabulary. An authority's
invoice, form or cash example is stronger evidence for the specific use.

### Catalan · 18 historical C113 labels

| C113 key | Exact C113 Catalan label | Short original quote and source | Reading |
| --- | --- | --- | --- |
| `nif` | NIF | «fotocòpia del NIF» ([Agència Tributària de Catalunya, devolucions](https://atc.gencat.cat/ca/gestions/devolucio-ingressos/)) | Same identifier abbreviation. |
| `invoice` | Factura | «Document on consten les mercaderies lliurades o els serveis prestats» ([IEC, factura²](https://dlc.iec.cat/Results/PrintAccepcio?id=0066019)) | The commercial-invoice sense. |
| `date` | Data | «Indicació del temps en què un fet s’ha realitzat» ([IEC, data](https://dlc.iec.cat/Results/PrintAccepcio?id=0016956)) | Date of occurrence or issue. |
| `order` | Comanda | «1.1 La comanda.» ([DOGC 6963, hospitality qualification, module 3](https://www.todofp.es/dam/jcr%3A82fc9025-9314-4a2b-ac20-1d76affef5d8/catdireccion-servicios-restauracion-pdf.pdf)); «Servir una comanda» ([IEC, comanda](https://dlc.iec.cat/Results/PrintAccepcio?id=0014558)) | Hospitality and sales usage. |
| `base` | Base | «La quota s’obté multiplicant la base pel tipus de gravamen» ([Agència Tributària de Catalunya, base imposable](https://atc.gencat.cat/ca/tributs/joc/rifes/base-imposable-gravamen-i-quota/)) | `Base` as short taxable-base column heading. |
| `vat` | IVA | «IVA (Impost sobre el valor afegit)» ([AEAT Catalan, factures simplificades](https://sede.agenciatributaria.gob.es/Sede/ca_es/ayuda/manuales-videos-folletos/manuales-practicos/folleto-actividades-economicas/5-impuesto-sobre-valor-anadido/5_10-facturas/5_10_6-facturas-simplificadas.html)) | Exact acronym. |
| `total` | TOTAL | «Suma o nombre total.» ([IEC, total](https://dlc.iec.cat/Results/PrintAccepcio?id=0083018)) | Uppercase is presentation. |
| `cash` | Efectiu | «Pagar en efectiu» and «Diner efectiu, líquid» ([IEC, efectiu](https://dlc.iec.cat/Results/PrintAccepcio?id=0014403)) | The dictionary supplies a cash noun as well as the payment expression. |
| `change` | Canvi | «retornat al comprador quan aquest ha lliurat una moneda, un bitllet, etc., superior a aquell preu» ([IEC, canvi sense 4.2](https://dlc.iec.cat/Results/PrintAccepcio?id=0001701)) | Money returned when the amount tendered exceeds the price. |
| `card` | Targeta | «targeta bancària» ([IEC, targeta sense 2.2](https://dlc.iec.cat/Results/PrintAccepcio?id=0006642)) | Short payment label. |
| `tip` | Propina | «Petita gratificació que el consumidor, el client, dona a qui el serveix» ([IEC, propina](https://dlc.iec.cat/Results/PrintAccepcio?id=0027638)) | Hospitality sense. |
| `charged` | Cobrat | «Obtenir el pagament (d’una suma deguda)» ([IEC, cobrar sense 2.1](https://dlc.iec.cat/Results/PrintAccepcio?id=0050693)) | Product caption uses the regular participle of the sourced verb. |
| `refund` | Devolució | «Acció de tornar una cosa a la persona que la posseïa primer» ([IEC, devolució](https://dlc.iec.cat/Results/PrintAccepcio?id=0058920)); «devolució de la quantitat constituida» ([Agència Tributària de Catalunya, devolucions](https://atc.gencat.cat/ca/gestions/devolucio-ingressos/)) | Supports a return of money. |
| `comp` | Invitació | «La invitació a un ball, a un àpat, a un casament» ([IEC, invitació](https://dlc.iec.cat/Results/PrintAccepcio?id=0018787)) | Historically used for a complimentary item. The example attests an invitation to a meal. A till heading for a waived charge remains open. The key retired. |
| `discount` | Descompte | «Rebaixa feta en un compte» ([IEC, descompte](https://dlc.iec.cat/Results/PrintAccepcio?id=0017023)) | Exact sales sense. |
| `reference` | Ref. | «L'abreviatura de referència és ref.» ([Optimot, fitxa 3460/3](https://aplicacions.llengua.gencat.cat/llc/AppJava/index.html?action=Principal&clickLink=detall&database=FITXES_PUB&idFont=13784&idHit=13784&method=detall&tipusCerca=cerca.tot&tipusFont=Fitxes+de+l%27Optimot)) | The isolated label capitalizes the abbreviation. |
| `duplicate` | DUPLICAT | «s’ha de fer constar l’expressió “duplicat”» ([Reial decret 1619/2012, art. 14.4, BOE Catalan supplement, page 15](https://www.boe.es/boe_catalan/dias/2012/12/01/pdfs/BOE-A-2012-14696-C.pdf#page=15)) | Same term, uppercase on paper. |
| `practice` | PROVA - SENSE COBRAMENT REAL | «Acció de provar» ([IEC, prova](https://dlc.iec.cat/Results/PrintAccepcio?id=0026963)); «privació absoluta» ([IEC, sense](https://dlc.iec.cat/Results/PrintAccepcio?id=0007053)); «Acció de cobrar» ([IEC, cobrament](https://dlc.iec.cat/Results/PrintAccepcio?id=0038847)); «Que té una existència efectiva» ([IEC, real²](https://dlc.iec.cat/Results/PrintAccepcio?id=0080350)) | Product-composed warning. The two clauses are now the separate `practice` and `noRealCharge` keys. |

Keep the surviving C113 Catalan wording on this evidence. Read the practice warning in the
printed layout. The dictionary entries support its component words and the warning is product
copy.

### Valencian · proposed overrides and later inheritance review

C113 had no separate Valencian receipt table. Start from the reviewed Catalan labels, including
both live practice keys. No override from the 18 historical terms is proposed on the available
evidence. Valencian's AEAT invoice guidance uses «Factura simplificada», «Factura completa»
and «IVA inclòs». The AVL gives «Fer una comanda» and «Diners disponibles en moneda corrent».
These support reuse of the cited labels. Review the shared labels as Valencian in print.
[AEAT Valencian invoice guidance](https://sede.agenciatributaria.gob.es/Sede/va_es/iva/facturacion-registro/facturacion-iva/tipos-factura.html),
[AVL comanda](https://www.avl.gva.es/lexicval/dnv?paraula=comanda),
[AVL efectiu](https://www.avl.gva.es/lexicval/dnv?paraula=efectiu)

The following proposals concern keys added after C113. The first is an attested takeaway
expression. The payment form attests the Valencian demonstrative. The full disclaimer is
product copy. The sample entries apply to generated examples on a preview or sample receipt.

| Current key | Current Catalan | Proposed Valencian | Short original quote and source |
| --- | --- | --- | --- |
| `takeAway` | Per emportar | Per a emportar | «per a emportar» in Decret 36/2023 arts. 1.2.g and 8.1 ([DOGV official text](https://dogv.gva.es/datos/2023/04/03/pdf/2023_3255.pdf)). Also see «la distinció de per i per a davant d’infinitiu» ([AVL normative agreement 25 March 2002](https://www.avl.gva.es/wp-content/uploads/2022/04/Acord-normatiu-de-25-de-marc-del-2002.pdf)). |
| `paymentNotice` | Aquest document no és una factura | Este document no és una factura | The AVL lists «els demostratius simples (este, esta, estos, estes» alongside reinforced forms ([AVL normative agreement 20 May 2002](https://www.avl.gva.es/wp-content/uploads/2022/04/Acord-normatiu-de-20-de-maig-del-2002.pdf)). A real payment form uses «Este document no serà vàlid» ([DOGV 8572, AVAP Annex V](https://dogv.gva.es/datos/2019/06/17/pdf/2019_5580.pdf)). The AVL lists both [este](https://www.avl.gva.es/lexicval/dnv?paraula=este) and [aquest](https://www.avl.gva.es/lexicval/dnv?paraula=aquest). |
| `sampleItemName` | Cafè i torrada | Café i torrada | «Un café curt» ([AVL DNV, café](https://www.avl.gva.es/lexicval/dnv?paraula=caf%C3%A9)); «Llesca de pa torrat» ([AVL DNV, torrada](https://www.avl.gva.es/lexicval/dnv?paraula=torrada)). An AVL lookup for [cafè](https://www.avl.gva.es/lexicval/dnv?paraula=caf%C3%A8) also returned the headword `café`. |
| `receiptSampleItems` | Pa amb tomàquet | Pa amb tomaca | «tomaca (o tomata)» [AVL fruit and vegetable glossary](https://www.avl.gva.es/wp-content/uploads/2023/03/372-13_tripticfruites.pdf). |
| `receiptSampleItems` | Pastís de préssec | Pastís de bresquilla | «bresquilla (o préssec)» [AVL fruit and vegetable glossary](https://www.avl.gva.es/wp-content/uploads/2023/03/372-13_tripticfruites.pdf). Either form is attested. |
| `takeawayGoods` (added 2026-12-05, A1884) | Menjar i beguda per emportar | Menjar i beguda per a emportar | The same «per a emportar» source as `takeAway` above; the rest of the phrase is the Catalan label's. |

Recommend the five overrides above the A1884 row (that row's `takeawayGoods` override is built) and keep `Lliurat` for `cashTendered`. The AVL
defines `lliurar` using «Entregar» in its first sense, which supports the inherited label.
[AVL lliurar](https://www.avl.gva.es/lexicval/dnv?paraula=lliurar)

Both demonstratives are normative. Keep the choice labelled Valencian or Valencià. The AVL describes
the language variety as «Varietat d'esta llengua parlada a la Comunitat Valenciana».
[AVL valencià](https://www.avl.gva.es/lexicval/dnv?paraula=valenci%C3%A0)

Review the full current Catalan resource for inheritance before enabling the Valencian choice.
The later terms below are review families. Their source examples support the cited words.
Complete sentence, abbreviation, placeholder and sample-item parity remain open across the map.

| Current family | Evidence for inheritance and remaining review |
| --- | --- |
| Invoice and corrective headings, taxable base and tax columns | AEAT's Valencian invoice examples above support the invoice headings and VAT acronym. Review the corrective, simplified/replacement and full-invoice headings as printed, along with the tax and price-column abbreviations. |
| Payment and refund slips, amount due, bank transfer and notices | The form uses «justificant de pagament» and «transferència bancària». Review the compact slip headings, card entry methods, refund notice and the amount owed in context. [DOGV 8572, AVAP Annex V](https://dogv.gva.es/datos/2019/06/17/pdf/2019_5580.pdf) |
| Payments on account, line units, guest labels and samples | The AVL gives «Pagament anticipat, a compte, al comptat». Check full messages with actual table, receipt and date placeholders. Review preview samples and country/address labels as their own resources. Venue-provided names remain sourced from the sale and content data. [AVL pagament](https://www.avl.gva.es/lexicval/dnv?paraula=pagament) |

### Galician · 18 historical C113 labels

| C113 key | Waitron wording | Official excerpt and assessment |
| --- | --- | --- |
| `nif` | NIF | “NIF” in the [Xunta DOG accounting form](https://deporte.xunta.gal/sites/w_deport/files/documentacion/corresponsables.pdf), p. 32627. Match. |
| `invoice` | Factura | “Sempre que compro algo pido a factura.” [RAG: factura](https://academia.gal/dicionario/-/termo/factura). Match. |
| `date` | Data | “A carta leva data do dous de xaneiro.” [RAG: data](https://academia.gal/dicionario/-/termo/data). Match. |
| `order` | Pedido | “Fixeron un pedido de dez libros” [RAG: pedido](https://academia.gal/dicionario/-/termo/pedido). Match. |
| `base` | Base | “a base impoñible” in [RD 1619/2012, Galician BOE, art. 6.1.f](https://boe.es/boe_gallego/dias/2012/12/01/pdfs/BOE-A-2012-14696-G.pdf). Match as a compact tax column. |
| `vat` | IVE | “IVE incluído” in the [Xunta DOG accounting form](https://deporte.xunta.gal/sites/w_deport/files/documentacion/corresponsables.pdf), p. 32627. Match. |
| `total` | TOTAL | “O total ascende a corenta euros.” [RAG: total](https://academia.gal/dicionario/-/termo/total). Match. |
| `cash` | Efectivo | “Nesa tenda só cobran en efectivo.” [RAG: efectivo](https://academia.gal/dicionario/-/termo/efectivo). Match. |
| `change` | Cambio | “Queda co cambio.” [RAG: cambio](https://academia.gal/dicionario/-/termo/cambio). Match in the cash sense. |
| `card` | Tarxeta | “Pagou a estancia no hotel con tarxeta de crédito.” [RAG: tarxeta](https://academia.gal/dicionario/-/termo/tarxeta). Match. |
| `tip` | Propina | “Dálle unha propina ao camareiro.” [RAG: propina](https://academia.gal/dicionario/-/termo/propina). Match. |
| `charged` | Cobrado | “Cobroulle mil euros pola reforma.” [RAG: cobrar](https://academia.gal/dicionario/-/termo/cobrar). Regular masculine past participle. |
| `refund` | Devolución | “A devolución do pagamento” [RAG: devolución](https://academia.gal/dicionario/-/termo/devoluci%C3%B3n). Match. |
| `comp` | Invitación | “Agasallar [alguén] con algo grato, correndo os gastos a conta do que agasalla.” [RAG: invitar](https://academia.gal/dicionario/-/termo/invitar) and “a invitación que me fixo” [RAG: invitación](https://academia.gal/dicionario/-/termo/invitaci%C3%B3n). The noun is standard. Historical accounting label only, removed from the current map. |
| `discount` | Desconto | “Que desconto che fixeron?” [RAG: desconto](https://academia.gal/dicionario/-/termo/desconto). Match. |
| `reference` | Ref. | “ref. referencia” [Digalego Xunta abbreviations](https://digalego.xunta.gal/gl/abreviaturas). Match. |
| `duplicate` | DUPLICADO | “«duplicado»” in [RD 1619/2012, Galician BOE, art. 14.4](https://boe.es/boe_gallego/dias/2012/12/01/pdfs/BOE-A-2012-14696-G.pdf). Match. |
| `practice` | PROBA - SEN COBRO REAL | “Realizan diversas probas para obter un produto final” [RAG: proba](https://academia.gal/dicionario/-/termo/proba), “Efectuou o cobro” [RAG: cobro](https://academia.gal/dicionario/-/termo/cobro) and “mundo real” [RAG: real](https://academia.gal/dicionario/-/termo/real). Composed product copy, now split across two keys. |

The proposed live wording stays as printed. The cited verb supports the participle
`Cobrado`. The practice banner is composed from dictionary-supported words and needs a read
in context. The source for `Invitación` supports the noun and the complimentary sense of the
verb. Use as a till line heading remains open and the historical key has retired.

### Basque · 18 historical C113 labels

| Field | C113 Basque | Short source quotation | Decision |
| --- | --- | --- | --- |
| nif | IFZ | “IFZ” [Bizkaia simplified invoice guide](https://www.bizkaia.eus/fitxategiak/05/Ogasuna/guregida/dokumentuak/enlaces/FACTURA%20SIMPLIFICADA%20EUS.pdf) | Keep. The guide prints the same initialism. |
| invoice | Faktura | “faktura” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=17511) | Keep. |
| date | Data | “Urtearen, hilaren eta egunaren adierazpen zehatza” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=11274) | Keep. |
| order | Eskaera | “Eskaera-zk.” [Elhuyar commercial order form, ‘Eskaera-agiria’](https://www.elhuyar.eus/sites/default/files/pd/dd37ec68589da3b6f89f140e521dde0554c1ee8f.pdf) | Keep. Eskaera is used for a commercial order in the form. |
| base | Oinarria | “Oinarri edo kuotak konpentsatzeko” [Euskaltzaindia, fiscal example](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=36386) | Keep as the short receipt heading. The definite suffix is -a. |
| vat | BEZ | “BEZ (Balio Erantsiaren gaineko Zerga)” [Bizkaia Batuz FAQ](https://www.batuz.eus/eu/ohiko-galderak?kat=01&pageQuantity=50) | Keep. |
| total | GUZTIRA | “Osagai guztiak batuz edo zenbatuz” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=21013) | Keep. The entry defines the total as the sum or count of all parts. |
| cash | Eskudirua | “eskudiru” and “cash” [Terminology Committee banking glossary, entry 317](https://www.euskadi.eus/contenidos/informacion/terminologia_plangintza_lanak/eu_def/adjuntos/BANKA.pdf) | Keep. The definite suffix is `-a`. |
| change | Itzulia | “Ordaindu duenari dagokion xehea eman” [Euskaltzaindia, itzuli as a verb](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=26031); “Salerosketetan, itzultzen den diru xehea” [Euskaltzaindia, atzerako as a noun](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=5290) | Propose Atzerakoak. The Academy uses the definite plural in its sales example and its itzuli noun entry has no cash-change sense. |
| card | Txartela | “VISA txartela” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=44014) | Keep. |
| tip | Eskupekoa | “bezeroak prezioaz gainera sari gisa ematen dion” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=16035) | Keep. This is the service-tip sense of the lemma. |
| charged | Kobratua | “Hiru balio zuena lau kobratu” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=28647); “kobratutako printzipala” [Basque official gazette](https://www.euskadi.eus/bopv2/datos/2024/09/2404448e.pdf) | Keep as a clipped receipt heading. Evidence is the verb and an inflected usage. |
| refund | Itzulketa | “Zerga Agentziak bizkortu egingo ditu itzulketak” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=26047); “Diru-itzulketa” [Kontsumobide](https://www.kontsumobide.euskadi.eus/prentsa_oharra/2020/bidaia-konbinatuei-buruzko-arau-berria-martxoaren-31ko-112020-errege-dekretu-legean/webkon01-kb2contm/eu/) | Keep. |
| comp | Gonbidapena | “Gonbidapena onartu dugu” [Euskaltzaindia](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=20316) | Historic only. This source supports invitation generally. I found no official evidence of this standalone heading for a complimentary restaurant item; there is no comp key today. |
| discount | Deskontua | “deskontu” and “discount” [Terminology Committee marketing glossary, entry 81](https://www.euskadi.eus/contenidos/informacion/6503/eu_2415/adjuntos/Merkataritza%20eta%20marketina.pdf) | Keep. The definite suffix is `-a`. |
| reference | Erref. | “erref.” / “erreferentzia” [Terminology Committee abbreviation guide](https://www.euskadi.eus/contenidos/informacion/terminologia_plangintza_lanak/eu_def/adjuntos/Laburtzapenen_DF.pdf) | Keep. |
| duplicate | BIKOIZKARIA | “«kopia» direla” [Bizkaia 4/2013 art. 14.4](https://www.bizkaia.eus/documents/880307/15187815/eu_4_2013.pdf/63485974-fc70-e212-b775-f3982a3d751b?t=1759216320069#page=13); “«duplicado»” [national RD 1619/2012 art. 14.4](https://www.boe.es/eli/es/rd/2012/11/30/1619/con#a14) | Propose KOPIA for the Basque wording, subject to compliance review of the required common-territory mark. The Bizkaia translation is evidence for Basque vocabulary. |
| practice | PROBA - BENETAKO KOBRANTZARIK GABE | “zerbaitetarako gai dela ikusteko egiten den saioa” [Euskaltzaindia, proba](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=39737); “Egiazkoa” [benetako](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=8080); “Kobratzea” [kobrantza](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=28645); “Dirurik gabe” [gabe](https://www.euskaltzaindia.eus/index.php?option=com_hiztegianbilatu&task=bilaketa&Itemid=189&lang=eu&entryId=18308) | The current resource splits PROBA and BENETAKO KOBRANTZARIK GABE. These sources support the component forms and the `-rik gabe` pattern. The product banner as a whole needs a Basque speaker’s read. |

Stage 1 uses `Atzerakoak` for cash change. Keep the distinction from the refund heading
`Itzulketa`. The Bizkaia source supports `KOPIA` as Basque duplicate vocabulary. Hold the
existing duplicate wording until the fiscal reviewer confirms the mark for the national regime.
The Spanish text of the same Bizkaia article uses «duplicado». The BOE original publication gives
Catalan and Galician editions. Its listed editions do not establish Basque wording for the
national decree. [Bizkaia Spanish edition](https://www.bizkaia.eus/Ogasuna/Zerga_Arautegia/Indarreko_arautegia/pdf/ca_4_2013.pdf?idioma=CA),
[BOE original publication](https://www.boe.es/diario_boe/txt.php?id=BOE-A-2012-14696). Read the split practice banner on an actual receipt with
a Basque reviewer, including the existing date on a 58 mm roll.

## Interface and kitchen evidence at the engineering baseline

Baseline `c7278f11204fb5ad40f66e9dc9bf75e59cc86911`. The interface-code list and the wording
selectors both need attention. Extending the supported list alone would allow preferences the
binary selectors would still render in English.

| Surface | Present path and what to change |
| --- | --- |
| Supported list and chooser | `packages/shared/src/locales.ts` supplies `SUPPORTED_LOCALES`, the derived code type/list, write validation and person/venue fallback. `packages/ui/src/components/wt-language-chooser.ts` reads the list. Dashboard and till also receive locale choices and a login default from `apps/server/src/me-api.ts` and `till-session-routes.ts`. Coordinate those entry points with the preference guards in `apps/dashboard/src/dashboard-app.ts` and `apps/till/src/till-app.ts`, the locale controllers and document language in `packages/ui/src/page-language.ts`. Use `packages/shared/src/locales.test.ts`, `packages/ui/src/components/wt-language-chooser.test.ts` and each app's `locale-controller.test.ts`. |
| Browser matching and saved preference | `apps/setup/src/i18n/match-browser-locale.ts` drops subtags and walks browser order. `apps/server/src/login-locale.ts` uses `accept-language.ts` for weights, order and q=0, but groups by the first subtag. Reuse the canonical-tag matching behavior in `packages/shared/src/language-match.ts` where it fits. Keep the existing venue/English defaults and the signed-in precedence in `apps/server/src/session-locale.ts`. Test exact `ca-ES-valencia` versus `ca-ES`, a regional base fallback, unequal weights, an equal-weight tie, and `ca-ES-valencia;q=0, ca;q=1, *;q=0.5`. This last header can choose Catalan and must exclude Valencian. Add a setup/server pair for an ordered list with the same preferences. Use `match-browser-locale.test.ts`, `login-locale.test.ts` and shared `language-match.test.ts`. |
| Setup and provisioning | `apps/setup/src/setup-app.ts` has a binary `setupLocale` for the initial owner forms, errors and setup components. Trace it into `screens/initial-owner-strings.ts`, `initial-setup-strings.ts`, the six imported catalogue groups and the independent working-language field in `screens/venue-screen.ts` and `api/client.ts`. `apps/server/src/setup-provision-input.ts` accepts only en/es for `staffLanguage` and takes the owner's interface locale from the header and geographic fallback. `packages/provisioning/src/venue-plan.ts` validates the person locale and seeds staff wording. `packages/module/src/provisioning.ts` also pins en/es on the starter-module options. Follow `cli.ts` to that same planner and the setup request's explicit choice to the person write. `packages/identity/src/profile.ts` and `staff.ts` validate profile, managed-person and self-service writes, including the till session route. `packages/db/src/schema/identity/persons.ts` permits nonempty text or null. The interface expansion calls for writer changes on this path. Use `packages/identity/src/person-locale.test.ts` and `apps/setup/src/setup-app-first-fiscal.test.ts`. |
| Starter content | `packages/country-packs/src/starter-languages.ts` pins `es`, `ca`, `ca-ES-valencia`, `gl` and a separate binary staff language. Its staff default currently strips subtags. Follow the values through `packages/provisioning/src/starter-content.ts` and the owning modules' `starter-content.ts` files, including menu, venue-service and adjustments. `packages/country-es/src/spain.ts` supplies the starter course identities and geographic content preferences. Add Basque words and make every selected content language, including the exact Valencian tag, available in starter names. Check both multilingual names and one-language staff names in `packages/country-packs/src/starter-languages.test.ts`, `packages/provisioning/src/starter-content.test.ts` and `packages/venue-service/src/starter-language.test.ts`. |
| App and module copy | The three `src/i18n/strings.ts` and `t.ts` pairs own core strings. Setup and till currently select a full locale table and fall back per key to English. Dashboard and modules use `packages/dashboard-kit/src/i18n.ts`. Its `registerCatalogue` takes en/es, and `t` and `pickLocale` remove subtags. Extend these existing entry points and the module-local `strings.ts` and name tables they serve. Check dashboard/till `codes.ts`, dashboard `alert-messages.ts` and domain tables, till staff notices/allergens/help, `packages/dashboard-modules/src/i18n/module-labels.ts`, inline public-module/form words and fiscal/setup wording. Translate refusal text beside the same fields with the same parameters. |
| Kitchen | `apps/server/src/i18n/kitchen-ticket.ts` defines en/es ticket words and uses the shared `wordingLanguage` helper. `kitchen-allergy.ts` and `kitchen-late-send.ts` in the same directory own companion words. `apps/server/src/kitchen-language.ts` maps the main content language to ticket wording, then finds a formatting locale from the UI list using `Intl.Locale().language` and country. Follow it into `kitchen-ticket-plan.ts`, `kitchen-ticket-items.ts`, `kitchen-ticket-reprint.ts`, corrections, moves and the separate collection slip in `receipt-print.ts`. Use the available kitchen resources for tickets even while a related staff option is hidden. Keep the exact Valencian tag available to the name and wording lookups. The venue-settings read supplies `configuredKitchenLanguage` to dashboard `venue-languages-panel.ts`, which also predicts the draft kitchen language. Render the configured and draft previews against the same available wording. Use `kitchen-language.test.ts`, `kitchen-language.boundaries.test.ts`, `kitchen-ticket.language.test.ts`, `kitchen-ticket.allergy.test.ts` and dashboard `venue-languages-panel.test.ts`. |
| Content and the guest menu | `packages/shared/src/content-languages.ts` checks presentation names by base language before Intl. Spain supplies Valencian's name only in EN/ES in `spain.ts`. Trace the shared display helper into the dashboard Languages panel and till receipt/reprint picker and give Valencian its own label in the new interface languages. `packages/shared/src/i18n/guest-menu.ts` already has EN/ES/CA/GL wording columns, using `matchLanguage`. Check the Basque and Valencian guest wording in the customer-menu entry point. Keep guest menu wording, product presentation names and snapshot language independent of the person's interface. |
| Server pages and guides | `apps/server/src/connection-bootstrap-page.ts` selects en/es for the public bootstrap. Check trust, cloud callback, recovery, restricted/waiting/start-again, old-box and public fiscal pages, the till fallback page in `apps/till/src/offline-worker.ts`, and the public help renderer in `guide-pages.ts`. Dashboard and till `src/help-guide.ts` and the module help helpers build links. `guide-catalogue.ts` admits only en/es today. Reuse its page identifiers and existing fallback notice. Render shared Catalan for Valencian guides with distinct pages only where wording needs it. Exercise public boot modes and link/anchor parity in `connection-bootstrap.test.ts`, `guide-content.test.ts`, `guide-pages.test.ts` and `scripts/guide-links.test.ts`. |
| Messages, documents and display helpers | Inspect server `src/i18n/` account, attendance, security, box and report emails, invoice notices, drawer-close ticket, accountant/attendance/tax-office and personal-data exports. Follow explicit locale params from route/job to formatter and cover each selector's fallback. Check dashboard export dialogs, setup's recovery pack and module-local reporting/fiscal wording. Verify document language and read examples of dates, relative times and singular/plural messages in each locale. `packages/ui/src/components/wt-relative-time.ts` passes a locale to Intl and till `t.ts` has keyed singular/plural pairs. Keep those semantics and numeric precision as covered by existing tests. Retain locale-agnostic error/event codes, saved documents, and stored plain text. |

The implementer can refresh the exact-code consumer set with
`rg -l 'SUPPORTED_LOCALES|SUPPORTED_LOCALE_CODES|isSupportedLocale|assertSupportedLocale|SupportedLocale' apps packages`.
Run a second scan for en/es map shapes, ternaries, first-subtag extraction and guide language
branches. The second scan finds sites independent of the supported list, including screens
whose provider expects a language parameter. On the baseline, this exact union scan matched
111 `.ts` or `.mjs` files, or 69 when excluding `*.test.*` and `testing/`. The matches include
deliberately limited contracts. Follow each hit to its caller before changing it.

```sh
rg -l '"en"\s*\|\s*"es"|"es"\s*\|\s*"en"' apps packages scripts --glob '*.{ts,mjs}'
```

Setup contribution boundaries include `packages/module/src/setup-contract.ts`,
`packages/module/src/initial-setup.ts` and `packages/dashboard-modules/src/setup-contract.ts`.
Dashboard exports use `packages/dashboard-kit/src/contract.ts`. Kitchen notices use
`packages/shared/src/kitchen-notice-types.ts`. Export and attendance boundaries include
`packages/module/src/personal-data.ts`, `packages/shared/src/record-export-types.ts` and
`packages/workforce/src/attendance-contract.ts`. Change each contract with its consumers when the
corresponding surface gains wording.
An EN/ES-only upstream provider argument or fixed legal text needs its own source and boundary.

### Staff allergen wording checked on 10 December 2026

| Staff label | Source wording | Use in Waitron |
| --- | --- | --- |
| Cereals que continguin gluten | «Cereals que continguin gluten i productes derivats» ([Generalitat de Catalunya, food information guide, §3](https://agricultura.gencat.cat/web/.content/04-alimentacio/etiquetatge-obligatori-aliments/enllacos-documents/fitxers-binaris/guia-breu-informacio-alimentaria-establiments-restauracio-aliments-no-envasats-envasats-llocs-venda-13-05-2015.pdf#page=5)) | Same staff group name in both languages, without the guide’s reference to derivatives. |
| Diòxid de sofre i sulfits | «Diòxid de sofre i sulfits en quantitats superiors a 10 mg/kg» ([Generalitat de Catalunya, food information guide, §3](https://agricultura.gencat.cat/web/.content/04-alimentacio/etiquetatge-obligatori-aliments/enllacos-documents/fitxers-binaris/guia-breu-informacio-alimentaria-establiments-restauracio-aliments-no-envasats-envasats-llocs-venda-13-05-2015.pdf#page=5)) | The shared staff group name omits the guide’s concentration threshold. |
| Nous de macadàmia o d’Austràlia | Editorial wording carried from the kitchen ticket. | Valencian retains «Anous». |

### Till schedule and department wording checked on 14 December 2026

| Till wording | Source wording | Use in Waitron |
| --- | --- | --- |
| «Torn», «canvi de torn» | «torn de matí» and «canvis de torn» in [TERMCAT’s labour dictionary](https://termcat.cat/ca/diccionaris-en-linia/5/ca/T) and its [working-time entry](https://termcat.cat/ca/diccionaris-en-linia/5/ca/H). | Name the shift and the offer to swap it. |
| «Absència», «baixa mèdica», «vacances», «permís», «permís sense sou» | «l’absència per un motiu de salut» and «baixa mèdica» in [Canal Salut](https://canalsalut.gencat.cat/ca/salut-a-z/a/avaluacions-mediques/baixa-medica/). The [Valencian staff guidance](https://www.san.gva.es/va/web/recursos-humans/regim-juridic-jornada-drets-i-obligacions) uses «els permisos, les llicències i les vacances». The [Valencian gazette](https://dogv.gva.es/datos/2013/04/19/pdf/2013_3645.pdf#page=11) and [Catalan Health Institute](https://ics.gencat.cat/web/.content/Documents/transparencia/Instruccions/03_22.pdf#page=2) both use «permís sense sou». | Propose «Vacances», «Baixa mèdica», «Permís» and «Permís sense sou» for the four existing absence types in both locales. Lane K can use these labels for the Dashboard. |
| «Ofereix» / «Oferix», «Introdueix» / «Introduïx» | The [Catalan employment service](https://serveiocupacio.gencat.cat/ca/soc/ambits-actuacio/intermediacio-laboral/serveis-dintermediacio-en-les-oficines-de-treball/) uses «empreses que ofereixen llocs de treball». Valencian public services use «oferix una resposta» in [IVASS](https://www.ivass.gva.es/Actualitat/Actualitat-detall.html?name=EstanciasVacacionales_Verano2026) and «Introduïx el teu DNI» in [PROJOVE](https://projove.gva.es/projove/carnet/va/registro). The till’s existing drawer form already uses «Introdueix» / «Introduïx». | Use the regional endings in shift offers and the reason field. |
| «Traspàs», «compte» | The [IEC dictionary](https://dcvb.iec.cat/results.asp?word=traspas) gives «Acció i efecte de traspassar». The till’s transfer menu and notices already use «Traspàs entrant d’un compte». | Carry the existing till terms into the transfer forms and help. |

### Galician schedule and department wording checked on 14 December 2026

| Till wording | Source wording | Use in Waitron |
| --- | --- | --- |
| «Quenda», «cambio de quenda», «ausencia», «vacacións» | The [Dicionario de recursos humanos](https://publicacions.academia.gal/index.php/rag/catalog/download/236/232/123?inline=1#page=115) gives «quenda de traballo» for shift. [Oficina Económica de Galicia](https://oficinaeconomicagalicia.xunta.gal/menos-xestion-e-mais-autonomia-para-o-equipo-co-portal-do-empregado/) uses «solicite vacacións ou permisos» and «horarios, quendas e ausencias». | Use «quenda» for a work shift and «quenda de pratos» for a held course in order help. «Ausencia» covers all four time-off types. |
| «Baixa médica», «Permiso», «Permiso sen soldo» | [Sergas](https://www.sergas.gal/Humanizacion/Documents/27/PREGUNTAS%20FRECUENTES_gal_V6_Febreiro%202024.pdf#page=151) uses «baixa médica». The [RAG dictionary](https://academia.gal/dicionario/-/termo/permiso) defines the third sense of «permiso» as «Autorización para deixar temporalmente o traballo». The [Diario Oficial de Galicia](https://www.edu.xunta.gal/centros/cifpmontecelo/system/files/AnuncioG0003-161219-0007_gl.pdf#page=36) uses «permiso sen soldo». | Use these labels for sick leave, leave and unpaid leave. |
| «Traspaso», «conta», «mostrador» | The till already shows «Traspaso entrante dunha conta» and names the Counter «Mostrador». | Use the same words in the form, help and refusal for a department without a receiving desk. |
| «Rolda» | For «ronda», the [RAG dictionary](https://academia.gal/dicionario/-/termo/ronda) gives «Forma máis recomendable: rolda». | Use «rolda» for the Counter round that was sent before a read failed, as the watcher specified at 20:24. Include the term in the Galician wording review. |

### Galician receipt language names and discount terms checked on 14 December 2026

| Till wording | Source wording | Use in Waitron |
| --- | --- | --- |
| Castelán, Catalán, Valenciano, Galego, Éuscaro | The [Xunta language-code table, p. 46](https://ficheiros-web.xunta.gal/transparencia/normativa-tramitacion/cmatv/CMATV-documento-especificacions-produto.pdf#page=46) lists «español ou castelán», «catalán - valenciano», «galego» and «éuscaro». | Choose Castelán for Spanish. Label Catalan and its Valencian variant separately, using Valenciano from the combined entry. Name all five choices in the receipt and reprint pickers. |
| «Desconto», «de balde», «cancela», «anular» | The Real Academia Galega defines [desconto](https://academia.gal/dicionario/-/termo/desconto) as «Acción de descontar», [de balde](https://academia.gal/dicionario/-/termo/balde%2C%20de) as «Gratis», and gives «anular» as a synonym for [cancelar](https://academia.gal/dicionario/-/termo/cancelar). | Use «desconto» for a reduction, «de balde» for free dishes, «cancela» for a dish and «anular» for the original receipt. |

### Galician staff allergen wording checked on 12 December 2026

| Staff label | Source wording | Use in Waitron |
| --- | --- | --- |
| Cereais con glute; Avea | «Cereais con glute» and «avea» ([A Coruña municipal markets’ food information guide, p. 14](https://www.coruna.gal/descarga/1453681380097/GUIA_BBPP_MERCADOS_GALL_2.pdf#page=15)) | The shared staff lookup keeps the kitchen ticket’s group and oat names. |
| Dióxido de xofre e sulfitos | «Dióxido de xofre e sulfitos» ([A Coruña guide, p. 14](https://www.coruna.gal/descarga/1453681380097/GUIA_BBPP_MERCADOS_GALL_2.pdf#page=15)) | Matches the kitchen ticket. |
| Noces de macadamia ou de Australia | «noces macadamia ou noces de Australia» ([A Coruña guide, p. 14](https://www.coruna.gal/descarga/1453681380097/GUIA_BBPP_MERCADOS_GALL_2.pdf#page=15)) | The staff phrase retains both names from the kitchen ticket. |
| Altramuces; Cebada; Anacardios; Castañas de Pará | «Altramuces», «cebada», «anacardios» and «castañas de Pará» ([Servizo Galego de Saúde, food labelling guide, p. 16](https://www.sergas.gal/gal/documentacionTecnica/docs/SaudePublica/Alimentos/Guia%20de%20indicacions%20obrigatorias%20no%20etiquetado%20dos%20produtos%20alimenticios.pdf#page=16)) | Staff screens and kitchen tickets use the guest names for these four terms (owner, 12 December, “Health words everywhere (Recommended)”, relayed by the watcher at 12:37 in the Lane E questions). |

The Servizo Galego de Saúde guide on p. 16 uses «avena» where A Coruña’s guide uses «avea».
Waitron keeps «Avea» for oats.

### Galician access-role wording checked on 15 December 2026

| Dashboard label | Source wording | Use in Waitron |
| --- | --- | --- |
| Persoal | «Conxunto de persoas que traballan nunha mesma empresa, establecemento etc.» ([Real Academia Galega, sense 4](https://academia.gal/dicionario/-/termo/persoal)) | Names the built-in Staff role. |
| Supervisor | «SUPERVISOR DE VENTAS» ([Xunta de Galicia, Expourense plan, p. 6](https://ficheiros-web.xunta.gal/transparencia/plans/antifraude/emprego-comercio-emigracion/plan-especifico-antifraude-expourense.pdf#page=9)) | Uses the role name from the job title. |
| Responsable | «póñase en contacto co responsable da sección» ([Real Academia Galega](https://academia.gal/dicionario/-/termo/responsable)) | Names the built-in Manager role. |
| Administrador | «Perfil “Administrador”» with «permisos completos na aplicación» ([Xunta education resource-management manual, p. 8](https://centros.edu.xunta.gal/ceipagandara/aulavirtual/file.php/2/manual_aplicacion_recursos.pdf#page=8)) | Names the built-in Admin role. |
| Integrado | «Incorporar [a unha cousa, a un todo]» ([Real Academia Galega, integrar, sense 2](https://academia.gal/dicionario/-/termo/integrar)) | Qualifies the translated built-in name when a venue role shares it. |

### Galician Appearance wording checked on 15 December 2026

The sample product in the Galician preview is «Limonada de flor de sabugueiro con gas».
The [RAG dictionary](https://academia.gal/dicionario/-/termo/sabugueiro) describes the plant as having «flores pequenas e brancas».
The card uses «Deseño» for the venue’s planned look. The
[RAG dictionary](https://academia.gal/dicionario/-/termo/dese%C3%B1o) includes the sense
«Esbozo ideal ou descrición mediante palabras dunha cousa».

### Producing and checking words

Use agents to draft translations against the current English keys in the owning app or module.
Give each draft the screen or ticket context and the corresponding English and Spanish source.
The implementing lane reviews rendered wording and checks completeness before exposure. Invite
native readers to check naturalness when available, and fix wording from staff reports as it
comes in. The [owner's recorded direction](../../backlog/languages.md#the-translations-need-a-native-or-official-check)
keeps a full native-speaker read optional for launch. For Valencian, review shared Catalan alongside the short set of overrides, including formal register and
regional vocabulary in context. Treat catalogue fallback as a runtime backstop. Coverage checks
must see a complete base catalogue and distinguish inherited keys from blank or missing text.
Check the same placeholder names, plural branches, markup balance, links and guide heading IDs.
Run a representative setup, sign-in, dashboard setting and till sale in each new language. Look
for unintended EN/ES fallback, clipped words, accessible language and intact formatting.

### Scale and file impact

The Lane K receipt `catalogue-counts.txt` lists the counts by file on the baseline. To
reproduce the census, start with `git ls-files apps packages`. Take `.ts` files under `src/`,
excluding declarations, `testing/` and the `.test.ts`, `.fixture.ts`, `.test-support.ts` and
`.test-helpers.ts` suffixes. This selected 3,591 paths. Parse each with TypeScript's
`createSourceFile` and visit object literals. Count a string literal, string template or arrow
function as one leaf, walking property initializers and array members and leaving spreads and
references to their owning file. For named tables, count `en`, names ending in `En` and names
starting `EN_` in `i18n/strings/` or the `strings.ts` files of i18n, Dashboard Kit, dashboard
modules, the fiscal custodian or setup. Count the kit's shared table in its owner. In the
separate pair scan, take the English side of each object with explicit `en` and `es` or
`en-GB` and `es-ES` properties. Record reference-only pairs as file matches with no leaf count.
Keep the groups separate because some pairs represent demo content or text outside this rollout.

| Group | English literal leaves | Matched files and rollout estimate |
| --- | ---: | --- |
| Dashboard app, till and setup | 4,486 dashboard, 2,466 till, 899 setup. Sum 7,851 before the dashboard spread. | Nine app source files. Setup's seven are its root (8 leaves) and six imports (891). |
| Dashboard shared spread | 13 | One owner, `packages/dashboard-kit/src/strings.ts`. The dashboard's only spread in English is `TABLE_CUSTOMISATION_STRINGS.en`, the same object the kit preloads. Count its leaves once. |
| Named module catalogues | 2,007 | Nine counted files. Adjustments 173, bookings 31, fiscal dashboard 303 and custodian 101, media 136, Stripe 20, SumUp 26, staffing 220 and venue-service 997. |
| Peripheral and inline copy | 2,893 matches in the pair scan | 92 matched files. These include duplicates of scope already listed, receipt/demo and unrelated text, leaves in local maps, and identifier-pair matches. By app directory, server has 860 leaves across 43 matches, dashboard 814 across five, till 359 across five, setup 66 across three. The remaining 794 leaves are spread across 36 package files. Cases using expressions, inline text and other shapes can escape the scan. Curate by surface before costing them. |
| Kitchen ticket, allergy and late-send | 34 + 35 + 2 = 71 | Three server files. Ticket English is a named constant and the pair scan sees its identifier rather than those 34 leaves. Allergy and late-send are already in that scan. |
| User guides | 24 matched EN/ES page pairs | 48 checked-in Markdown files across both current languages. |

For the 19 measured app, kit and module owners, 9,871 observed English leaves imply about
29,613 base target slots across Catalan, Galician and Basque if translating each once. Every
variable Valencian phrase adds one override. These are workload units before reusing already
translated text and before counting remaining peripheral strings. Slot counts include literal
leaves with identical text and have no implication for hours or number of distinct phrases.

Use one typed file per new base language for each of the two large app catalogues, Dashboard
and Till, under `i18n/strings/`. Setup uses that directory for topic files that hold multiple
languages. The new large tables would be grouped by language. This gives six new files.
Translate setup's seven smaller tables and the module tables in place. Add Valencian overrides
beside their Catalan owners. Split any module files that would exceed their recorded caps.
The 19 counted catalogue owners and 92 paired files identify work in existing files. These sets
can overlap, and the locale, receipt, kitchen, API, help and test paths add other existing files.

Use three new base guide trees with 24 checked-in pages each, and add `V` Valencian Markdown
pages where actual language differences require a separate page (`0 ≤ V ≤ 24`). This model
adds `78 + V` source files before cap-driven splits and any new tests. For the existing guide build, run
`node apps/server/scripts/copy-migrations.mjs <private-scratch>`. The baseline run produced
`{es: 24, en: 24}` under `<private-scratch>/guide`, with 24 matching basenames.
`apps/server/package.json` invokes that script in the server build. It copies source Markdown to
`apps/server/dist/guide`, and `deploy/Dockerfile` copies those files to `/app/guide`. That
adds `72 + V` guide files to that build tree and the same number to the image's guide tree.
`guide-pages.ts` renders HTML on request. The catalogue inputs are checked-in TypeScript and
go into the existing app/server build outputs. This design adds zero checked-in generated
catalogues. Bundle chunk and asset counts are build-tool output, to be measured on each changed
production build.

## Owner decisions before the product slices

The owner answered in the campaign decision picker on 30 November 2026 at 19:28
(`20261130-1922-K-c125-rollout.md`, relayed verbatim in Lane K `questions.md` at 19:28).
The watcher cleared the receipt plan at 21:23.

1. **“Suggest Spanish (Recommended)”.** Keep Spanish suggested in Alicante/Alacant, Castellón/Castelló
   and Valencia/València, and offer Valencian in the same list. Keep saved Spanish values and
   Catalonia's fixed Catalan default.
2. **“Catalan+Valencian first (Recommended)”.** Release Catalan and Valencian for staff as a group
   when complete, followed by Galician and Basque as each is ready.
