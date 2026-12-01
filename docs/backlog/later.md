# Later and parked — detail

The open entries are listed in [the backlog](../backlog.md), under "Later and parked". This file holds
their full text.

## Later and parked

**Later and parked** (no owner decision pending; reopen when work reaches them): Square and
generic CSV menu import · gift vouchers, loyalty and a customer list · a sold-out count that runs down ("only 5
left", after A1516) · owners with more
than one venue (combined reports, one menu kept in step) · which regions of Spain Waitron sells in
(the Basque Country and Navarra use TicketBAI and their own rules, not Veri\*Factu) ·
per-seat ordering and multiple tabs per table (each reopens a
settled decision — specced with the owner, never landed unattended) · KDS ops polish (routing
audit view, station kind, definable kitchen statuses) · customer-facing menu browse · inventory and
procurement (SP20; the AI forecast waits for the deterministic system) ·
**Bizum** (research in
[2026-09-18-online-payment-providers-bizum.md](../research/2026-09-18-online-payment-providers-bizum.md)).
A Bizum payment costs a FLAT per-payment fee, not a percentage, so a provider that passes the
acquiring cost through and marks it up thinly (Mollie, Sipay) beats one charging a percentage on top
(Stripe at 1,5 % + 0,25 €, MONEI); SumUp offers Bizum on none of its plans. **Bizum is only for a
payment the guest makes on their own phone** — online, or at the table from a QR code (owner,
2026-12-01): there, at about €0.27 a payment, it beats SumUp's 1,95 % online card rate above about
€14, but Sipay's own online card rate (0,60 % + €0.10 on Spanish cards) only above about €28, while a
card on the waiter's reader at 0,75 % stays cheaper below about €36–42. So no in-person Bizum tap on a
terminal. **Sipay is the candidate for the whole online seat** (owner, 2026-12-01): one provider for
online cards, Bizum and, if wanted later, in-person cards. At bills of €10–15 its online card rate
works out at about 1,55 % against SumUp's 1,95 %; tourists' cards cost it more (2,80 % + €0.15). In
person, on a real deli's year of card takings, Sipay and SumUp's plans came out within a few hundred
euros a year of each other, so SumUp stays on the reader. Published rates may not be the end of
it: Sipay's price page offers an "Enterprise / A medida" tier with a dedicated account manager and
_"Modelo IC++"_, while SumUp has not answered several of the owner's messages (owner, 2026-12-01). Its terminal API, prices and what is still
unknown are in the research note. **To close:** a written quote from Sipay (does the €15 a month and
its €2,500 allowance apply per terminal, per account, and to online payments too?), one from Mollie
and one from the deli's bank (the Bizum pass-through figures are unpublished).

## A1507. Google sign-in, built in, through one Waitron-owned Google setup

Not a go-live requirement (owner, 2026-11-11: "Move google signin to the backlog, with the intention
of doing it with a single key via waitron, but this is definitely not a go live requirement").
It replaces A646's optional Google module, where each venue would have entered its own client ID and
secret.

The intent: Waitron holds one Google sign-in client, in Cloud; Google returns every person to one
Cloud page, and the box trusts Cloud's signed answer about who signed in. This is A1437's choice 7a
(owner, 2026-11-09, in the [A1437 design](../superpowers/specs/2026-11-09-a1437-dashboard-sign-in-rules-design.md)),
which none of A1437's five pull requests builds. It has a box half (this repository) and a Cloud half.

What it rests on, read 2026-11-11, not tried:
- Today the box asks Google to return the person to its own address plus
  `/management-api/google/callback` (`apps/server/src/config.ts`, `googleOidc.redirectUri`), from
  `WAITRON_GOOGLE_CLIENT_ID` and `WAITRON_GOOGLE_CLIENT_SECRET`. Google's
  "Redirect URI validation rules" say "Host TLDs (Top Level Domains) must belong to the public suffix
  list" and forbid wildcard characters; the public suffix list has no `local` entry (checked
  2026-11-11 against publicsuffix.org's list, which does list `com` and `io`). So Google cannot
  return anyone to a box's `.local` address, whoever owns the client.
- A Google account signs in only a person who already linked it from their profile, by Google's
  account number (`loginWithGoogle` in `packages/identity/src/google-oidc.ts`), so being always
  available lets nobody new in.

Known costs: Google sign-in works only for a Cloud-connected venue with internet (password and
passkey sign-in do not depend on it); the secret stays in Cloud, never on a box; if Google blocks
Waitron's client, Google sign-in stops at every venue at once; Waitron owns the Google app and its
consent screen, and whether Google's app verification applies to basic sign-in is unchecked.
A venue without Cloud gets no Google sign-in (the low-priority entry left by A1437).


## Waitron files with its own certificate for cloud-failover customers

Parked (owner, 2026-11-28): "for now we keep it as using the representative's cert, and the box
itself filing. just keep this plan for our own cert in the backlog". Until then every box files
with its customer's representative certificate, as the
[getting-to-production](../compliance/getting-to-production.md#who-submits--the-architecture-decision)
Model A decision says.

Why it exists (owner): a box running in Waitron Cloud should file with Waitron's own certificate,
not the customer's, for security; no company seals ("too expensive"). With cloud failover (the main
box at the venue, a cloud box taking over if it fails), the cloud box has to look up at AEAT what
the failed box filed recently, to fill the gap a lost disk leaves
([replication-cloud.md](replication-cloud.md), "an explicit unknown gap and the standing
consultation/month-end follow-up"). Under the Tipo 017 agreement Waitron's lookups should show only
the records Waitron sent, so the venue's box must file through Waitron as well.

The shape, as far as it was settled:

- **Paying cloud-failover customers only** (owner). Every other box keeps filing with its own
  certificate, so the box supports both ways for good.
- **Tipo 017, never a power of attorney.** A customer is never asked to do anything on AEAT's
  website (owner: "this would also cause 90% of customers to abandon us"). The customer signs
  AEAT's authorisation form instead, by hand or with a qualified electronic signature; ticking a
  box is not enough ([verifactu-faq-notes.md](../compliance/verifactu-faq-notes.md) §18). Waitron
  needs its own Tipo 017 agreement with AEAT first, and with it a Spanish tax number and its own
  certificate.
- **Waitron's certificate stays in Cloud, never on a box.** The box still makes and chains every
  record and hands it to a Waitron Cloud filing service, which sends it and returns AEAT's answer to
  the box. Today the box talks to AEAT itself: its outbox, duplicate handling and reconciliation
  (`packages/fiscal-verifactu/src/drain.ts`, `reconcile.ts`) read AEAT's answers directly, and
  Cloud's integration contract says the main box alone talks to AEAT. Both change.
- **A controlled switch** moves a venue from its own certificate to Waitron's. Records sent before
  it went out under the customer's certificate and stay invisible to Waitron's lookups. Lookups run
  by month, so a switch part-way through a month splits that month between two senders. The
  authorisation must be signed before the first record goes through Waitron.

What AEAT's documents say about lookups under each route, read 2026-11-28 and not run:
[getting-to-production.md](../compliance/getting-to-production.md#what-waitron-could-look-up-under-model-b-read-2026-11-28).
