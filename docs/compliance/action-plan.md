# What to do next — the checklist

Written **2026-07-26**. Plain action list; the reasoning and sources are in
[getting-to-production.md](getting-to-production.md).

> **Advisers, the plan from 2026-11-09 (owner).** The tax adviser answered on 15 November
> ([answers](2026-11-15-adviser-answers.md)) and met the owner on 18 November; what is still open
> is in the [19 November sheet](2026-11-19-adviser-meeting.md).
> The labour and privacy questions (L1–L7, P1 and their confirmations) need a different adviser,
> not yet found. Until then A664 (retention, Q48) stays parked. Two outside answers on L1 (tips) and L2 (overtime) were checked against
> the statute text on 2026-11-09 and change neither question; see
> [the labour research](research/2026-11-06-adviser-labour.md#checked-2026-11-09-two-outside-answers-on-l1-and-l2).

> **Before the first venue goes live**, ask the labour adviser to confirm the nine points in
> [L9 on hours, holidays and pay](asesor-laboral-questions.md#l9-hours-owed-public-holidays-inside-a-holiday-and-paying-holiday-days-added-2026-12-30).

> **Recovery questions updated, 2026-10-04 (W41s).** Review
> [Q5(f) and Q33–Q41](asesor-questions.md) before an adviser engagement on recovery. They cover
> offline restoration, independent paper or optional cloud allocations, missing issued invoices
> and the remedies after rejection or conflict. *(Dated note, 2026-10-29: the optional cloud
> registry was dropped; series names now come from the box's clock minute instead.)* These are proposed procedures; the technical
> probes remain separate from the legal questions. The standalone Word copies need refreshing
> before they are sent.

> **Updated 2026-08-02.** Step 1 is done — a valid certificate for the deli exists and has been
> proven to work unattended against AEAT preproduction (see Step 1 and
> [first-aeat-contact.md](first-aeat-contact.md)). Nothing on this list blocks testing against AEAT
> any more; the remaining items are production-shape and administrative.
>
> **Identifying details omitted.** The obligado's registered name, NIF and any named individuals are
> intentionally kept out of this repository; `<DELI SL>` and `<NIF>` below are placeholders.
>
> **Open preparation-mode question, 2026-09-09.** Before offering Prepare outside a controlled
> trial, obtain Spanish tax counsel's written view on whether a restaurant may enter simulated sales
> in a separately labelled preproduction system that never submits fiscal records, and what controls
> must prevent staff from using it for actual trading. The AEAT developer FAQ explains test-service
> mechanics but does not answer this operating question. Waitron labels Prepare as non-trading,
> keeps payments and fiscal submission simulated, and requires a fresh production database at go-live;
> those product controls are not legal clearance.
>
> **Open licensing question, 2026-09-23.** Ask the legal advisor to confirm that the box image
> may ship libvips (LGPL-3.0-or-later), dynamically linked as its own shared library
> (`@img/sharp-libvips-*`, loaded by sharp), under Waitron's Elastic License 2.0 distribution,
> and that `deploy/third-party/` (the licence texts, the notices and the written source offer)
> meets the LGPL's conditions — in particular whether the offer's two forms (GPL-3.0 §6(b) for a
> box Waitron supplies, §6(d)-style directions for the image pulled from a registry, with requests
> to info@waitron.io) are the right ones.
>
> **Open licensing question, 2026-12-27.** Ask the legal advisor whether the
> [draft offer](../../deploy/box/source-offer.md), notices and retained sources cover
> both the USB installer and the ready-made disk, including the operating systems
> in their containers. Check the treatment of Docker and host Node as notices only.
>
> **Open licensing question, 2026-10-16.** cairo is built into that libvips. sharp's libvips
> package lists it under the Mozilla Public License, and cairo's own `COPYING` offers LGPL 2.1 or
> MPL 1.1. `deploy/third-party/` ships neither text and its source offer does not name cairo. Ask
> the legal advisor which licence the image should take cairo under, and whether the image must
> ship that licence's text and a source offer for cairo.
>
> **Open privacy questions, 2026-12-24.** Waitron Cloud keeps the key to the database in the backups
> a restaurant stores there, so it can read them. Ask the privacy adviser:
>
> - Is Waitron Cloud a processor for these copies, and what contract must exist? Ask this with P8
>   and P11 of the [6 November questions](2026-11-06-adviser-questions.md). Cloud's own
>   register calls its roles "proposed" and leaves their legal confirmation open, and its backlog
>   lists the data processing agreement as still to be written.
> - How must Waitron tell restaurants about a leak at Cloud?
> - What should the guide say about where Cloud keeps the copies? It tells restaurants that Waitron
>   does not check where their providers keep data, but Cloud is Waitron's own service, and the
>   owner decided on 16 November that it uses EU data centres (D8 in the
>   [15 November answers](2026-11-15-adviser-answers.md)).
> - What must the Waitron Cloud terms say about emails to guests? The owner decided on 26 December
>   2026 that there is no separate agreement: a restaurant connected to Cloud that has no mail
>   server of its own will send its email through Cloud. So the terms it accepts when it connects
>   must cover those emails. This is not on for any restaurant yet.
> - Must the privacy notice say how long each translation company may keep the menu text?
>   The [draft notice](https://github.com/waitron-io/waitron-cloud/blob/beb56c384c1a097e8826e3003c3eaf9e34f73e57/docs/cloud-processing-annexes.md#L86)
>   names the companies and says when Cloud deletes its copy. The page where a restaurant
>   allows menu translation leaves those details to the notice. Must it also say that OpenAI keeps
>   its abuse monitoring logs, which may hold what it was sent, for "up to 30 days,
>   unless longer retention is required by law" or needed to prevent harm?
>   ([OpenAI's data page](https://developers.openai.com/api/docs/guides/your-data), read on
>   30 December 2026). Cloud's data processing register allows no real
>   menu to be sent yet.

---

## The situation in five lines

- **Waitron is the producer** of the invoicing software. It issues the declaración responsable.
- **The deli's SL is the obligado** — the taxpayer whose invoice records get filed.
- **The deli files under its own certificate.** Waitron never authenticates to AEAT as itself.
- **The deli's deadline is 6 October 2028** (Real Decreto-ley 43/2026; see
  [getting-to-production.md §0](getting-to-production.md#0-deadlines)). Waitron's producer deadline already passed
  (29 July 2025).
- **Your personal certificate has no role in any of this.** It is fine and needs nothing.

---

## Step 1 — ~~Get the deli's certificate confirmed~~ **Done — a working certificate is in hand**

> **Status, 2026-07-28.** A valid **representante** certificate for the deli exists and has been
> proven to work **unattended** against AEAT preproduction: an mTLS `consultar`
> against `prewww1.aeat.es` returned a well-formed `SinDatos` in 300 ms, from an exported PKCS#12
> key with no hardware token and no interactive unlock. Subject `O=<DELI SL>`,
> `organizationIdentifier=VATES-<NIF>`; issuer `CN=AC Representación`; **valid
> 2025-10-03 → 2027-10-03**. Full record, and what it does *not* yet prove, in
> [first-aeat-contact.md](first-aeat-contact.md). **This step no longer blocks anything, and it
> unblocks Step 2** — a representante certificate is exactly what signs the sello contract.
>
> Two residuals to keep in view. This proves a *read* (`consultar`), not that a *submission*
> (`RegistroAlta`) is accepted — XSD validation, chaining and registration coherence are still
> unexercised. And the working key is a **representante** certificate tied to a named natural
> person, which is enough for a box on the venue's own premises (Step 2). The renewal deadline **2027-10-03** is now the live operational fact — diarise it with
> the same discipline as Step 4.

To re-check any certificate you are handed (a renewal, or the sello from Step 2):

```bash
openssl pkcs12 -in deli.p12 -clcerts -nokeys -legacy | \
  openssl x509 -noout -subject -issuer -dates -ext certificatePolicies
```

It must show:

| Check | Expected |
| --- | --- |
| `notAfter` | in the future |
| `issuer` | `O=FNMT-RCM … CN=AC Representación` |
| `subject` | `O=<DELI SL>`, `organizationIdentifier=VATES-<NIF>` |
| policy | `1.3.6.1.4.1.5734.3.11.1` or `.11.2` |

The old certificate (a previous representante certificate, issued 12 July 2023) **expired on 12 July 2025**
and could not be renewed — an expired FNMT certificate always needs a fresh application. A valid
certificate (valid from 2025-10-03, per the status box above) is now in hand, so testing against
AEAT is no longer blocked.

## Step 2 — ~~Order the deli's sello de entidad~~ Not needed (owner, 2026-11-25)

> **2026-11-28 (owner): no seal.** "I'm abandoning seal certs, they are too expensive." The box
> files with the representative certificate. A853, which would have let the box make a seal's key,
> is withdrawn; a cloud box would later file with Waitron's own certificate instead
> ([backlog](../backlog/later.md#waitron-files-with-its-own-certificate-for-cloud-failover-customers)).
> This replaces the 2026-11-27 note that preferred a seal.

> **The deli does not need a seal.** It files under its own representante certificate, on its own box;
> each owner has their own certificate. For a venue in Waitron Cloud, which also files for itself under
> its own certificate, a seal is **preferred but not required**: its key sits on machines Waitron runs,
> and a seal holds the company's key rather than a named person's. Whether a provider may hold either
> key is Q11(a) and (d) in [asesor-questions.md](asesor-questions.md), written but not sent. The rest of this step is kept for a company
> that wants one.

**Cost: 260 € + IVA for 1 year, 330 € + IVA for 2 years** (314,60 € / 399,30 €).

A representante certificate belongs to a named person, whom these notes take to be obliged to keep
sole control of its key; a sello belongs to the company and is *designed* for a machine to hold.

1. Get a **certificación registral** from the Registro Mercantil (constitución y personalidad
   jurídica), CSV-verifiable, **issued within the last 15 business days**. Notas simples are no
   longer accepted — that changed on 1 July 2026.
2. Generate a keypair and CSR **on the server that will use it**. The private key never leaves
   your machine; FNMT only ever sees the CSR.
3. Go to [apus20.cert.fnmt.es/SolicitudCertComp](https://apus20.cert.fnmt.es/SolicitudCertComp/)
   → *Certificados cualificados de sello electrónico* → *Solicitar emisión*.
4. Choose **"Certificado de sello de entidad"**. Not the *Administraciones Públicas* one, and
   not either of the *Curva Elíptica / Beta* options.
5. Keep the default key usage — it includes *autenticación de cliente*, which is what the
   connection to AEAT needs. Paste the CSR without its `BEGIN`/`END` lines.
6. The site generates a contract PDF. **Whoever holds the certificate from step 1 signs it
   electronically** — this is the only reason step 1 blocks step 2.
7. Email the registry documentation to `registroceres@fnmt.es`.
8. FNMT emails a *código de solicitud* — **save it**; you need it to download, and again if you
   ever have to revoke by phone.
9. Pay, then download.

Questions to `registroceres@fnmt.es` / 915 666 916 (registration) or `comercial.ceres@fnmt.es`
(pricing).

**Note for later:** a sello **cannot be renewed** — when it expires you repeat this whole
process, registry certificate included. But FNMT permits *"dos o más certificados del mismo tipo,
y para un mismo suscriptor"* to be active at once, so the fix is to **apply for the replacement
months early and overlap them**, never to let one lapse. Put it on the scheduler with months of
warning, not days.

## Step 3 — ~~Get junta general approval before Waitron does any work for the deli~~ Done (owner, 2026-12-22)

The owner says the shareholders have approved the arrangement. The date and the written resolution are not recorded here.

You are a director of the deli and Waitron is yours. Under LSC art. 220 any service
arrangement between an SL and one of its administradores needs a **shareholders' meeting**
resolution — not a board one. Art. 231 extends this to companies you control, so incorporating
Waitron later doesn't avoid it.

- Approve it **before** the first contract, not retrospectively.
- Write down the terms. If Waitron supplies the deli free as first/reference client, say that
  explicitly — free doesn't obviously exempt it, and an approved free arrangement costs nothing.
- Disclose the conflict and abstain from the vote (LSC arts. 228–229).

With three shareholders this is a short meeting, but it wants doing properly once.

## Step 4 — Diarise 7 May 2027: renew your personal certificate

Yours expires **6 July 2027**. FNMT only allows online renewal in the **60 days before expiry**.
Miss it and you re-accredit your identity in person, by video, or with a DNIe you don't have.

Renewal is also one-shot: a renewed certificate can't be renewed online again.

## Step 5 — Decide before July 2027 whether you want your own certificate for the deli

You don't need one for anything above. You'd want one only to run the deli's AEAT side yourself
— ordering certificates, querying records on the sede, correcting submissions — instead of
going through the gestor.

If you do want one, **get it before you renew your personal certificate**, because FNMT's
online routes require the identifying certificate to be an original, not a renewal.

As non-executive chairman you have no representation power by default (LSC art. 233.2.d — with
a board, representation belongs to the board acting collectively). Two ways round it:

- **Check the estatutos first.** They may already give the presidente individual representation.
  If so, it's just the registry paperwork. Ten minutes of the gestor's time to find out.
- **Otherwise, a board resolution** empowering the chairman, containing FNMT's *cláusula
  especial*, certified by the secretary with your V°B° and elevated to público. FNMT's own
  documentation names the chairman as the default choice here. Keep the powers narrow —
  obtaining and using certificates, AEAT filings — not general representation.

## Step 6 — Incorporate Waitron before it has a second client

The declaración responsable must name the producer. Today that producer is **you personally**,
which puts LGT art. 201 bis exposure (up to 150.000 €) on you rather than on a company. With
one client that is your own SL, that's contained. Before an unrelated client, it isn't.

This — not tax, not optics — is the trigger for forming the company.

## Step 7 — Send mdiago the ERP-modules FAQ *(small, and we owe it)*

He answered every question we sent and asked for one thing
back: the text of the AEAT ERP-modules FAQ that question 2 rests on, which he could not locate.
We offered reciprocity in the message. Send it.

## Step 8 — Write the declaración responsable

> **2026-10-21:** drafted in the [A940 design](../superpowers/specs/2026-10-21-a940-declaracion-responsable-design.md)
> (the text, one per release, every terminal, the public archive). The owner answered its four
> questions the same day — he is the producer for now — and approved the revised design on
> 2026-10-22; item d)'s wording awaits the asesor (Q53). The first build slice, which makes the
> invoice records name the producer, has its
> [plan](../superpowers/plans/2026-10-22-a940-1-software-identity.md).
>
> **2026-10-23:** slice 1 is built — pull request #2000, parked for the owner. Until he supplies
> his name and NIF, records keep the taxpayer's there and a published production build will not
> trade.
>
> **2026-11-06:** slice 1 landed as #2000. The owner's name, tax number and postal address are
> public; each official image carries them from repository secrets and they are never committed.
> Building that is Task 8 of the plan, rewritten the same day; until it lands, records still name the
> taxpayer there.
>
> **2026-11-08:** Task 8 is built and parked for the owner. Once it lands, the records name the
> producer from the image's three settings, and a production start with none of them refuses
> whether or not the build is published, replacing the 2026-10-23 note's "a published production
> build will not trade". The three repository secrets hold placeholder values for now (owner,
> 2026-11-08), so records from an official image name that placeholder until the real values
> replace it, which is safe only while no box has started in production. Apart from that
> replacement, the tax number must not change until A993 lands.
>
> **2026-11-24:** A993 is built: a production box upgraded to a release with another producer opens
> a new installation by itself ([runbook](../operations/release.md#when-the-producer-or-the-system-code-changes)).
> A venue with two boxes can upgrade since A950's step 6, but not yet to a release with another producer.
>
> **2026-11-22:** the owner decided that 0.1.0's item d) is Q53's draft; the asesor's answer goes
> into a later version.

Needed before anyone else uses the software; already overdue in principle, since the producer
deadline passed on 29 July 2025.

- Use [AEAT's worked examples](https://sede.agenciatributaria.gob.es/static_files/Sede/Tema/IVA/Verifactu/EjemplosDeclaracionResponsable(V0.5.1).pdf)
  as the template.
- Publish it in **two places**: inside the app (a Help/About screen, reachable from any
  terminal) and outside it as a PDF or plain text available before installation.
- **One per version.** Every release is legally a distinct product. Keep them all.
- No signature required.

---

## What you do *not* need to do

- ❌ Register Waitron with AEAT. There is no registry and no homologación.
- ❌ File the declaración responsable anywhere. It is published, never submitted.
- ❌ Get a certificate for Waitron, or a Spanish NIF for it, or any legal vehicle — as long as
  Waitron only produces the software and the deli files under its own credential.
- ❌ Colaboración social (acuerdo Tipo 017) or apoderamientos (`IZ860`/`IZ861`). Those are only
  for submitting *on behalf of* clients, which this design deliberately avoids.
- ❌ Change your personal certificate in any way.

---

## Costs

| Item | Cost |
| --- | --- |
| Sello de entidad, 1 year (optional) | 260 € + IVA (**314,60 €**) |
| Sello de entidad, 2 years (optional) | 330 € + IVA (**399,30 €**) |
| Representante de persona jurídica (if you want one) | 14 € + IVA (16,94 €) |
| Certificación registral | Registry fee, per request |
| Notary, if a board resolution is needed | Per notary |
| AEAT preproduction access | Free |
| Homologación / certification | Does not exist |

---

## Order of play

```text
Step 1 ✓ (cert in hand)  ──▶  AEAT preproduction and production (read proven)
Step 3 ✓ (junta)         ──▶  Waitron works for the deli
Step 4, 5 (certs)        ──▶  independent, deadline July 2027
Step 6 (incorporate)     ──▶  before client #2
Step 7 (mdiago FAQ)      ──▶  whenever; we owe it
Step 8 (DR)              ──▶  before anyone else uses it
```

Step 1 is done — a working certificate is in hand (see Step 1), and AEAT's production service
accepted it in a read-only query on 2026-11-25 ([first-aeat-contact.md](first-aeat-contact.md)).
Step 2 is not needed; everything else is administrative and can proceed in parallel.
