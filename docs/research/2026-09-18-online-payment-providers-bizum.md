# Online payment providers for a guest paying on their own phone — what they charge (2026-09-18)

**Date written:** 2026-09-18. **Status:** prices read from published pages; nothing tested.
**Every figure below is quoted from a provider's own public page on 2026-09-18.** No test payment was
made and no provider was asked for a quote, so this note prices the advertised product, not the deal
the deli would actually be offered. Two of the cheapest figures rest on an inference that is flagged
where it occurs.

**A provider's price is a table, not a number** — plan tier crossed with channel, crossed again with
card class. The first draft of this note learned that the hard way: it priced SumUp from the product
page for online payments, which quotes the default plan only, and so missed both the in-person rates
and the two paid plans. Every provider here should be assumed to have tiers nobody has read yet.

Written because the owner asked which service should take a payment from a diner's own phone, and the
first answer compared only the two providers already built into the tree — which is a question about
the repository, not about the market.

## Why this came up

The idea being priced: a waiter greeting a table hands over a QR code standing for that table's newly
opened tab. The diner scans it, sees the menu, orders, watches what has been served and what is still
coming, and settles the bill on their own phone at the end. Only the last of those — the payment — is
priced here. The rest is unbuilt and undesigned.

Two owner decisions were taken while framing it, both on 2026-09-18:

- **The diner's phone reaches us over the public internet**, through the venue's cloud instance —
  not over the restaurant's own wifi. This is what makes a hosted payment page workable at all: the
  provider has to be able to call us back to say the money arrived, and it can only do that if there
  is a public address to call.
- **Waitron does not have to pick one provider.** Several can be live at once, because
  `packages/payments` defines the provider seam and adapters plug into it independently. The owner's
  example: Mollie for Bizum, SumUp for the card reader in the room, and the online card case still
  open. So the shape of the answer is a routing table — one row per payment method and channel — and
  not a single winner. What running several providers actually costs is one merchant account and one
  settlement reconciliation each, plus one adapter to write and keep working.

## What the repository already has

`packages/payments` carries a second provider interface beside the card-reader one,
`AsyncPaymentProvider`, whose comment already describes this exact idea: the returned `url` is
_"the hosted payment page — presentation-agnostic, rendered as a QR at the table or sent as a link by
the app, never distinguished here"_. `packages/payments-stripe/src/hosted-provider.ts` implements it
against Stripe Checkout — it mints the page, writes an `initiated` row keyed to the working order,
verifies the inbound webhook signature and maps it to a neutral settled/expired result, with a
reconciler behind it that can refund one.

The gap is the one already recorded in this backlog under A6: the webhook `recordSale` hand-off. When
the provider says the diner paid, nothing yet turns that into a recorded, invoiced sale. **That work
sits behind the seam and is therefore provider-neutral** — it can be built against the Stripe adapter
that exists today without foreclosing a cheaper provider later.

## Bizum, online

| Provider | Published wording | Source |
| --- | --- | --- |
| Sipay | _"Bizum · Por transacción exitosa · Tarifa de servicio + 0,10 €"_ | `sipay.es/precios/` |
| Mollie | _"Bizum · Tarifas del adquirente + 0,10% + 0,10 €"_ | `mollie.com/es/pricing` |
| Stripe | _"Bizum · 1,5 % + 0,25 € por cargo realizado correctamente"_ | `stripe.com/es/pricing/local-payment-methods` |
| MONEI | _"Bizum is charged a flat 1.29% + €0.25 MONEI fee per successful transaction, plus a €0.17 acquiring fee"_ | `docs.monei.com/manage-account/monei-fees/` |
| SumUp | not offered — see below | `developer.sumup.com/api/checkouts/create` |

**SumUp cannot do Bizum.** Its checkout API enumerates every non-card method it accepts, and the list
is `BOLETO SOFORT IDEAL BANCONTACT EPS MYBANK SATISPAY BLIK P24 GIROPAY PIX QR_CODE_PIX APPLE_PAY
GOOGLE_PAY PAYPAL TWINT`. Bizum is absent. This is the schema, not marketing copy, so it is the
strongest evidence in this note.

**The pivot is that a Bizum payment costs a flat fee, not a percentage.** MONEI is the only provider
that publishes the underlying acquiring cost separately, and states it as a flat **€0.17** with no
percentage attached. Sipay and Mollie pass that cost through and add almost nothing on top, so their
Bizum pricing is close to flat. Stripe and MONEI charge a percentage on top of a cost that is not a
percentage.

**The inference, stated so nobody treats it as measured:** neither Sipay's _"tarifa de servicio"_ nor
Mollie's _"tarifas del adquirente"_ is published as a number anywhere either company writes. The
worked figures below assume both equal MONEI's published €0.17. That assumption is doing all the work
in the comparison, and it is exactly the sort of number a sales conversation moves. **A written quote
from Mollie settles it; nothing short of one does.**

On a €50 bill, under that assumption:

| Provider | Cost | As a share |
| --- | --- | --- |
| Sipay | ≈ €0.27 | ≈ 0.5 % (inferred) |
| Mollie | ≈ €0.32 | ≈ 0.6 % (inferred) |
| Stripe | €1.00 | 2.0 % (published) |
| MONEI | €1.07 | 2.1 % (published) |

Those inferred shares land on the 0.4–0.6 % that this repository's earlier Bizum research recorded for
the direct route, which is weak corroboration — two estimates agreeing is not a measurement, but a
disagreement would have been a reason to distrust both.

Bizum's own operational limits, per Mollie's method page: minimum €0.50, maximum €2 000, a four-minute
session timeout, refundable in full or part for 365 days, and — the line worth the most to a
restaurant — **"Chargeback risk: No"**. A card payment can be pulled back by the cardholder months
later; a Bizum payment cannot.

## Cards, online

Not every diner will use Bizum, so the card rate decides the rest. On a €50 bill:

| Provider | Spanish card | Card issued outside the EEA |
| --- | --- | --- |
| Mollie | €0.85 — _"Tarjetas de Consumo Doméstico 1,20 % + 0,25 €"_ | €1.88 — _"3,25% + 0,25 €"_ |
| MONEI | ≈ €0.87 — _"0,90% + 0,25 €"_ plus Interchange++ | ≈ €1.30–1.60 (interchange uncapped) |
| Stripe | €1.00 — _"1,5 % + 0,25 €"_ | €1.83 — _"3,15 % + 0,25 €"_ |
| SumUp | €0.98 — flat _"1,95 %"_ | **€0.98** — same flat rate |

Two traps in that table. **MONEI's headline is not all-in**: its own page says card payments _"also
include Interchange++ (scheme fees plus a 0.10% acquiring fee), deducted at settlement"_, and MONEI
additionally charges a platform fee of €0.15 per day, about €55 a year. The MONEI figures above are
therefore estimates, not quotes. And **SumUp's flat rate is its one real advantage**: it is the
cheapest option by a wide margin for a tourist's card, because it does not surcharge by card origin
the way every percentage-plus-fixed competitor does. How much that is worth depends on the deli's
actual card mix, which nobody has measured.

**SumUp's 1,95 % is its ONLINE rate, and it is the same on every plan** — the paid plans below change
only what happens in the room. `sumup.com/es-es/precios/` states it once per plan: _"1,95 % for online
payments (e.g. Payment Links, Bookings, or other digital products)"_.

## Cards, in person — and SumUp's plans

Added 2026-09-18 after the owner supplied SumUp's own pricing table. This section was missing from the
first draft, which priced SumUp from its online-payments product page and so recorded only one cell of
a six-cell table. Source for everything here: `sumup.com/es-es/precios/`.

SumUp sells three plans in Spain, plus a negotiated one:

| Plan | Monthly | In person, Spanish debit and credit | In person, premium / international / Amex | Online |
| --- | --- | --- | --- | --- |
| Pago por uso | €0 | 1,49 % | 1,49 % | 1,95 % |
| Pagos Plus | €19 | **0,75 %** | 1,49 % | 1,95 % |
| Tarifa Plana | €25 | **0 % up to €2 500/month, then 0,79 %** | 1,49 % | 1,95 % |
| A medida | negotiated | negotiated — offered from €10 000/month | negotiated | negotiated |

SumUp's own guidance on when a paid plan starts paying: Pagos Plus _"si procesas pagos por valor de
3200 € o más al mes"_, and custom pricing _"si tu negocio procesa 10 000 € o más al mes"_.

**My arithmetic, not SumUp's, on which plan a deli should be on.** Tarifa Plana overtakes
pay-as-you-go at about €1 680 a month of in-person Spanish card takings (€25 ÷ 1,49 %). It also beats
Pagos Plus at every volume a single restaurant will see — the two cross around €34 000 a month, far
past the €10 000 where SumUp starts offering negotiated rates. So the realistic choice is
pay-as-you-go for a very quiet venue and **Tarifa Plana for anything busier**, with a phone call
replacing both once card takings pass €10 000 a month.

Against Stripe Terminal, whose published in-person rates are _"1,4 % + 0,10 €"_ for EEA cards and
_"2,9 % + 0,10 €"_ outside it, on a €50 bill:

| | Spanish card | Tourist card |
| --- | --- | --- |
| SumUp, Tarifa Plana | €0 within the monthly allowance, then €0.40 | €0.75 |
| SumUp, pay-as-you-go | €0.75 | €0.75 |
| Stripe Terminal | €0.80 | €1.55 |

**This strengthens SumUp's claim on the card-present seat**, which is where the owner had already put
it. SumUp is cheaper than Stripe Terminal on a Spanish card even before the monthly plan, and half the
price on a tourist card, because it does not surcharge by card origin at all.

## Routing by bill size — does it pay?

Owner idea, 2026-09-18: _"we could even use sumup for lower bills and stripe for higher bills, if the
prices work out"_. The seam allows it — a routing rule is a routing rule. The arithmetic below is
mine, worked from the published rates above; the card-mix shares are assumptions, and the section
says where that matters.

SumUp charges a flat percentage online with no fixed fee, and everyone else charges a percentage plus
25 cents, so SumUp wins small bills and loses large ones. On a Spanish card, online:

| Bill | SumUp 1,95 % | Stripe 1,5 % + €0,25 | Mollie 1,20 % + €0,25 |
| --- | --- | --- | --- |
| €20 | **€0.39** | €0.55 | €0.49 |
| €35 | €0.68 | €0.78 | **€0.67** |
| €50 | €0.98 | €1.00 | **€0.85** |
| €100 | €1.95 | €1.75 | **€1.45** |

SumUp crosses Stripe at €55.56 and Mollie at €33.33.

**The card mix moves that crossover further than the bill size does.** SumUp's 1,95 % applies to every
card. Stripe's 1,5 % applies only to standard European cards — a premium European card is 2,8 % and a
card issued outside the EEA is 3,15 %, both plus the same 25 cents. So Stripe's effective rate depends
on who walks in, and with enough of them the crossover disappears:

| Assumed share of premium and non-EEA cards | Stripe's blended rate | SumUp crosses at |
| --- | --- | --- |
| none | 1,50 % | €56 |
| 5 % premium | 1,57 % | €65 |
| 10 % premium, 5 % non-EEA | 1,71 % | €105 |
| 15 % premium, 15 % non-EEA | 1,94 % | never |

Those four rows are illustrative mixes, not the deli's. **The deli's own mix is the thing to measure,
and it is a query against its card takings once it is trading, not a research question.** Until then,
any bill-size rule is tuned to a number nobody has.

**The constraint that caps how clever this can get.** The provider is chosen when the payment page is
minted — before the diner has picked anything. At that moment the AMOUNT is known, so routing on
amount works. The CARD CLASS is not known, and cannot be, so a tourist's card cannot be sent one way
and a Spanish card another. What is feasible is a method chooser on our own tab page — Bizum or card —
routing on the answer, because that is a choice the diner makes before the provider is picked.

**Sizing the prize before building any of it.** Routing by amount between SumUp and Stripe saves
roughly 10–20 cents a bill, and only in the band near the crossover. Routing by METHOD — getting the
diner onto Bizum rather than a card — saves roughly 70 cents a bill. Method routing is therefore worth
about four times amount routing, and it is the one where providers differ in kind rather than by a
rounding error. Against that, each extra provider sharing a channel costs a merchant account, a
settlement reconciliation and an adapter to keep working, and **a refund must go back through whichever
provider took the payment**, so each routing decision is permanent for that bill.

**The version worth building is a different one, and it is card-present.** SumUp's Tarifa Plana gives
0 % on Spanish cards up to €2 500 a month — a monthly ALLOWANCE, not a per-bill rate. The rule that
exploits it is "send Spanish cards to SumUp until the allowance is spent, then reconsider", which
routes on cumulative monthly volume rather than on the size of any one bill. It is worth more than the
bill-size rule and needs no second merchant account.

## The card-present market, and the integration question (added 2026-09-19)

Written after the owner asked to survey the whole card-acceptance market — not only the two adapters
already in the tree — and specifically whether each provider can be **driven from Waitron's own POS**.
Figures gathered 2026-09-19 from each provider's Spanish pricing page unless a row says otherwise; the
"a price is a table, not a number" caution at the top of this note applies unchanged, and anything not
read off the provider's own page is flagged inline.

**The filter that matters for a POS like Waitron is not the rate — it is whether a third-party
application can start a payment on the provider's reader and read the result back.** Waitron is the
software, not the payment brand; a reader it cannot drive from its own checkout is useless to it
however cheap. Each provider names this differently — SumUp a "Cloud API", Stripe a "Terminal SDK",
Viva a "Cloud Terminal / EFT POS API", Adyen a "Terminal API" — but they are one kind of thing: our
server tells a networked reader to charge, and the answer comes back by webhook or polling. The
generic term is an ISV API (ISV = independent software vendor, i.e. us).

| Provider | In-person rate, Spain/EEA consumer card | Cheapest reader / standalone terminal (ex-IVA) | Drivable from our own POS in Spain? |
| --- | --- | --- | --- |
| SumUp | 1,49 % pay-as-you-go, 0,75 % on the €19/mo plan | Solo Lite €17 / Terminal €109 (printer) | **Yes** — Cloud API drives the standalone Solo. Adapter already built (`payments-sumup`); the owner's Solo is paired. |
| Stripe | _"1,4 % + 0,10 €"_ (Terminal, EEA) | WisePOS E €199 / Reader S700 €259 | **Yes** — Terminal SDK (JS/iOS/Android), server-driven; can even run our POS on the S700. Adapter already built (`payments-stripe`). |
| Viva.com | 1,69 % (min €0,03); the advertised "0 %" is a cashback rebate tied to spending on the Viva debit card, not a base rate | Mini reader €49 / Android POS €199–290 | **Yes** — Cloud Terminal / EFT POS REST API with explicit ISV endpoints (strongest documented ISV fit). No adapter yet. |
| Adyen | interchange++ **+ €0,11 + from 0,60 %** (interchange + scheme passed through at cost) | quote-only — hardware prices not public | **Yes** — Terminal API (cloud or local JSON). No adapter yet. Everything is quote-gated and there is a monthly minimum invoice. |
| Revolut | 0,8 % + €0,02 EEA, but **2,6 % + €0,02** on commercial/foreign cards — figures from a review site, **not** an official Revolut page (Revolut's own site blocks fetching) | Reader €49 / Terminal €169 (printer) | **Only the €169 Terminal**, via the Dec-2025 server-to-server push API — the cheap €49 Reader is not a documented push target. No adapter yet. |
| Square | 1,25 % + €0,05 (EEA); +1,5 % on non-EEA cards | Reader €19 / Terminal €165 | **Uncertain in Spain** — Square's Terminal API lists Spain in one doc and omits it in another, and the Reader/Mobile-Payments SDK does **not** cover Spain. Treat as blocked until confirmed with Square. |
| PayPal Zettle | 1,49 % flat | Reader €29 / Terminal €199 | Reader Connect API exists, but partner-approval gating and eligible reader models could not be confirmed from the (JS-rendered) developer pages. |

**What this confirms about the repository.** The swappable seam this note relies on already holds two
adapters — `payments-sumup` and `payments-stripe`, both filling the `CardProviderContribution` +
`PaymentProvider` contracts in `packages/payments`. Adding Viva, Adyen or Revolut is a **new adapter
package** against those same contracts, not a refactor of the existing two, and does not touch
checkout. Two facts stated so a later session does not over-assume, as one did on 2026-09-19:
**in-person payments are not routed today** — a single card-present provider is used — and **online
acceptance is not built at all yet**. The routing table in this note is the intended end state. When
online lands, the axis the owner named is the payment METHOD: **Bizum vs national cards vs
international cards**, each going to whichever provider is cheapest for that cell.

**Ruled out: "AgoraPay".** Investigated 2026-09-19 because the name came up. Two unrelated things carry
it. The Spanish one, Ágora Payments (`agorapos.com`), is the in-house card feature of a rival
restaurant POS and has **no public API** — a dead end. The French one, AgoraPay (`agorapay.com`),
built by Crédit Agricole Payment Services, is a real licensed payment institution with a clean REST
API — but it is a **marketplace/platform** product (escrow, split payments, sub-merchant KYC, virtual
IBANs), it is **online / card-not-present only** with no in-person terminal support, and its card rate
is a flat _"1.5% + €0.20 excl. VAT"_ (EEA) that mainstream PSPs beat. Wrong shape for a restaurant
taking a card at the table, and uncompetitive for the online cell. Not pursued.

## Redsys TPV Virtual — the Spanish online rail (added 2026-09-19)

This upgrades the "Redsys" bullet under _Not priced_ from "no receipt at all" to "mechanics
documented; rates still bank-negotiated". The owner asked what Redsys TPV Virtual is, whether it is
one standard API across all the Redsys banks, and whether Waitron can integrate it. Sources:
`pagosonline.redsys.es` (Redsys's own developer site) and MONEI's integrator documentation.

- **What it is.** Redsys is Spain's shared card-processing switch, operated by _Redsys Servicios de
  Procesamiento S.L._ and jointly owned by the large Spanish banks (Santander, CaixaBank, BBVA,
  Sabadell and others). "TPV Virtual" (also called _SIS_) is its **online payment gateway** — the
  card-not-present piece, for internet, in-app and phone payments — handling _"more than 45 million
  payments per month"_.
- **It is ONE standard API across every Redsys bank.** The protocol, the SIS endpoints
  (`sis.redsys.es` in production, `sis-t.redsys.es` for the sandbox) and the security scheme are
  identical no matter which bank issued the account. A merchant integrates once and it works with any
  Redsys-processing bank; only the credentials and the negotiated rate differ per bank. Those
  credentials are three values the bank issues: a **merchant code** (FUC), a **terminal number**, and
  a **secret key** used for signing. Banks re-brand the same gateway ("CaixaBank Payments TPV
  Virtual", "BBVA TPV Virtual"). A small minority of Spanish banks process elsewhere, but Redsys is
  the overwhelming majority.
- **Integration types offered:** _"Redirection, REST, inSite, Payment Modules, inApp, MO/TO Payment,
  PayGold"_. The **REST** (server-to-server) style is the one that fits a POS — Waitron keeps the
  customer on its own pages and drives the flow, handling the 3-D Secure step itself. Redirection
  (Redsys hosts the card page) is the simplest fallback; PayGold is their pay-by-link.
- **Payment methods on the same gateway:** Visa, Mastercard, Amex, JCB, Diners, UnionPay, plus
  **Bizum, PayPal, Google Pay and Apple Pay** — Bizum is built in (a single `Ds_Merchant_Paymethods`
  parameter), which makes Redsys the obvious home for the Bizum and national-card cells of the routing
  table.
- **Security model:** the request is a base64-encoded JSON `Ds_MerchantParameters`, signed with
  `Ds_Signature` (HMAC-SHA256, `Ds_SignatureVersion = HMAC_SHA256_V1`); the per-order signing key is
  derived from the secret key. Fiddly but very well-trodden, with a sandbox and mature libraries
  including Node.
- **The caveat that matters for us.** TPV Virtual is **card-not-present only**. It is ideal for a
  QR/pay-by-link tab, a booking deposit, or Bizum — but it is **not** how you take a physical tap/chip
  card at the table. That is the bank's physical datáfono, a separate contract and a separate
  integration, not this API. In the repository it maps onto the **hosted/online seat**
  (`AsyncPaymentProvider`, as `payments-stripe`'s `hosted-provider.ts` already fills it), not the
  card-present reader seat.
- **Rates are still not priced here.** The gateway is self-serve once contracted, but the
  per-transaction cost is negotiated with the acquiring bank and none publish it — indicative Spanish
  market figures put card and Bizum both broadly in the 0,3–0,9 % range, which agrees with this note's
  earlier Bizum inference but is not a quote. The deli already has a banking relationship, so one
  phone call would settle it.

## Not priced

- **Straight through the deli's bank, on a Redsys virtual terminal.** The mechanics are now documented
  above (_Redsys TPV Virtual_); what is still unpriced is the rate, because every bank sets its own
  and none publish them. The deli already has a banking relationship, so one phone call would settle
  it.
- **Adyen and Viva.com — Bizum.** In-person card rates for both are now in the card-present table
  above, but neither publishes a **Bizum** rate that could be found; Adyen's page states Bizum needs a
  _"direct contract with Bizum + management service fee"_. Adyen also normally wants volume
  commitments a single restaurant would not meet.

## What would settle this

Two written quotes, both specifically for Bizum: one from Mollie and one from the deli's own bank.
The whole comparison turns on a single unpublished number worth roughly €0.70 a bill, and a quote
resolves it in a way that reading websites cannot.

## Prices checked again, Bizum's place decided, and Sipay's terminals (added 2026-12-01)

**Decision (owner, 2026-12-01): Bizum is only for a payment the guest makes on their own phone** —
online, or at the table from a QR code. It is not offered on the waiter's card reader. Bizum needs a
Spanish bank account, so it never replaces a tourist's card.

**Prices read again on 2026-12-01 from each provider's own page.** Mollie's Bizum line is unchanged
(_"Tarifas del adquirente + 0,10% + 0,10 €"_), and still gives no number for the acquirer's part.
Sipay's is unchanged (_"Tarifa de servicio + 0,10 €"_). MONEI's fee page now also lists Bizum Pay in
person as coming soon, at the same €0.17 acquiring fee plus _"0.90% + €0.00"_. SumUp's page still
gives Pagos Plus as 0,75 % for EEA consumer cards in person, 1,49 % for premium and international
cards, and 1,95 % online.

My arithmetic, assuming the unpublished acquirer part is MONEI's €0.17, so Bizum costs about €0.27 a
payment through Sipay and about €0.27 + 0,10 % through Mollie:

- On the guest's own phone, Bizum through Sipay beats SumUp's 1,95 % online card rate above about €14.
- Against a card on the waiter's reader at SumUp's 0,75 %, Bizum is dearer below about €36 (Sipay) or
  about €42 (Mollie). Hence the decision above.

**Sipay's own card prices, from `sipay.es/precios/`.** In person, with no fixed fee: _"Tarjetas de
Consumo Doméstico 0,60%"_, EEA consumer cards 0,70 %, EEA business cards 1,60 %, cards from outside
the EEA 2,80 %. Every online card line instead adds _"+ 0,10 €"_. The plan is _"15 € / mes Precio por
terminal*. Hasta 2.500 € procesados al mes incluidos. A partir de ahí, paga por lo que uses"_ — the
owner reads it as the first €2,500 a month carrying no fee, like SumUp's Tarifa Plana (2026-12-01).
Whether Sipay's allowance covers every card type, as SumUp's covers only EEA consumer cards in
person, the page does not say.

My arithmetic, under that reading, taking the allowance to cover every card type and every card not
from outside the EEA at the Spanish personal rate: against SumUp's Tarifa Plana, Sipay is cheaper
until cards from outside the EEA pass about 31 % of in-person card takings at €8 000 a month, or
about 18 % at €20 000; at €4 000 a month Sipay is cheaper whatever the mix. The cheaper Spanish rate
(0,60 % against 0,79 %) and the €10 lower monthly fee outweigh the dearer tourist rate (2,80 % against
1,49 %) until tourists are a large share. The deli's mix is still unmeasured, and these are
published prices, not a quote.

**Can Waitron drive a Sipay terminal? The documentation says yes, three ways**
(`developer.sipay.es`, read 2026-12-01; nothing was tried):

- **PayGate**, an app on Sipay's Android terminals that serves a JSON web API from the terminal
  itself, at `https://terminal-ip:8081/api/v1`, with an `X-API-Key` header and a required
  `Idempotency-Key`. Endpoints include `POST /init`, `POST /payments` (amount in cents, an order
  reference, an optional `callback_url`), `DELETE /payments/{request_id}` to cancel, `POST /refunds`,
  `POST /preauths` and `POST /offline`. A successful payment answers with the authorisation code,
  the processor (Redsys in the example), whether the card is `corporate` or `consumer`, the issuer,
  and data for printing the slip. The page notes the terminal may need a fixed address on the local
  network. A "cloud" mode through Sipay's servers is described, but the page read gives only the
  local address. This is the shape that fits Waitron: the box on the restaurant's network calling
  the terminal directly.
- **DeviceHub**, older: Sipay software installed on a Windows or Linux machine beside a USB PIN pad,
  spoken to with SOAP XML on `http://localhost:17000`. Results arrive asynchronously, by repeatedly
  asking for the next message, and the installer comes from a Sipay contact.
- **Sipay Softpos** (tap to pay on an Android phone), driven only from a native Android app through
  an Android intent, so not from a web page.

The terminal's price is the €15 a month per terminal quoted above. Not found in the public pages: a
test environment for in-person payments, and how the cloud mode is addressed. Credentials come with a contract: _"deberás activar
el servicio con uno de nuestros agentes"_.

Sipay also documents **Bizum "Request to Pay"** online (`POST /altp/v1/methods` with the guest's
phone number). The guest gets a notification in their bank app and approves there. The page says that
for this flow Sipay sends no result message, so the merchant asks a status endpoint until the payment
is confirmed, rather than waiting for a webhook.
