# Questions for the asesor

**2026-11-28, corrections by substitution:** The owner decided how Waitron corrects an invoice ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md)). A correction that leaves an invoice above zero becomes a corrective by substitution naming the latest version, one that takes it to zero stays by differences, and a full invoice for a past ticket credits the ticket with a negative F2 and issues an F1, with no F3. None of it is built yet: today Waitron still corrects by differences, except Q37's replacement of a refused ticket. Question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) asks the adviser to confirm it and carries Q64, reworded. Q5(d), Q17, Q31, Q64 and Q65 carry dated banners; the question texts below are unchanged. No enquiry has been sent.

**2026-12-05:** receipts are now corrected by substitution when something is left to pay, except in the cases question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) lists under "Added on 5 December" (A1642 PR 3), and full invoices too, as an R1, since A1642 PR 4.

**2026-11-18, answers:** The owner answered the [meeting sheet](2026-11-19-adviser-meeting.md)'s questions, S18 and S19 among them; the answers are the owner's own, quoted under each question there with a summary in its header, and the adviser will come back with more details. Several are still to be confirmed.

**2026-11-15, answers:** The adviser answered [the shortened list](#the-shortened-list-2026-10-09)'s S1 to S16 and R1 to R6 in a draft of 15 November (his 1.1 to 1.16 and 2.1 to 2.6). S17 to S19 are unanswered. What each answer changes, and the owner's decisions it needs, are in [2026-11-15-adviser-answers.md](2026-11-15-adviser-answers.md); the follow-ups are questions 3, 4 and 15 to 22 of the [meeting sheet](2026-11-19-adviser-meeting.md). The question texts below are unchanged.

**2026-11-15:** The [sheet for the meeting of 19 November](2026-11-19-adviser-meeting.md) is the current list to take to the tax adviser: what is still open, each framed for a yes or a correction, in English and Spanish.

**2026-11-06:** The [curated list](2026-11-06-adviser-questions.md) replaces the Spanish batch of 5 November and is now the base version: four research passes reduced its 25 questions to seven points of real judgement plus confirmations. Nothing has been sent.

**2026-11-05:** The [next adviser batch](2026-11-05-consultas-para-asesores.md) was prepared in Spanish, grouped by recipient. It is superseded by the curated list above.

> **2026-11-04 (A1009):** The five standalone demo scripts and commands are retired.
> Their checks now live in `catalogue-allergen-workflow.test.ts` and `reporting-write-workflows.test.ts`
> in the server. See the [worked Spain VAT return](../../packages/reporting/examples/modelo-303.md).
> References below describe the earlier scripts.

**2026-10-27 implementation update:** A948 enables prepared table-payment and unpaid-departure
F1 paths in all environments. The owner removed the physical paper/QR checks, A555, A444, B2B
delivery and the asesor's manual-remedy approval as prerequisites to that switch. They remain
open separately. Counter payment still refuses F1. Earlier dated statements about the public
F1 stop describe the implementation at that time.
2026-11-12, A555: Counter bills paid through the shared Pay window have issued full invoices
since #2725, and the owner chose to keep that; see [the A555 decision](../backlog/fiscal.md#a555-counter-full-invoices-stay-as-the-pay-window-issues-them-owner-2026-11-12).

**2026-10-27 research update, A948:** The [operation-date proposal and B2B source check](research/2026-10-27-a948-operation-date-and-b2b.md)
recommends a confirmed meal-completion date rather than bill opening or automatic use of the
issue date. It awaits the owner's decision; S4 remains unanswered by the adviser. The BOE and
AEAT now explicitly separate the B2B rules' entry into force from mandatory application on
6 October 2027 or 2028, according to the issuer's threshold. This note sends no enquiry and
changes neither S4 nor the earlier dated owner decision.

**2026-11-12, A444:** The owner chose the creation date, pending the adviser's answer to S4: a
full invoice shows only the date it was created, the same date AEAT receives, with no separate
operation date. This replaces the meal-completion proposal above and A444 is closed. This note
sends no enquiry.
[Decision](../backlog/fiscal.md#a444-a-full-invoice-shows-only-the-date-it-was-created-owner-2026-11-12).
_2026-11-15, LATER-SALE-DATE:_ an invoice issued on a later day than the sale now also carries
the sale's date. _2026-12-25:_ S4 was answered on 15 November; the pointer is under S4 below.

**Owner, 2026-10-22 (what has been sent):** The [shortened list (2026-10-09)](#the-shortened-list-2026-10-09) went to the adviser about a week before this note, around 2026-10-15. That date is the owner's estimate, not a recorded one. Everything added after the shortened list, from [Q13](#q13-propinas--outside-the-vat-base-and-off-the-invoice-added-2026-07-31)(d) and [Q48](#q48-a664-retention-and-evidence-process-added-2026-10-16) onward, is the next batch. The owner will send it later. No lane sends questions.

**2026-10-17, A664:** You adopted the [revised proposal](../superpowers/specs/2026-10-16-a664-data-retention-design.md#owner-decision-2026-10-17-adopted-for-specialist-review) for specialist review. [Q48](#q48-a664-retention-and-evidence-process-added-2026-10-16) awaits the relevant fiscal/commercial, labour and privacy decisions. You will send it; no enquiry has been sent by this campaign. The historical Word copies have not been changed.

**2026-10-18, A793 (tips):** [Q13](#q13-propinas--outside-the-vat-base-and-off-the-invoice-added-2026-07-31) gained an open part (d) on suggested tip percentages and a default service charge; [Q49](#q49-card-tips-in-the-venues-books--income-or-money-owed-to-staff-added-2026-10-18) (how card tips are booked) and [Q50](#q50-a-fixed-service-charge-on-the-bill--allowed-by-consumer-law-added-2026-10-18) (a fixed "service" charge under consumer law) were added after Q13. The research behind them is [research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md). None is in the shortened list or the Word copies yet, and no enquiry has been sent.

**2026-10-21, A798-B (a clock behind the last sale):** [Q51](#q51-a-chain-whose-record-times-step-back-once-when-the-boxs-clock-is-confirmed-added-2026-10-21-revised-2026-10-24) (a chain whose record times step back once, when the box's clock is confirmed) and [Q52](#q52-sales-recorded-under-a-restart-whose-clock-later-proved-wrong-added-2026-10-21) (what to do about sales recorded under a restart whose clock later proved wrong) were added after Q47, as the [A798 design](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md) §10 asks. Neither behaviour is built yet. Neither is in the shortened list or the Word copies, and no enquiry has been sent.

**2026-10-22, A980 (data protection):** [Q54 to Q58](#data-protection-questions-for-a-privacy-specialist-added-2026-10-22) were added for a privacy specialist, not the asesor fiscal, from the [A980 design](../superpowers/specs/2026-10-22-a980-data-protection-design.md) §9. [Q48](#q48-a664-retention-and-evidence-process-added-2026-10-16) still carries the Article 9 basis for allergy notes. [Q59](#q59-a-privacy-line-on-receipts-and-full-invoices-added-2026-10-24) (a privacy line on receipts and full invoices) joined them on 2026-10-24, from the design's §4.1.1. None is in the shortened list or the Word copies, and no enquiry has been sent.

**2026-10-24, A798-B slice 9 revised (the box's clock confirmed):** [Q51](#q51-a-chain-whose-record-times-step-back-once-when-the-boxs-clock-is-confirmed-added-2026-10-21-revised-2026-10-24) was revised for the owner's answers of 2026-10-24: payments restart by themselves once AEAT, two devices or an administrator's own device confirms the box's clock, with no 24-hour cap and no manager's button. [Q52](#q52-sales-recorded-under-a-restart-whose-clock-later-proved-wrong-added-2026-10-21) gained a pointer. [Q60](#q60-sales-dated-later-than-the-real-time-by-a-clock-that-ran-ahead-added-2026-10-24) (sales a clock running ahead dated later than the real time, which the box now lists) was added after Q52. None is in the shortened list or the Word copies, and no enquiry has been sent.

**2026-11-01, A798-B slice 9b (the box sets its own clock):** [Q61](#q61-a-system-that-corrects-its-own-clock-from-a-tills-clock-when-it-has-no-internet-added-2026-11-01) (a system that corrects its own clock, when it cannot reach AEAT's time, from a till's clock a staff member confirms or from an administrator's own device) was added after Q60. The behaviour is built in pull request #2331, which waits for the owner. It is not in the shortened list or the Word copies, and no enquiry has been sent.

Companion to [verifactu-findings.md](verifactu-findings.md), which records what is already
settled. **Do not ask about anything in that document** — it is sourced from AEAT and BOE
primary texts. These are the items that research could not resolve.

Each question has English context (for us) and a Spanish formulation (to hand over).

On **2026-10-09**, after the advisor quoted about an hour per question at €300 an hour, every question was
researched against primary sources and the list was cut to seventeen questions and a short review list:
see [The shortened list (2026-10-09)](#the-shortened-list-2026-10-09). It replaces the 6 October Word copies.

Question numbers are **stable identifiers**, not reading order — sections are ordered by
priority. Q9 is referenced from other documents; do not renumber it.

Later on **2026-10-06**, the standalone English and Spanish **Word copies were brought up to
date** from the formulations below. New sections: 1.10 (Q42), 1.11 (the A231 operation-date
question below) and 6.9 (Q41). Rewritten: 4.3 (Q5, with (f)'s three questions as (e) to (g), and
full invoices in their own series) and section 6 (Q33 to Q40 as revised on 2026-10-04, each ending
with its proposed treatment; the AEAT test-service observations appear as one plain sentence where
they bear on a question, without run numbers). Corrected for #1285 (A261-2c, no invoice when an
order is placed): 1.1 (Q21's aside about the counter), 2.2 (Q26) and 3.5 (Q32). Section 1.6 (Q22)
now says the printing choice is made per department. The notes below saying the Word copies are
out of date are superseded by this one. No enquiry has been sent. Later the same day, at the owner's
request, Q21 gained parts (d) and (e): may or must the invoice be issued before payment, at the
counter as well as the table. The Word copies carry them as 1.1(d) and (e); 1.1 is retitled to
match, and section 1 is now "at the table and the counter".

Later on **2026-10-07**: **Q44 and Q45 added** after Q42, from A231d (full invoices by email as a PDF
and on A4). Q44 carries the owner's interim answers to the design's five asesor questions, for the
asesor to confirm; Q45 asks when structured business invoicing reaches a restaurant's full invoices,
now that Orden HAC/1028/2026 has started the clock. The standalone English and Spanish Word copies do
not carry them yet.

On **2026-10-07**: **Q43** now records a measurement. In AEAT's preproduction environment, two
runs of shuffled envíos of up to 1,000 records each got their replies back in the order sent. The
question to the asesor stands; the Word copies do not carry Q43 yet. The same day the owner
approved the proposed interim treatment to land as #1304, and the probe as verifactu #138 (Q43's
"Approved" paragraph).

Late on **2026-10-06**: **Q43 added** at the end of the conflicts section, at the owner's request:
whether AEAT's reply lists a batch's records in the order they were sent. The standalone English
and Spanish Word copies do not carry it yet.

On **2026-10-06**: **Q42 added**, beside Q27–Q29, on a bill paid later by bank transfer — invoice
now and collect later, or a proforma first and the invoice on payment — asked for full and
simplified invoices alike. The standalone English and Spanish Word copies do not carry it yet.

On **2026-10-05 at 15:35** (A231), the owner provisionally chose **the date the bill was opened**, when the table was seated or the first order was placed, as an F1's operation date. The planned implementation snapshots it at issuance and prints it only when it differs from the issue date. Implementation is still outstanding, and F1 issuance stays disabled. Please confirm this rule for a meal spanning midnight; the owner decision is not an asesor answer. The standalone Word copies have not been updated with this note.

**Implementation update, 2026-10-05:** A231’s branch now snapshots the service-start calendar day at issuance and shows it on paper and the till when it differs from the saved issue day. The [implementation checkpoints](../superpowers/plans/2026-10-03-full-invoices-at-till.md) record the database, renderer and replay tests. F1 issuance remains disabled; physical paper checks and your confirmation of the provisional rule are still outstanding. This dated update supersedes the implementation-status sentence above.

> **A231, fecha de operación:** para una comida que comienza antes de medianoche y cuya factura completa se expide después, ¿es correcto usar la fecha en que se abrió la cuenta, al sentar la mesa o registrar el primer pedido? Proponemos guardar esa fecha al expedir la factura e imprimirla solo si difiere de la fecha de expedición. Es una regla provisional del propietario, pendiente de su confirmación.

**2026-11-12:** The two A231 notes above are superseded. The owner chose the creation date: a
full invoice shows only the date it was created, with no separate operation date, pending the
adviser's answer to S4. [Decision](../backlog/fiscal.md#a444-a-full-invoice-shows-only-the-date-it-was-created-owner-2026-11-12).
_2026-11-15, LATER-SALE-DATE:_ an invoice issued on a later day than the sale now also carries
the sale's date.

On **2026-10-04** (W41s prevention and offline recovery): **Q5(f) and Q33–Q40 revised; Q41
added** for issued invoices missing from a restored backup. The current formulations below
replace the 2026-10-03 proposals where they differ. They cover a paper allocation register in
the recovery pack, an optional cloud registry, emergency series and evidence of recovery.
Q38 no longer treats matching amounts as proof of the same sale. Q40(c) now distinguishes the
documented `SinRegistroPrevio` operation from the legal question of when to use it. See the
[revised design](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md).
These are proposed procedures, not implemented features or legal clearance. The standalone
English and Spanish Word copies have **not** been updated in this pass; regenerate them from
these questions before sending them. No enquiry has been sent.

Later on **2026-10-04**, the owner approved the revised design and selected queue execution.
Its [implementation plan](../superpowers/plans/2026-10-04-fiscal-prevention-and-offline-recovery.md)
proposes building prevention and investigation while answers are pending, with separate gates
before disputed remedies are enabled for real invoices. Design approval is not an adviser answer.

On **2026-10-03** (W41s, the design for a fiscal chain AEAT disagrees with): **Q33 to Q40 added**
in a new section, *Recovering from conflicts*. They replace the ten questions the design listed in its
§10. Later the same day **Q5(f)** was added, on how new series are named. The standalone copy (the
English and Spanish Word files) was updated the same day: its new section 6 carries Q33 to Q40 as 6.1
to 6.8, and Q5(f) is its section 4.3's questions (e) and (f). The same pass brought the three
older gaps noted below up to date: section 1.8 (Q28) now describes the owner's 2026-10-01 decision,
section 1.9 (Q29) the 2026-09-30 receipt, and a new section 3.5 carries Q32; section 3.3 (Q31) no
longer says the tills cannot issue a corrective invoice.

On **2026-10-01** (lane B item B17): the owner decided **Q28** without the asesor — the full
simplified invoice is issued when the table leaves, and a later payment is recorded against it —
and leaving without paying is now built on that decision. Q28 stays open for the asesor to confirm. *(The standalone copy's section 1.8 was updated for this on 2026-10-03.)*

On **2026-10-02** (lane C item C126, built in lane B): **Q32 added** — the owner decided, without
the asesor, that cancelling an order whose ticket was already issued credits it in full with an R5
corrective invoice; Q32 asks whether that, or an annulment, is right. *(The standalone copy gained
section 3.5 for Q32 on 2026-10-03.)*

Later on **2026-09-30** (C90, owner decision that day): Q29's notes and parts (a), (c) and (e) now
describe the new receipt. It prints each dish at its full price with each comp or discount on a line
of its own beneath it, and a discount on the whole bill on a line of its own; the filed record is
unchanged. *(The standalone copy's section 1.9 was updated for this on 2026-10-03.)*

Last revised **2026-09-30**, checked against the backlog, the owner's decisions and `main` at
`34fb2b487`:

- **Q27** describes what the server now does: paying a bill in parts landed on the server (#721);
  the till does not use it yet. Part (d) added, about the daily close.
- **Q29** describes what the till now does: comps and discounts landed (#916). The receipt prints
  the old price beside the new one. Part (e) added, for a discount that splits one dish into two
  lines at different prices.
- **Q31 added:** whether a corrective invoice should be by differences (what the software files
  today) or by substitution. The owner raised this on 2026-09-29.
- **Q5(a)** gains a banner: the owner shelved two servers selling at once on 2026-09-05. One server
  sells at a time, and a restored server starts a new chain under new series.
- **Q19(d)/(e)** say what the software already prints.
- **Q21** notes that a bill request is now recorded but prints nothing.
- **Q25** re-checked: still no route voids an invoice.
- *Notes for the conversation* now open with which questions to send first. The old note calling
  Q16 the live question is marked out of date.
- The standalone copy for the advisor, written 2026-09-23 and kept outside the repository (an
  English and a Spanish Word file), was updated the same day with these changes. Its section numbers
  are not the Q numbers here; every section names its Q number. The new sections are 1.7 to 1.9
  (Q27 to Q29), 2.2 (Q26), 3.3 (Q31), 3.4 (Q25) and 4.6 (Q30). Sections 1.1, 1.4, 3.1 and 4.3
  changed, and 4.3 now carries Q5(d) and Q5(e).

Before that, **2026-09-29**: Q5(c) answered on primary source. RD 1619/2012 art. 7.1.a) requires
separate series for simplified and full invoices issued in the same calendar year. Q5(d) added to
confirm the scope (F3, and simplified rectificativas); Q17(b) points to it. Before that,
**2026-09-27** — Q30 added for certificate permissions when consulting AEAT records. Earlier that day, Q26 reworded again: the owner narrowed the 2026-09-26 rule, and
each line now keeps its VAT class while the invoice takes the rate in force on the day it is issued;
the question stays open. Earlier on 2026-09-27, Q26 reworded: the owner reversed the rule it asks
about on 2026-09-26, and each line kept the VAT rate in the published menu it was sold from. Before
that, **2026-09-26** — Q29 (how a discount or comp appears on a simplified invoice) added. Earlier the same day, Q27 (money taken against a bill before its invoice exists, then a split) and Q28 (a table leaves without paying: is the invoice still owed?) added beside Q21 and Q15, from the service design's §14. Earlier the same day, Q26 updated: the rule it asks about is now built, and the question
stays open. Before that, **2026-09-25** — Q26 (a VAT change while an order is open: we apply the rate in force
when the invoice is issued — is that right?) added beside Q25, and later the same day reworded from
"at payment" to "when the invoice is issued", naming the invoice-first case. Before that, **2026-09-24** — Q25 (a void made on a later day: which VAT period the annulment lands
in) added beside the filing questions. Before that, **2026-09-23** — Q21 (when a table's invoice
is issued: pre-bill first, or the invoice when the bill is presented) added beside Q14; Q22 (printing the ticket only on request, or never) and
Q23 (backup copies held abroad or by us) added; the preparation-environment question numbered Q24.
The same day, the open questions were rewritten as a standalone document for the advisor, in English
and Spanish (kept outside the repository). Before that, **2026-09-13** — Q20 (zero-rate products shown as **No tax**) added. Q17 (F3 *canje*)
and Q18 (*modelo 303* IVA soportado) were added on 2026-08-26; Q16 was sharpened then. Prior
substantive pass **2026-08-01**.

> **2026-09-09:** Added the separate preparation-environment question below for
> node onboarding. This does not
> reopen the settled treatment of training invoices issued by an operational live SIF.

> **⚠ Read before sending, 2026-08-01.** Two architecture designs and one research pass have moved
> this list since the questions below were written. Read this before paying for any answer.
>
> **Newly closed on primary source (2026-08-01) — do not ask.** **Q13 (propinas)** and the core of
> **Q15 (short payment)** are answered and moved to [verifactu-findings.md](verifactu-findings.md)
> §§11–12. A voluntary tip is not *contraprestación*, so it sits outside the base imponible del IVA
> (off the factura, off the huella) whether paid in cash or on the same card capture that pays the
> bill — the test is *voluntariedad*, not payment method (DGT 2174-03, V3095-17, V1808-22). A short
> payment accepted as payment in full **before the factura is issued** is a *descuento* excluded from
> the base (LIVA art. 78.Tres.2º); once the factura is issued, correcting it needs a rectificativa.
> The residuals are product/interpretive, not fiscal — see the findings. (Caveat recorded there: the
> DGT consultas were read via reproduction because PETETE failed TLS validation; confirm the exact
> wording on PETETE if an asesor engages.) *(2026-10-18: except Q13(d), added open; ask it. The
> V3095-17 reading above is narrowed in
> [research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md) §1 and §5.)*
>
> **① Server-as-SIF** (`../superpowers/specs/2026-08-01-local-server-sif-and-failover-design.md`, #33).
> The unit AEAT holds responsible for issuing invoices — the SIF — is the **local server**, not the
> till. Consequences for this list:
>
> - **Q1 is moot.** A till need not qualify as a SIF, so nobody must argue it is; server + tills are
>   plainly one real-time integrated system → one SIF, one chain.
> - **Q2 is non-load-bearing.** The SIF files its own records. (It is separately CLOSED favourably on
>   primary source anyway, so the relay pattern remains available regardless — the design just no
>   longer *depends* on it.)
> - **Q5(a) is reshaped.** A series now belongs to the **server**-SIF, and a venue runs **two**
>   concurrent SIFs (active-active). They must issue under **DISJOINT series**, or their records
>   collide on the identity triple `(NIF, NumSerieFactura, FechaExpedicionFactura)` → AEAT error 3000
>   — the installation number is **not** part of the triple. See design §3 and Q5's own banner.
> - **New hosting question — Q16.** A cloud server that *issues* invoices operates the **SIF abroad**,
>   a stronger case than merely conserving records. Under a cloud-primary or standalone topology it is
>   the **normal** operating state, not a disaster edge, so it must be answered before those topologies
>   are offered. This absorbs the cloud-custody angle of Q11/Q12 (design §13, §9).
>
> **② Cloud storage** ([`../superpowers/specs/2026-07-31-cloud-storage-model-design.md`](https://github.com/waitron-io/waitron-cloud/blob/main/docs/reference/2026-07-31-cloud-storage-model-design.md), #19).
> The cloud is a **sync root, not a system of record**: it never holds the key ring, the fiscal
> certificate stays on the client's own local server (the SIF, per #33) sealed under a key ring only
> they hold, and the local server always submits. So any question premised on Waitron **hosting the
> client's fiscal system** buys an answer to a situation that will not exist in the default
> architecture:
>
> - **Q11 and Q12** are premised on that retired model — see their own banners. Custody by Waitron
>   survives only in the opt-in cloud-primary/standalone topology, where it merges into **Q16**.
> - The replacement questions are about the **ROF** (RD 1619/2012 — conservation of records), **not**
>   the RRSIF. The reasoning (a reasoned reading, not a settled point): the RRSIF governs invoicing
>   *systems*, and an archive issues nothing, so it is **probably** out of RRSIF scope — cloud-storage
>   §8 leaves open what follows if it is not. Either way the ROF governs records once they exist. The
>   three questions are written out in that spec's **§8a**:
>   1. Is Waitron a *tercero* under ROF art. 19.3 while the client's own server remains the system of
>      record — or only in the disaster case, when our archive is briefly the only copy?
>   2. If so, does art. 22.2's prior-notification duty fall on every client whose records we hold
>      outside Spain, and must we prompt them to discharge it?
>   3. Does art. 23's online-access requirement reach us as holder, or only the client as obligado?
> - **Do NOT re-add** the retired *"does the RRSIF reach a backup archive that is not itself a SIF?"*
>   question — the spec answered it itself and it aimed at the wrong regulation (#22).
>
> Individual questions below are left as written, with dated banners, rather than rewritten in place,
> per `CLAUDE.md` §6.

> **⚠ Read before sending, 2026-08-26.** Three fiscal features have landed since the 2026-08-01 pass.
> They add two questions and sharpen one; nothing already closed reopens.
>
> - **Q17 (F3 *canje*) and Q18 (*modelo 303* IVA soportado) added** — see the new *FISCAL FILINGS*
>   section. Both features are **built**, so neither blocks anything; but each carries a point the
>   asesor must confirm **before the first LIVE filing** (a foreign-recipient `IDType` shape and an
>   XSD confirmation for F3; the prorrata base treatment for 303).
> - **Q16 sharpened, not rewritten.** The distribution & client-topology design
>   (`../superpowers/specs/2026-08-15-distribution-and-client-topology-design.md`, #86)
>   makes cloud-hosted a first-class **planned** mode, so Q16 is no longer the hypothetical
>   "only if a topology is offered" it was written as — it **gates a mode already on the roadmap**.
>   Draw the line at production: the cloud **trial** on-ramp (preproduction, shared demo tenant, no
>   real fiscal records) needs no answer; only **production-cloud-primary** does. Banner added at Q16.
> - **Not for this list — now homed elsewhere.** The *laboral* questions (the convenio overtime rule,
>   D3 payroll, the *retención* on card-collected tips redistributed through a tronco per V3095-17) are
>   for a *graduado social / asesor laboral*, not the fiscal asesor. They now live in their own
>   [asesor-laboral-questions.md](asesor-laboral-questions.md); the tip one (L6) cross-references
>   §11 findings because its IS/booking half is fiscal and its nómina/retención half is labour.

---

## The shortened list (2026-10-09)

**Why.** The advisor quoted €300 an hour and about an hour per question for the 106 question
bullets in the 6 October Word copy. The same day, three research passes checked every bullet against
free primary sources: the BOE's consolidated texts, AEAT's taxpayer and developer FAQs, AEAT's
technical documents and the DGT's own rulings database (PETETE). The findings, each Spanish quote
checked word for word against the downloaded text, are in
[research/2026-10-09-invoice-timing.md](research/2026-10-09-invoice-timing.md),
[research/2026-10-09-vat-and-corrections.md](research/2026-10-09-vat-and-corrections.md) and
[research/2026-10-09-operations.md](research/2026-10-09-operations.md). Of the bullets the passes scored,
about a quarter were answered outright and most of the rest narrowed to a yes or no. What is left for the
advisor is below: eighteen short questions, S1 to S18, and a review list, R1 to R6, for the advisor to
read and correct only where we are wrong. **This list replaces the 6 October Word copies**; the
question texts further down this file stay as the background and the record. Sent (owner,
2026-11-11). S1 to S16 and R1 to R6 answered on 2026-11-15; S17 to S19 still awaited. See
[the answers](2026-11-15-adviser-answers.md).

Questions not in the 6 October Word copy (Q3, Q4, Q8, Q10, and the lawyer's Q9, Q11, Q12 and Q16)
are unchanged by this pass. Q46, on selling by weight, was added afterwards the same day as S17.
Q37(d), on a change of legal name, was added on 2026-10-11 as S18 (A494). Q47, on keeping the
later records of a chain unsent, was added on 2026-10-12 as S19 at the owner's request; the Word
copies do not carry it. Q13(d), Q49 and Q50, on tips and service charges, were added on 2026-10-18
(A793) and are not in this list yet. Nor is Q16, reopened on 2026-11-25 with Q11(a) and (d).

### What happened to each question sent on 6 October

| Word § | Q | Outcome |
| --- | --- | --- |
| 1.1 | Q21 | Changes before issue: answered (FAQ-DEV §6, §17). Invoicing at payment in the same visit, or earlier: **S1**. |
| 1.2 | Q14 | Keeping a printed pre-bill linked to the invoice: answered (AEAT FAQ, "susceptible de sanción"). Whether a precuenta is one: **S2**. |
| 1.3 | Q19 | **S9**. |
| 1.4 | Q19(d) | **R1**. |
| 1.5 | Q19(e) | **R2**. |
| 1.6 | Q22 | **S11**. |
| 1.7 | Q27 | Part-payment mid-meal: **S3**. The daily cash report: dropped, no fiscal rule governs an internal report. |
| 1.8 | Q28 | Invoice owed on a walkout: answered, yes. Recovering the VAT: **S6**. *(2026-12-10: Q28 gained an open part (c).)* |
| 1.9 | Q29 | Discount lines, cent rounding and split lines: answered (RD 1619/2012 art. 7.1; V0602-26). Free items and the whole-bill share: **S10**. |
| 1.10 | Q42 | Invoice now, paid later: answered, lawful. Pro forma first and invoice on payment: answered, not lawful for a consumer and only within art. 11's deadline for a business. Deposits: **S8**. Unpaid debts: **S6**. |
| 1.11 | A231 | **S4**. The research points to the day the meal ends (V1476-13, by analogy), not the day the bill was opened. |
| 2.1 | Q20 | Answered: the only 0% rate in the VAT Law is art. 91.Cuatro (donations to non-profits); the 0% on basic foods ended 30/09/2024. **R3**. |
| 2.2 | Q26 | The legal test is the rate at devengo (LIVA art. 90.Dos). **S4** and **S13**. |
| 3.1 | Q17 | Fields and identity types: answered from AEAT's technical documents (error codes 1111, 1126, 1131, 1189). A negatively credited F2 is replaced by an F1, not an F3 (AEAT FAQ). **R4**. |
| 3.2 | Q18 | **R6**. The later 303 boxes: deferred. |
| 3.3 | Q31 | Answered: free choice of method, repeated corrections allowed (RD 1619/2012 art. 15.5; AEAT FAQ). |
| 3.4 | Q25 | Time limits: answered (none for a cancellation record; four years for a corrective, art. 15.3). Which period: **S12**. The cierre Z: dropped. |
| 3.5 | Q32 | **S7**; a walkout bill later cancelled is in **S6**. |
| 4.1 | Q6 | Dropped: we retry hourly; no source attaches a penalty to a missed retry as such. |
| 4.2 | Q7 | Reinstall or wipe: new number; update: same number; another venue: its own number (FAQ-DEV §4). Nothing to communicate when a chain stops (AEAT FAQ on modelo 036). **R5**. |
| 4.3 | Q5 | Tickets and full invoices in separate series: answered (art. 7.1.a, V2885-16). Ticket correctives may stay in the ticket series (V2884-16). **S14**. Formats: dropped, our decision. |
| 4.4 | Q23 | **S15**. |
| 4.5 | Q24 | Deferred: V1042-26 (2026) allows a test environment before production; the design already sends nothing to AEAT by default; ask when the environment is built. |
| 4.6 | Q30 | Deferred until representatives are built; AEAT's standard forms cover sending only. |
| 5.1 | Q15 | Art. 80.Cuatro's current conditions: answered at BOE. **S5**. |
| 5.2 | Q15(c) | **S5**. |
| 5.3 | — | **R4**. |
| 5.4 | Q13 | Answered (2174-03, V2182-23). The corporate-tax treatment of card tips belongs to the venue's accountant and the labour list (L6). *(2026-10-18: the booking question is now Q49; Q13 gained an open part (d).)* |
| 6.1–6.9 | Q33–Q41 | No source addresses a restore from an old backup or two real invoices under one number. **S16**, one question about our cautious default. |
| — | Q43 | Dropped: technical, and measured (two runs of up to 1,000 records answered in order). |
| — | Q44 | **R5**, with the consent wording fixed first (TRLGDCU art. 63.3). |
| — | Q45 | Answered: Orden HAC/1028/2026 is in force from 06/10/2026; RD 238/2026's periods give 6 Oct 2027 (turnover over €8m) and 6 Oct 2028 (the rest), counted date to date (Código Civil art. 5.1, our reading). Simplified invoices are outside it, except those naming a business customer under art. 7.2. |

### Corrections to the 6 October text

- **Q15 / 5.1:** the wording quoted as LIVA art. 78.Tres.2º was AEAT's manual's, not the law's.
  Corrected at Q15 below.
- **Q33 / 6.1:** the warning against «utilización dinámica del SIF» is in the developer FAQ's §3,
  about one product offered for several regulations, not §4 and not about installation numbers.
  Removed from Q33(a) below.
- **Q5 / 4.3:** the premise that ticket correctives need a series of their own is wrong for R5
  (V2884-16, binding).

### The questions (English, for us)

- **S1. When the simplified invoice is issued.** VAT on a service falls due when it is performed
  (LIVA 75.Uno.2º), and AEAT's FAQ says the duty to invoice arises then. Is issuing the ticket when
  the table pays, in the same visit and after the meal, "en el momento de realizarse la operación"
  (RD 1619/2012 art. 11.1)? May it be issued earlier, when the order is placed, before the service
  and with nothing paid?
- **S2. The precuenta.** AEAT's FAQ allows "facturas simplificadas proforma o sin validez fiscal" if
  the real invoice follows, and requires preparatory documents to be kept linked to it. Is a
  restaurant precuenta such a document? Is a "this is not an invoice" line required or advisable?
- **S3. A part-payment mid-meal.** Is money a guest pays towards the table's bill before the table
  has been fully served an advance payment (LIVA 75.Dos) that needs its own invoice (art. 2.1)?
  After the meal has been served, may part-payments be taken and the ticket issued once, at the last
  payment, in the same visit?
- **S4. When a meal is "provided".** Dish by dish, or when the meal ends? This decides the
  operation date of a full invoice for a meal past midnight (we would use the day it ends, by
  analogy to V1476-13) and the rate across a VAT change (LIVA 90.Dos). May we use the issue date
  as the devengo date, given they almost always coincide?
  _2026-11-12:_ pending your answer, the owner chose the creation date: a full invoice shows only
  the date it was created, the same date AEAT receives, with no separate operation date.
  [Decision](../backlog/fiscal.md#a444-a-full-invoice-shows-only-the-date-it-was-created-owner-2026-11-12).
  _2026-11-15:_ an invoice issued on a later day than the sale now also carries the sale's date,
  and the VAT return counts it in that day's period.
  _2026-11-21:_ since the corrections report, the VAT return counts it there only when it was
  issued within that period; otherwise it is on the corrections workbook of the period it was
  issued in.
  _2026-12-25: the adviser answered S4 on 15 November: a meal is one service, supplied when it ends, so a
  dinner that runs past midnight is dated the day it ends. See
  [the answers, B11](2026-11-15-adviser-answers.md#b11-the-date-of-the-sale-now-being-built)._
- **S5. Short payment and cash rounding.** Is accepting less at the till as payment in full, after
  the meal but before the ticket is issued, a discount under LIVA 78.Tres.2º, given AEAT reads
  "simultáneamente" as at devengo? On rounding a cash total up to 5 cents: do the extra cents go
  into the taxable amount?
- **S6. Debts never paid.** For an unidentified diner who leaves without paying, is the VAT
  unrecoverable in practice (art. 80.Cuatro's €50 floor, the provable demand, sending the
  corrective)? Is a foreign tourist "no establecido" under 80.Cinco.2ª? Can such a debt ever be
  credited? For an invoice issued and paid later, what must the VAT record books show
  (80.Cuatro.A.2ª)?
- **S7. An order cancelled after its ticket was issued.** We would send a cancellation record when
  nothing was served or paid (FAQ-DEV §17.2.d, operation never took place) and a corrective invoice
  when it was prepaid (the advance payment made VAT due; LIVA 80.Dos). Right? Must the corrective be
  delivered when the customer has gone (RIVA art. 24.1)?
- **S8. Deposits.** A deposit for a meal is an advance payment with its own simplified invoice up
  to €3,000 (by analogy to V0950-26, which excludes accommodation). How should the final invoice
  show it: the remainder only, or the total less the deposit's base and VAT?
- **S9. Separate tickets at one table.** Following V1002-22 (the recipient is whoever placed the
  order), may each diner who orders their own dishes get their own ticket? Is their request for a
  separate bill enough?
- **S10. Free items and comps.** A free item given with a paid sale is a discount (V0555-17). On a
  bill with items at different VAT rates, must the price paid be shared across all items by value,
  the free one included, rather than the free item set to €0? Is a fully comped table, nothing paid,
  self-supply at cost (V2347-24, LIVA 79.Cuatro), and what record should it produce? Is the menu
  price an acceptable measure of market value (LIVA 79.Dos)?
- **S11. Printing only on request, or never.** Given that the customer cannot waive delivery
  (V1884-22), does a venue that prints the ticket only when asked, or never, comply? Does showing it
  on a screen or by QR count as delivery without the consent art. 9 requires?
- **S12. A cancellation in a later quarter.** Once the original quarter is declared, is the
  cancellation regularised by a corrected return for that quarter (LGT 120.3), or in the current
  one (LIVA 89.Cinco.b)?
- **S13. A wrong VAT class found after sale.** After a drink was sold to consumers at 10% instead of
  21%, LIVA 89.Tres.1º bars charging them extra. Does the venue issue R5 corrective invoices anyway,
  or declare the difference itself?
- **S14. Series.** May full invoices (F1) and their replacements for tickets (F3) share one series?
  May correctives of tickets (R5) and of full invoices (R1–R4) share one?
- **S15. Backups held abroad.** Is a continuous backup held in another country "conservación fuera
  de España" (art. 22.2) when the master copy stays on the venue's server in Spain? If we hold it,
  are we a third party under art. 19.3, and is a third party outside the EU a prior notice
  (art. 19.4) or an authorisation (AEAT procedure GZ05)?
- **S16. Restoring an old backup.** No source addresses a server restored from an old copy that
  re-issues numbers. Our default: a new installation number and new series before trading resumes;
  keep every record and AEAT reply; send nothing automatically for a conflict; list each case for the
  venue's adviser. Is that reasonable, and is anything to be communicated to AEAT?
- **S17. Selling by weight (Q46; legal metrology, not tax).** (a) A certified scale that works out
  the price and sends weight, price per kilo and total to the till, which only records and prints
  them: are the scale and the till one controlled instrument, does our software need a notified
  body's assessment or certificate (and each release a new approval), and who signs the declaration
  of conformity? (b) What Waitron does today, staff typing in the weight read off a certified scale
  and the till pricing it: does it comply, and does it need anything more, such as the total shown
  on the scale or a mention on the ticket? (c) If this is outside your field, whom should we ask?
- **S18. A change of legal name, same tax ID (Q37(d)).** Each record keeps the name it was written
  with. Which name must a record written before the change but sent after it carry: the one on the
  invoice issued, or the one AEAT's census now holds? And a cancellation, written after the change,
  of an invoice issued before it?
- **S19. Keeping a chain's later records unsent (Q47).** Each record carries the fingerprint of the
  one before it. Waitron keeps the later records of a chain unsent while an earlier record's answer
  is unknown, and after three refusals in a row with one code, retrying the first held record
  hourly. After a single refusal, including a duplicate refusal (3000) where AEAT holds a different
  or cancelled record under that number and date, it keeps sending; a cancellation of a refused
  invoice is kept back on its own (Q40) and holds nothing behind it.
  AEAT's test service accepted, without warning, records chained to a refused record, to one refused
  as a duplicate and to a cancellation it never received. Given «no pueden quedar RF generados sin
  remitir a la AEAT» (developer FAQ §5) and the hourly retry (OM art. 16.4), may we hold them, or
  must they be sent? If we may, until when, and what must we keep?
  *(2026-11-14: since A1420 PR 2, a run of `1112` refusals, a date in the future, holds nothing.)*
  *(2026-12-28, A2571: a technical error of AEAT's own (1241, 1243, 1256, 1288) holds nothing either:
  the same record is sent again by itself and may arrive after its successors. AEAT's test service
  accepted two such late records without a warning, 28 and 29 December. The hold after three refusals
  in a row is gone too: only the wait behind an unknown answer remains. Neither is in the Spanish
  text, which was already sent.)*
  *(2026-12-29, A2571: records also wait while AEAT refuses the whole sending. This is not in the
  Spanish text already sent either.)*

**Review list: read, and correct only where we are wrong.**

- **R1.** A ticket whose first print failed, so the customer never had it, prints as the original
  when it first succeeds; a print after a delivered original is a «duplicado» (art. 14).
- **R2.** A card payment slip with no invoice number and no QR, printed beside the ticket, is not an
  invoice (V0298-26). We keep it unaltered and linked to its invoice.
- **R3.** "No tax (0%)" is offered only for goods donated to non-profits (LIVA 91.Cuatro); an
  amount outside the scope of VAT is recorded N1 with its reason.
- **R4.** An F3 or a corrective invoice may be issued by another server of the same taxpayer (FAQ-DEV
  §17; AEAT FAQ on traceability). A foreign consumer without a Spanish tax ID gets a full invoice
  identified by passport (03), never 07 (V2305-24; error 1126).
- **R5.** Installation numbers: replacing the hardware while keeping the database keeps the number;
  nothing is communicated when a chain stops. And Q44's interim answers on emailed full invoices,
  with the consent request saying how the invoice will arrive and how consent is withdrawn
  (TRLGDCU 63.3).
- **R6.** Modelo 303: where only part of a purchase's VAT is deductible, the full base is declared
  and the percentage applied to the VAT only; the duplicate check on a supplier's invoice number
  applies within a calendar year.

### Las preguntas (español, para el asesor)

> **Contexto.** Somos fabricantes de un software TPV para restauración en territorio común, en
> modalidad VERI\*FACTU. El cliente es una SL que emite sobre todo facturas simplificadas. Hemos
> investigado cada cuestión en las fuentes primarias (BOE, FAQ de la AEAT, consultas de la DGT) y
> citamos lo que hemos encontrado. Solo le pedimos lo que esas fuentes no resuelven. Le agradeceríamos
> un presupuesto cerrado para esta lista.
>
> **S1. Momento de expedición.** El IVA se devenga al prestarse el servicio (art. 75.Uno.2º LIVA) y la
> FAQ de la AEAT sitúa ahí la obligación de facturar. ¿Expedir la factura simplificada cuando la mesa
> paga, en la misma visita y tras el servicio, cumple el «momento de realizarse la operación» del
> art. 11.1 del RD 1619/2012? ¿Puede expedirse antes, al tomar la comanda, sin servicio ni cobro?
>
> **S2. La precuenta.** La FAQ de la AEAT admite «facturas simplificadas proforma o sin validez
> fiscal» si después se expide y entrega la factura, y exige conservar los documentos preparatorios
> vinculados a ella. ¿Es la precuenta de un restaurante uno de esos documentos? ¿Es obligatoria o
> aconsejable la leyenda «no es factura»?
>
> **S3. Pagos parciales durante la comida.** ¿Lo que un comensal paga a cuenta antes de que la mesa
> haya sido servida del todo es un pago anticipado (art. 75.Dos LIVA) que exige su propia factura
> (art. 2.1 RD 1619/2012)? Terminado el servicio, ¿pueden cobrarse pagos parciales y expedirse una
> sola factura con el último pago, en la misma visita?
>
> **S4. Cuándo se presta el servicio de una comida.** ¿Plato a plato, o al terminar la comida? De ello
> depende la fecha de operación de una factura completa de una cena que pasa de medianoche (usaríamos
> el día en que termina, por analogía con la V1476-13) y el tipo aplicable si cambia el tipo de IVA
> (art. 90.Dos LIVA). ¿Podemos tomar la fecha de expedición como fecha de devengo, ya que casi siempre
> coinciden?
> _12-11-2026:_ a la espera de su respuesta, el propietario ha optado por la fecha de expedición: la
> factura completa muestra solo la fecha en que se crea, la misma que recibe la AEAT, sin una fecha
> de operación aparte.
> _15-11-2026:_ la factura expedida un día posterior al de la venta indica además la fecha de la
> operación, y la declaración de IVA la imputa a ese periodo.
>
> **S5. Pago inferior y redondeo en efectivo.** Aceptar en caja un importe menor como pago total, tras
> la comida pero antes de expedir la factura, ¿es un descuento del art. 78.Tres.2º LIVA, si la AEAT
> entiende «simultáneamente» como el momento del devengo? Al redondear al alza un total en efectivo a
> 5 céntimos, ¿esos céntimos forman parte de la base imponible?
>
> **S6. Deudas no cobradas.** Si un cliente no identificado se marcha sin pagar, ¿el IVA es en la
> práctica irrecuperable (umbral de 50 euros, reclamación fehaciente y remisión de la rectificativa
> del art. 80.Cuatro)? ¿Un turista extranjero es «no establecido» a efectos del art. 80.Cinco.2ª?
> ¿Puede abonarse alguna vez esa deuda? Para una factura expedida y cobrada más tarde, ¿qué deben
> reflejar los libros registro (art. 80.Cuatro.A.2ª)?
>
> **S7. Pedido anulado con la factura ya expedida.** Proponemos un registro de anulación si no se
> sirvió ni se cobró nada (FAQ de desarrolladores, §17.2.d: la operación no llegó a existir) y una
> rectificativa si se había cobrado por anticipado (el pago anticipado devengó el IVA; art. 80.Dos
> LIVA). ¿Es correcto? ¿Debe remitirse la rectificativa si el cliente ya no está (art. 24.1 RIVA)?
>
> **S8. Señales.** La señal de una comida es un pago anticipado con su propia factura simplificada
> hasta 3.000 euros (por analogía con la V0950-26, que excluye el alojamiento). ¿Cómo debe reflejarla
> la factura final: solo el resto, o el total menos la base y la cuota de la señal?
>
> **S9. Facturas separadas en una misma mesa.** Según la V1002-22 (destinatario es quien hace el
> encargo), ¿puede cada comensal que pide sus propios platos recibir su propia factura simplificada?
> ¿Basta su petición de cuenta separada?
>
> **S10. Invitaciones.** Un producto regalado junto a una venta es un descuento (V0555-17). En una
> cuenta con productos a distintos tipos de IVA, ¿debe repartirse el precio cobrado entre todos según
> su valor, incluido el regalado, en lugar de dejar este a cero? Una mesa invitada por completo, sin
> cobro, ¿es autoconsumo valorado a coste (V2347-24; art. 79.Cuatro LIVA), y qué registro debe
> generar? ¿Es el precio de carta una medida aceptable del valor de mercado (art. 79.Dos LIVA)?
>
> **S11. Imprimir solo a petición, o nunca.** Dado que el destinatario no puede renunciar a la entrega
> (V1884-22), ¿cumple un local que imprime la factura simplificada solo si el cliente la pide, o que
> no la imprime nunca? ¿Mostrarla en pantalla o mediante un QR cuenta como entrega sin el
> consentimiento del art. 9?
>
> **S12. Anulación en un trimestre posterior.** Declarado ya el trimestre de la factura, ¿la anulación
> se regulariza mediante autoliquidación rectificativa de ese trimestre (art. 120.3 LGT) o en el
> periodo corriente (art. 89.Cinco.b LIVA)?
>
> **S13. Tipo de IVA erróneo detectado después.** Vendida a consumidores una bebida al 10 % en lugar
> del 21 %, el art. 89.Tres.1º LIVA impide repercutirles la diferencia. ¿Debe el local expedir
> rectificativas R5 igualmente, o ingresar la diferencia sin repercutirla?
>
> **S14. Series.** ¿Pueden compartir serie las facturas completas (F1) y las de canje de
> simplificadas (F3)? ¿Pueden compartir serie las rectificativas de simplificadas (R5) y las de
> completas (R1 a R4)?
>
> **S15. Copias de seguridad en el extranjero.** Una copia continua guardada en otro país, mientras el
> original sigue en el servidor del local en España, ¿es «conservación fuera de España» (art. 22.2)?
> Si la guardamos nosotros, ¿somos un tercero del art. 19.3, y para un tercero fuera de la UE basta la
> comunicación previa (art. 19.4) o hace falta autorización (procedimiento GZ05)?
>
> **S16. Restauración desde una copia antigua.** Ninguna fuente trata un servidor restaurado desde una
> copia antigua que vuelve a usar números. Nuestro criterio: nuevo número de instalación y nuevas
> series antes de volver a facturar; conservar todos los registros y respuestas de la AEAT; no enviar
> nada automáticamente ante un conflicto; y dejar cada caso a la vista del asesor del local. ¿Es
> razonable? ¿Hay que comunicar algo a la AEAT?
>
> **S17. Venta a peso: cálculo del importe en el TPV.** Nuestro TPV (Waitron) expide las facturas como
> SIF y funciona en un navegador con un servidor local en el establecimiento. Algunos clientes venden
> productos a peso. Le planteamos dos situaciones:
>
> **(a) Balanza conectada que calcula el importe.** Una balanza verificada (examen UE de tipo,
> clase III, marcado M), con visor propio para el cliente, pesa, calcula el importe con su propio
> precio por kilo y envía por cable al TPV el peso, el precio por kilo y el importe. El TPV solo los
> registra e imprime, sin recalcular nada.
>
> - ¿Forman la balanza y el TPV un único instrumento sujeto a control metrológico (Directiva
>   2014/31/UE, Real Decreto 244/2016, Orden ICT/155/2020)?
> - ¿Necesita nuestro software una evaluación o un certificado de un organismo notificado, y cada
>   nueva versión una nueva aprobación?
> - ¿Quién debe firmar la declaración de conformidad del conjunto: el fabricante de la balanza,
>   nosotros o el establecimiento?
>
> **(b) Sin conexión, peso introducido a mano.** El empleado pesa en una balanza verificada, lee el
> peso en su visor y lo teclea en el TPV. El TPV lo multiplica por su propio precio por kilo e
> imprime en el ticket el peso, el precio por kilo y el importe.
>
> - ¿Es esto conforme con la normativa de metrología legal y de protección del consumidor?
> - ¿Exige algo adicional, por ejemplo que el cliente vea el importe en la propia balanza, o una
>   mención concreta en el ticket?
>
> **(c)** Si estas cuestiones quedan fuera de su ámbito, ¿a quién nos recomienda consultar: un
> organismo notificado, el Centro Español de Metrología o el órgano de metrología de la comunidad
> autónoma?
>
> **S18. Cambio de razón social con el mismo NIF.** Si el restaurante cambia su razón social, ¿qué
> nombre debe llevar un registro generado antes del cambio pero remitido después: el que figura en la
> factura expedida o el que la AEAT tiene ya en el censo? ¿Y una anulación, generada después del
> cambio, de una factura expedida antes?
>
> **S19. Retener los registros posteriores de una cadena.** Cada registro lleva la huella del
> anterior. Hoy retenemos sin remitir los registros posteriores de una cadena mientras se desconoce
> la respuesta a un registro anterior, y tras tres rechazos seguidos con el mismo código,
> reintentando cada hora el primero retenido. Tras un rechazo aislado, también por duplicado (error
> 3000) cuando la AEAT conserva con ese número y fecha otro registro distinto o uno anulado,
> seguimos remitiendo; una anulación de una factura rechazada se retiene sola y no retiene nada
> detrás. En el entorno de pruebas, la AEAT aceptó sin avisos registros encadenados a uno rechazado,
> a uno rechazado por duplicado y a una anulación que nunca recibió. Dado que «no pueden quedar RF
> generados sin remitir a la AEAT» (FAQ de desarrolladores §5) y que hay que reintentar el envío al
> menos cada hora (OM art. 16.4), ¿podemos retenerlos o debemos remitirlos? Si podemos, ¿hasta
> cuándo y qué debemos conservar?
>
> **Para revisar: corríjanos solo si nos equivocamos.**
>
> - **R1.** Si la primera impresión falló y el cliente nunca recibió la factura, la primera impresión
>   correcta es el original; una impresión tras un original ya entregado es «duplicado» (art. 14).
> - **R2.** El justificante de pago con tarjeta, sin número de factura ni QR, impreso junto a la
>   factura, no es factura (V0298-26). Lo conservamos inalterado y vinculado a la factura.
> - **R3.** El tipo 0 % se ofrece solo para entregas de bienes donados a entidades sin fines
>   lucrativos (art. 91.Cuatro LIVA); un importe no sujeto se registra como N1 con su causa.
> - **R4.** Una F3 o una rectificativa puede expedirse desde otro servidor del mismo obligado (FAQ de
>   desarrolladores §17; FAQ de la AEAT sobre trazabilidad). A un consumidor extranjero sin NIF
>   español se le identifica en factura completa por pasaporte (03), nunca 07 (V2305-24; error 1126).
> - **R5.** Sustituir el hardware conservando la base de datos mantiene el número de instalación; no
>   se comunica nada cuando una cadena termina. Y las respuestas provisionales sobre facturas
>   completas por correo electrónico (PDF como «duplicado» si sigue a un original en papel, y a la
>   inversa; consentimiento recogido por el personal, indicando cómo se recibirá la factura y cómo
>   revocarlo, art. 63.3 TRLGDCU; PDF sin firma válido para empresarios, V2891-18; un reintento sigue
>   siendo el original).
> - **R6.** Modelo 303: con deducción parcial declaramos la base completa y aplicamos el porcentaje
>   solo a la cuota; el control de duplicados por número de factura del proveedor se aplica dentro de
>   cada año natural.

The English and Spanish Word copies of this list are dated 2026-10-09.

---

## mdiago's replies — 2026-07-27

The maintainer of [`mdiago/VeriFactu`](https://github.com/mdiago/VeriFactu) answered the
simplified Spanish list sent to a fellow implementer (kept out of this repository).

> **Status: a peer's view, backed in part by their in-house tax advisers. Not binding, not
> primary source.** Where a reply conflicts with something verified from AEAT or BOE text, the
> primary source wins and the conflict is recorded at the question.

| Q | Outcome |
| --- | --- |
| Q1 per-till SIF | Corroborated — then **CLOSED on primary source** (developer FAQ §4 + §5) |
| Q2 relayed transmission | Endorsed — then **CLOSED on primary source** (developer FAQ §5) |
| Q3 deliberate offline | **Answered — unfavourably.** Effectively closed |
| Q4 mixed modes | **Answered.** Closed |
| Q7 installation number | Partly answered — and reveals a practice we should *not* copy |
| Q8 clock | **Answered.** Closed — moved to [verifactu-findings.md](verifactu-findings.md) |
| Q9 source-available DR | **Substantially answered**; part (b) narrowed considerably |
| Q10 certificate gap | **Dissolved** — the premise was wrong; overlap two certificates |
| Q11 client key custody | Unanswered directly; answered by routing around it — see Q12 |
| — | New **Q12** on convenio 017, arising from their answer |

**A caveat on weighting their SaaS answer.** Their published product is a *library*, not a
billing system, which at first reading makes their view on hosted deployments advisory rather
than operational. It is more than that — Irene Solutions also runs a hosted REST API sold on
*"sin la complicación de preocuparnos de la gestión de certificados digitales"*, so they are
describing a model they actually operate. But that model is a **submission service behind
someone else's SIF**, not a hosted SIF. Their answer is good evidence for how a transmitter
should be set up, and weak evidence about our shape.

**Outstanding reciprocal obligation.** They could not locate the ERP-modules FAQ that Q1 rests
on and asked for the text. We offered to give back — send it.

---

## Q48: A664 retention and evidence process (added 2026-10-16)

**Owner decision, 2026-10-17 at 00:07:** you adopted the revised proposal for
specialist review. See the [recorded approach decision](../superpowers/specs/2026-10-16-a664-data-retention-design.md#owner-decision-2026-10-17-adopted-for-specialist-review).
You will send Q48. Relevant G1–G3 design agreement remains outstanding before any
product/report code; six years remains the discussion baseline, and G4/G5 remain
required. No enquiry was sent by this campaign. The dated proposals below preserve
their historical wording; their pending-owner statements are superseded by this decision.

**PROPOSED; owner/adviser approval pending; no implementation or enquiry.** This dated section adds to the historical list without changing earlier answers or numbering. The older “nothing blocks the build” note does not open A664’s approval gates.

### Initial 2026-10-16 proposal, retained as historical context

The initial questions below predate the owner’s answer at approximately 22:25. The dated revision after them supersedes their short live-allergy/contact expiry premise; those earlier windows are not the current proposal. No enquiry was sent.

English context: the [retention design](../superpowers/specs/2026-10-16-a664-data-retention-design.md), [complete static inventory](../superpowers/specs/2026-10-16-a664-retention-table-inventory.md) and [primary-source register](research/2026-10-16-a664-retention.md) distinguish invoices, RF, accounting/payment evidence, time records, payroll artifacts and service-only personal data. The legal clock texts are already researched (F01–F40, L1–L9); the unanswered work is their application to this venue and this proposed custody/erasure process. The proposed 30/90-day routine windows and 35-day recovery-copy ceiling are driver choices, not legal periods or owner decisions. All A664 product code, including reporting, waits for owner and relevant-adviser design agreement. No invariant change or protected-row purge is authorised.

### Fiscal/commercial adviser: apply the evidence map to this venue (G1)

> Para este restaurante y su régimen territorial y fiscal concreto, ¿puede revisar por escrito el mapa propuesto de documentos y señalar qué conjuntos constituyen la factura conservada, justificantes de los libros, prueba de cobro/devolución, constancia de remisión/aceptación y mera copia del RF? Necesitamos identificar los libros y su último asiento aplicable, los efectos de deducciones o regularizaciones pendientes y las actuaciones que cambian el cómputo, no un plazo único desde la fecha de factura. Para RF pendientes, rechazados o con expediente abierto, ¿qué prueba adicional debe conservar este proceso concreto y qué hecho permite cerrar el expediente a efectos de conservación?
>
> ¿Resulta suficiente el paquete propuesto para los documentos identificados, con originales íntegros, contexto de esquema/versión, relaciones y límites de cadena, lector sin el servidor de venta y acceso electrónico para la Administración? Revise el destino y ubicación reales y la custodia tras el cierre o fallecimiento del titular. Indique cualquier documento o acceso que falte. Esta revisión no solicita autorización para cambiar cadenas, numeración ni protecciones de inmutabilidad.

Obtain the actual acquiring/provider agreements from the operator before classifying contractual dispute evidence; this is a factual input, not a question the statute or adviser can answer without those agreements. Do not ask whether every merchant inherits the PSP/AML retention duties (F30–F37).

### Refer to a labour specialist/gestoría for actual labour artifacts (G2)

> Para el convenio de hostelería y la organización de este centro, ¿qué campos y documentos del mapa acreditan jornada, resumen mensual a tiempo parcial, nómina/cotización, ausencias y meras previsiones de turnos? Confirme la identidad mínima que debe acompañarlos, las correcciones y accesos necesarios y cómo se aplican a estos documentos concretos las distintas obligaciones ya identificadas en L1/L2/L6/L8/L9. ¿Qué hechos o reclamaciones de este centro exigen una conservación adicional y quién autoriza levantar cada retención? Los cierres de período no se destruirán mientras esa clasificación esté pendiente.

### Refer to a privacy specialist with the controller for the proposed process (G3)

> Para los usos reales de este restaurante, ¿son necesarias y proporcionadas las ventanas operativas propuestas, y qué base del artículo 6 y excepción del artículo 9 permiten tratar las notas identificables de alergias o salud? Revise la retirada al acabar el servicio y la conservación mínima ante una incidencia, incluidas las notas ya incorporadas a instantáneas inmutables. Necesitamos un tratamiento concreto cuando no exista ya una base para conservar el original y el almacenamiento actual no permita retirarlo sin alterar historia protegida; una vista ocultada no resuelve esa copia.
>
> ¿Cuándo corresponde bloqueo del artículo 32, frente a custodia documental o limitación de uso, con qué responsabilidades/plazos aplicables, quién conserva las claves y quién puede acceder? Revise también la propuesta de copias de recuperación inaccesibles con caducidad máxima de 35 días, borrado de versiones/réplicas, reaplicación de supresiones antes de abrir una restauración y respuesta sobre copias ya entregadas a terceros. Indique si debe acortarse el retraso o cambiar el proceso antes de habilitarlo, y los contratos/roles/destinos que faltan comprobar.

These referrals do not ask the fiscal adviser to certify the GDPR programme. The controller’s wider notices, rights, contracts, breaches and accountability work remains separate. G4 needs measured storage/restore results; G5 needs a separate protected-storage decision and any explicit permission for conflicting invariant changes. Written answers here do not substitute for either. No answer is recorded yet.

### Dated revision, 2026-10-16 after the owner’s answer at approximately 22:25

**Current proposal; not owner agreement or legal clearance.** The owner leans towards one shared schedule for live undeleted business/evidence, including dinner allergy evidence, with unnecessary identifying information assessed separately and potentially shorter retired-record periods. The [current table-by-table field audit](../superpowers/specs/2026-10-16-a664-personal-data-audit.md) finds explicit names/contact fields and linkable staff/payment/health fields in the schema; no actual venue data was inspected. This revision replaces the initial proposal to remove live allergy notes at service end and to apply automatic short contact expiry. Six years is a discussion baseline for the common schedule, not a blanket statutory rule. The actual longest applicable floor and actual venue clocks remain to be agreed. No G0–G5 gate is waived; all product/report code waits for owner and relevant G1–G3 agreement.

**Fiscal/commercial adviser (G1):**

> Para este restaurante, revise la propuesta de un calendario común para los registros empresariales y probatorios vivos, incluidos los hechos sobre alergias del pedido. Identifique los libros y su último asiento real, los documentos que constituyen facturas, RF, justificantes de cobro/devolución y pruebas de incidencias, y cualquier período especial o interrupción aplicable. El punto de partida propuesto es seis años por conjunto anual; no se presume un plazo legal único desde la creación de la fila. Indique qué obligación aplicable exigiría ampliar el calendario común y qué hechos probatorios deben conservarse aun cuando el operador oculte, archive o marque un registro como eliminado. La suficiencia y accesibilidad del archivo y la custodia tras cierre siguen pendientes de su revisión.

**Labour specialist/gestoría (G2):**

> Para el convenio y los documentos reales del centro, valore la inclusión de los registros vivos necesarios de personal en ese calendario común. Distinga jornada, resúmenes, nóminas/cotización, ausencias y planificación, manteniendo sus propios hechos iniciales y mínimos de L1/L2/L6/L8/L9. Concrete la identidad mínima del trabajador y de los actores que debe seguir vinculada a las pruebas, los accesos necesarios, las reclamaciones y quién levanta las retenciones. La baja laboral o la suspensión de una cuenta no demuestra que ya puedan eliminarse esas identidades; tampoco justifica conservar credenciales obsoletas.

**Privacy specialist with controller, coordinated with G1/G2 (G3):**

> Valore si el calendario común propuesto es necesario y proporcionado para cada categoría viva, especialmente las respuestas de alergias, descripción del comensal, asignaciones de platos, notas de salud y datos laborales. Determine la base del artículo 6 y la excepción aplicable del artículo 9. Identifique los datos personales identificativos que dejan de ser necesarios y deben retirarse antes, frente a las identidades mínimas y hechos que todavía acreditan una obligación o reclamación. La política común no autoriza conservar datos innecesarios; tampoco se presume que terminar la cena permita destruir sus pruebas de alergias.
>
> Para registros realmente retirados, sustituidos o archivados, concrete las obligaciones y plazos restantes, los hechos iniciales reales del centro, el bloqueo del artículo 32 cuando proceda, las retenciones por litigio y las condiciones de destrucción. La retirada inmediata o en el siguiente barrido diario, sin período adicional, es solo una propuesta cuando no quede deber, retención, dependencia ni protección de almacenamiento. Ocultar, archivar o pulsar Eliminar no acredita esos requisitos. Mantenga la evaluación de copias/restauraciones, retraso de recuperación propuesto de 35 días, roles, contratos, claves y destinatarios de la versión inicial. Si el original protegido no puede retirarse sin alterar historia inmutable, indique el tratamiento y la escalada necesarios; una vista ocultada no elimina el original.

No answer or owner/adviser agreement is recorded. No Q48 enquiry has been sent. G4 still requires measured storage/restore results; G5 remains a separate protected-storage decision, with separate explicit permission for any invariant conflict.

---

## Data protection questions for a privacy specialist (added 2026-10-22)

**For a privacy specialist or data-protection lawyer, not the asesor fiscal.** These come from the
[A980 design](../superpowers/specs/2026-10-22-a980-data-protection-design.md) §9, where every
quotation below has its source in the provenance table. Q48 (G3) already asks which Article 9
exception covers diners' allergy notes; these do not repeat it. Nothing here is built that
depends on the answers, and no enquiry has been sent.

### Q54. The AEPD's simplified tool, the record of processing and a DPO, for a restaurant that records allergies (added 2026-10-22)

**Why we ask.** The till lets staff note a diner's allergy against a seat ("window, seat 2:
peanut"), usually without a name, and the table can be linked to a booking that has one. The
AEPD says its Facilita RGPD tool «no podrá utilizarse para tratamientos que impliquen un alto
riesgo para los derechos y libertades de las personas, como datos de salud». GDPR art. 30.5 lifts
the record-keeping duty for firms under 250 staff «a menos que el tratamiento que realice pueda
entrañar un riesgo para los derechos y libertades de los interesados, no sea ocasional, o incluya
categorías especiales de datos personales»; the three triggers are alternatives, and a
restaurant's staff and invoice processing is not occasional. Art. 37.1.c requires a DPO where «las
actividades principales» consist of «el tratamiento a gran escala de categorías especiales de
datos»; recital 97 says core activities are the controller's primary activities, «no …
el tratamiento de datos personales como actividades auxiliares», and recital 91 says one doctor,
health professional or lawyer is not «a gran escala» (said of impact assessments). (a) and (b) are open; (c) and (d) ask you
to confirm our reading.

**2026-11-25:** do not send (c) as written. Parliament passed a new article 30(5) on 24 November that,
once the Council adopts it and it takes effect, drops the triggers (c) relies on. P11 of the
[curated list](2026-11-06-adviser-questions.md#for-the-privacy-specialist) asks about the new rule.

> Un restaurante anota, cuando el cliente lo comunica, las alergias de los comensales de una mesa
> (por ejemplo «ventana, asiento 2: cacahuete»), normalmente sin nombre, para preparar la comida
> con seguridad; la mesa puede estar vinculada a una reserva con nombre y teléfono. También lleva
> el registro diario de jornada y emite facturas completas con el NIF de clientes autónomos.
>
> **(a)** ¿Son esas anotaciones «datos relativos a la salud» (art. 4.15 RGPD) de una persona
> identificable, también cuando no figura el nombre?
>
> **(b)** La AEPD indica que Facilita RGPD «no podrá utilizarse para tratamientos que impliquen un
> alto riesgo …, como datos de salud». ¿Puede este restaurante usar Facilita, o debe hacer su
> propio análisis de riesgos?
>
> **(c)** Confírmenos que la excepción del art. 30.5 RGPD no se aplica, porque basta uno de sus
> supuestos y el tratamiento de personal y facturación no es ocasional, de modo que el
> restaurante debe llevar el registro de actividades de tratamiento.
>
> **(d)** Confírmenos que no debe designar delegado de protección de datos: su actividad
> principal es la restauración, las notas de alergias son auxiliares (considerando 97), no trata
> categorías especiales «a gran escala» (art. 37.1.c RGPD; considerando 91, dicho de las evaluaciones de impacto) y no figura en la
> lista del art. 34.1 LOPDGDD.

---

### Q55. A former employee's email and sign-in details (added 2026-10-22)

**Why we ask.** The design proposes keeping a former employee's email for one year after she
leaves, the period in ET art. 59.1 («Las acciones derivadas del contrato de trabajo que no tengan
señalado plazo especial prescribirán al año de su terminación»), then clearing it and keeping her
name with her time record. It also proposes deleting her PIN, password, two-factor secret and
enrolments, Google link, passkeys, recovery codes and pending passkey challenges when the account
is deactivated: the software already deletes exactly these when a manager resets a login or re-invites a suspended person, so this extends existing
security behaviour (GDPR art. 32) rather than setting a retention period.
(2026-10-24: built by A980 S4, so the box now deletes these at deactivation; an objection to (b)
would mean undoing it.)

> **(a)** ¿Es proporcionado conservar el correo electrónico de una extrabajadora durante un año
> desde la baja (art. 59.1 ET), para atender sus solicitudes y enviarle su registro de jornada, y
> después borrarlo conservando su nombre junto al registro? ¿Debe borrarse antes o conservarse más?
>
> **(b)** Proponemos borrar sus credenciales de acceso (PIN, contraseña, segundo factor,
> vinculación con Google, llaves de acceso, códigos de recuperación y desafíos de llave de acceso
> pendientes) en el momento de la baja, como medida de seguridad, sin tocar
> el registro de jornada ni otros registros. ¿Tiene alguna objeción?

---

### Q56. Blocking when erasure is refused because the law requires the data (added 2026-10-22)

**Why we ask.** LOPDGDD art. 32.1 says the controller «estará obligado a bloquear los datos cuando
proceda a su rectificación o supresión»; art. 32.2 defines blocking as preventing processing
«incluyendo su visualización, excepto para la puesta a disposición de los datos a los jueces y
tribunales, el Ministerio Fiscal o las Administraciones Públicas competentes, en particular de las
autoridades de protección de datos, para la exigencia de posibles responsabilidades derivadas del
tratamiento y solo por el plazo de prescripción de las mismas». When erasure is refused under GDPR
art. 17.3.b, nothing is erased. Two cases: a former employee's time record, which ET art. 34.9
keeps four years and says «permanecerán a disposición de las personas trabajadoras, de sus
representantes legales y de la Inspección de Trabajo y Seguridad Social»; and an invoice
customer's name, NIF and address, which a full invoice must carry (RD 1619/2012 art. 6.1.c, d
and e), whose copy must be kept (art. 19.1.b), and whose name and NIF the filed record has
already sent to AEAT. In
Waitron the sale and the filed record cannot be changed.

> **(a)** Si la empresa deniega la supresión por el art. 17.3.b RGPD, porque la ley le obliga a
> conservar el registro de jornada de una extrabajadora o los datos de la factura de un cliente
> autónomo, ¿debe aplicar igualmente el bloqueo del art. 32 LOPDGDD, ocultando esos datos de las
> pantallas habituales del personal? En el caso del registro de jornada, si se bloquea, ¿pueden
> seguir consultándolo la trabajadora y sus representantes legales, que el art. 34.9 ET menciona
> pero el art. 32.2 LOPDGDD no?
>
> **(b)** La dirección de correo a la que se envió una factura, ¿puede borrarse a petición del
> cliente una vez entregada, o conviene conservarla como prueba de la remisión?

---

### Q57. Waitron's role for bug reports and for its remote-access relay (added 2026-10-22)

**Why we ask.** When Waitron Cloud hosts or backs up a venue's data, Waitron is the venue's
processor under a GDPR art. 28 contract. Two other routes are unclear. First, Waitron plans to
receive bug reports from the box (technical logs and, when a manager chooses, a description of
what they were doing) and to use them to fix its own software. LOPDGDD art. 33.2 treats as
controller «quien figurando como encargado utilizase los datos para sus propias finalidades», and
GDPR art. 28.10 says that «si un encargado del tratamiento infringe el presente Reglamento al
determinar los fines y medios del tratamiento, será considerado responsable del tratamiento con
respecto a dicho tratamiento»: a processor that infringes the Regulation by determining the
purposes and means of processing is considered a controller for that processing. Second, when a venue turns on remote access, the
dashboard's encrypted traffic passes through Waitron's relay, which cannot read it; GDPR art. 4.2
counts «comunicación por transmisión» as processing.

> **(a)** Corregir su propio software con los informes de errores que envía el restaurante, ¿es
> una finalidad propia de Waitron que la convierte en responsable de esos informes (art. 33.2
> LOPDGDD, art. 28.10 RGPD), o un servicio prestado por cuenta del restaurante como encargado?
>
> **(b)** Si es responsable, ¿quedan los informes fuera del RGPD cuando se eliminan los datos
> personales antes del envío (registros enmascarados, sin texto escrito por el personal)? ¿Qué debe
> decir el aviso de privacidad del restaurante sobre ese envío?
>
> **(c)** El relé por el que pasa cifrado el tráfico del panel cuando el restaurante activa el
> acceso remoto, sin que Waitron pueda leerlo, ¿hace de Waitron encargado del tratamiento y exige
> contrato del art. 28 RGPD?

---

### Q58. Recording which employee performs each till operation (added 2026-10-22)

**Why we ask.** The till stamps the employee on every void, refund, cash-drawer opening and order
change, and the device on every clock-in; those stamps cannot be deleted. There is no location
tracking, video or sound. ET art. 20.3 lets the employer adopt «las medidas que estime más
oportunas de vigilancia y control para verificar el cumplimiento por el trabajador de sus
obligaciones y deberes laborales, guardando en su adopción y aplicación la consideración debida a
su dignidad». ET art. 64.5 gives the works committee the right to «emitir informe, con carácter
previo a la ejecución por parte del empresario de las decisiones adoptadas por este» on «f) La
implantación y revisión de sistemas de organización y control del trabajo», and art. 62.2 gives
staff delegates «las mismas competencias». LOPDGDD art. 87.3 requires criteria for the employer's
digital devices, in whose drafting «deberán participar los representantes de los trabajadores».

> **(a)** ¿Es este registro de operaciones por empleado una medida de vigilancia y control del
> art. 20.3 ET, o un «sistema de organización y control del trabajo» sobre el que el comité o los
> delegados de personal deben poder emitir informe previo (arts. 64.5.f y 62.2 ET)?
>
> **(b)** ¿Se aplica el art. 87.3 LOPDGDD a un TPV compartido que la empresa pone a disposición del
> personal?
>
> **(c)** ¿Basta con mencionarlo en el aviso de privacidad del personal, como proponemos, o hace
> falta una información previa específica?

---

### Q59. A privacy line on receipts and full invoices (added 2026-10-24)

**Why we ask.** The owner doubts that receipts or invoices usually carry a privacy notice, and we
found nothing that requires one. A simplified receipt names only the venue (RD 1619/2012 art.
7.1.d), so it normally collects no personal data. The exceptions are a customer who asks for their
tax number and address on it: a business customer (art. 7.2), or a private customer who needs them
«para el ejercicio de cualquier derecho de naturaleza tributaria» (art. 7.3). A full invoice
carries the customer's name, tax number and address (art. 6.1.c–e). For a private customer those
are plainly personal data, and so they are for a sole trader; LOPDGDD art. 19.2's presumption of a
lawful basis covers only sole traders and professionals acting as such. For a company they are
not: GDPR recital 14 leaves out data «relativos a personas jurídicas». GDPR art. 13.1 requires
the notice «en el momento en que estos se obtengan», that is, when staff take the details down.
LOPDGDD art. 11.1 allows «la información básica» plus «una dirección electrónica u otro medio» that
leads to the rest. The AEPD's duty-to-inform guide puts that first layer «en el mismo momento y en
el mismo medio en que se recojan los datos». Under the old law, a business told the AEPD that «en
las facturas y tickets no se dispone de espacio suficiente» and asked whether a sign in the shop
would do; Informe 0029/2011 said yes, if the sign carries the information the law then required and is
visible and readable, following earlier reports including a 2007 one
that the clause need not appear on a card-payment ticket. No text we read requires a line: RD
1619/2012 arts. 6.1 and 7.1 permit «cualesquiera otras menciones», and the same sentence of art. 7.1
(art. 6.1's is nearly alike) opens «sin perjuicio de los datos o requisitos que puedan resultar
obligatorios a otros efectos», which is the data-protection question we put to you. Waitron already
prints a footer text the venue types on every receipt the till prints, full invoices included. It builds nothing more until this is answered. The sources are in the
[A980 design](../superpowers/specs/2026-10-22-a980-data-protection-design.md) §4.1.1. (a) and (b)
ask you to confirm our reading; (c) is open.

> Un restaurante emite tiques (facturas simplificadas) sin datos del cliente y, cuando el cliente
> lo pide, facturas completas con su nombre, NIF y domicilio, que el personal anota en el TPV en
> ese momento. El programa permite imprimir al pie de cada tique un texto libre que escribe el
> restaurante.
>
> **(a)** Confírmenos que una factura simplificada sin datos del cliente no obliga a informar
> conforme al art. 13 RGPD, porque no se obtienen datos personales, y que por tanto no necesita
> ninguna leyenda de protección de datos.
>
> **(b)** Cuando se recogen el nombre, el NIF y el domicilio de un cliente particular o autónomo
> para una factura completa (o para una simplificada con los datos de los apartados 2 o 3 del
> art. 7 del Reglamento de facturación), confírmenos que basta con una primera capa (art. 11
> LOPDGDD) en el momento de la recogida, por ejemplo un cartel junto a la caja o una línea al pie
> de la factura con un enlace o dirección a la información completa, y que no es obligatorio
> imprimir en la factura el aviso completo del art. 13 RGPD.
>
> **(c)** ¿Recomienda incluir esa línea al pie de las facturas completas aunque el cliente sea una
> sociedad, cuyos datos no son datos personales (considerando 14 RGPD)? En su caso, ¿qué texto
> breve propone, también para la factura en PDF que se envía por correo?

---

### Q63. An invoice with someone else's name on a customer's tax number (added 2026-11-24)

**Why we ask.** A customer asks the restaurant for a copy of the personal data it holds. An
administrator searches for them, for example by tax number, and ticks their visits. Staff may have typed
that number on an invoice in another person's name by mistake: Jordi's NIF, 12345678Z, on an invoice for
Maria Puig at her address. If that visit is ticked, Jordi's copy holds the invoice, Maria's name and
address included. The results show each row's name, so the administrator can see it before ticking (A980
S3, decision 20; A2374). It is built as our best guess; no enquiry has been sent.

> Un cliente pide al restaurante una copia de sus datos personales (art. 15 RGPD) y un administrador
> busca sus visitas, por ejemplo por su NIF, y marca las que se copian. Por error, el personal anotó ese NIF en una factura a nombre y domicilio de otra persona.
>
> **(a)** ¿Debe la copia incluir esa factura, con el nombre y el domicilio de la otra persona, debe
> incluirla ocultando esos datos (art. 15.4 RGPD), o debe dejarla fuera?
>
> **(b)** ¿Basta con mostrar antes a quien prepara la copia el nombre que figura en cada factura, para que
> lo compruebe?

---

## Who to ask

**Primary — an asesor fiscal who has implemented a SIF.** Not a generalist gestor. These are
technical questions about the architecture of the invoicing system, and a tax filer will
answer the easy half ("yes, multiple series are fine") while missing the part that matters.
Ask up front whether they have advised on or certified a SIF.

> **Superseded 2026-07-27.** Q1 and Q2 no longer justify a consulta — see their notes. **Q9(a)
> is now the only item worth filing**, and it is a lawyer's question rather than an asesor's.
> The paragraph below is retained because the reasoning about *when* a consulta is worth it
> still applies.

~~**For Q1 and Q2 specifically — consider a consulta vinculante to the DGT.**~~ This is the only
route to a binding answer. Free, but 3–6 months. Both questions are load-bearing enough that
filing early and building on the provisional answer is defensible.

**Also worth trying — AEAT's Verifactu technical channel for developers.** Faster than DGT
and more likely to engage with the encadenamiento scoping directly. Non-binding.

**Q9 is not for the asesor fiscal.** It concerns liability for distributing source-available
software rather than the operation of our own SIF, and carries the largest financial exposure
here. Take it to a lawyer, and file **Q9(a)** as a DGT consulta vinculante — on its own, now
that Q1, Q2 and Q9(b) have all come off the list.

---

## ~~BLOCKING~~ — both CLOSED 2026-07-27

> **Nothing in this document blocks the build, and these two are not merely demoted — they are
> answered by AEAT's own text.** Both fell to a single source: the developer FAQ v1.3, §4
> *"Cómo identificar un SIF"* and §5 *"Arquitecturas de los SIF"*.
>
> Do not ask either. **Do** read the conditions §5 attaches to the split architecture — they are
> binding design constraints, recorded in [verifactu-findings.md](verifactu-findings.md).
>
> Both questions are retained in full, with the pre-source reasoning intact, so that a future
> reader can see what was inferred and what was sourced.

### Q1. Is a till that syncs to a shared backend within minutes an independent SIF?

> **Also moot under the server-as-SIF design, 2026-08-01 (#33).** That design makes the *server* the
> SIF, so whether a *till* qualifies as one no longer arises; the already-closed **Q2** (relayed
> submission) becomes non-load-bearing; and **Q5(a)** (one series per till) is reshaped — a series now
> belongs to the server-SIF, and two concurrent SIFs must issue under disjoint series. See
> `../superpowers/specs/2026-08-01-local-server-sif-and-failover-design.md`
> §§1, 3, 11. A full re-read of this list against the new architecture is a backlog task.

> 🟢 **CLOSED 2026-07-27 on primary source, same trip as Q2.** The developer FAQ answers the
> sync-frequency worry twice over:
>
> **§5** blesses the exact configuration — a till that generates the RF itself, prints the QR,
> hands over the invoice, *"y en tiempo real traslade todo ello al backoffice central"*. Real-time
> connection to a central server is expressly contemplated and does **not** collapse the tills
> into one SIF. The ERP-modules FAQ we were worried about concerns modules that do *not* generate
> locally; ours do.
>
> **§4** then confirms the partitioning directly: where one product carries several facturaciones
> — different OEFs, or one OEF's *"distintos centros de facturación independientes, como
> tiendas"* — each needs its own installation number *"porque **se consideran SIF
> independientes, como si fueran «SIF virtuales»**"*.
>
> Both are recorded in [verifactu-findings.md](verifactu-findings.md). **Do not ask this.**

The corroboration that preceded the source, retained because it is what justified building on:

> mdiago runs exactly this shape in
> production: chains are keyed per installation number, one per till, and *"todos nuestros
> sistemas envían de forma inmediata en cuanto hay conexión"* — i.e. frequent sync with
> independent per-till chains, which is precisely the configuration Q1 worried about. They state
> AEAT permits it (*"lo cual está admitido por la AEAT"*,
> [discussion #214](https://github.com/mdiago/VeriFactu/discussions/214)) and have never been
> challenged on it.
>
> Combined with the AEAT trazabilidad FAQ already quoted in
> [verifactu-findings.md §1](verifactu-findings.md) — *"cada TPV se considera que es un SIF"* —
> the residual risk is small. What is still missing is any primary source addressing **sync
> frequency** specifically, which is the narrow thing Q1 actually asks. Worth raising if an
> asesor is already engaged; no longer worth blocking on or filing a consulta for.

**Why it matters.** Per-till chains are lawful only if each till is its own SIF. AEAT's
ERP-modules FAQ contrasts real-time centrally-controlled modules (one SIF, one chain) against
decentralised modules uploading *monthly* (separate SIFs). We sit between them, and AEAT's
wording is hedged (*"puede entenderse"*). If this resolves against us, per-till chains
collapse into one chain per issuer, which would require asking a server for the next chain
position before completing any sale — breaking offline operation entirely.

> Un TPV genera localmente y de forma autónoma sus propios registros de facturación de alta,
> su huella y su código QR, sin conexión en tiempo real con ningún sistema central y sin ser
> controlado por él. Puede operar así indefinidamente. Cuando hay red, sincroniza con un
> servidor común (local o en la nube) en cuestión de minutos.
>
> **¿Se considera cada TPV un sistema informático de facturación independiente a efectos del
> artículo 7.c) de la Orden HAC/1177/2024, con su propia cadena de registros de facturación?**
>
> La FAQ de la AEAT sobre módulos de un ERP contrapone módulos interconectados y controlados
> en tiempo real (un solo SIF, un solo encadenamiento) frente a módulos inconexos que remiten
> los registros al ERP una vez al mes (SIF diferentes). Nuestro caso es intermedio: la lógica
> obligatoria es descentralizada, pero la sincronización es frecuente.
>
> ¿Qué factor es determinante — dónde se genera el registro, o con qué frecuencia se
> sincroniza? ¿Existe algún umbral de frecuencia a partir del cual la AEAT consideraría que
> los TPV forman un único SIF?

### Q2. May a node other than the till transmit the till's records to AEAT?

> 🟢 **CLOSED 2026-07-27 on primary source. Do not ask this.** AEAT's developer FAQ v1.3 §5
> *"Arquitecturas de los SIF"* describes our design and declares it valid:
>
> > Alternativamente […] igualmente sería válida una arquitectura en la que sea **la propia TPV
> > la que genere el "Registro de alta de factura" directamente**, procediendo también a su
> > impresión con el código QR y entrega al cliente, y en tiempo real traslade todo ello al
> > backoffice central, **para que este último sistema proceda a su envío a la sede electrónica**
> > en la modalidad VERI\*FACTU. Ese **backoffice haría de instrumento para la remisión del
> > fichero sin más**.
>
> That is Waitron, sentence for sentence. AEAT also states the general principle: *"las
> arquitecturas «mixtas», que son aquellas en las que intervienen varios programas, componentes
> o sistemas, incluso de fabricantes distintos, no son contrarias a la normativa y pueden
> utilizarse."*
>
> **The conditions it attaches are now implementation requirements**, recorded in
> [verifactu-findings.md](verifactu-findings.md). The load-bearing one: the link between till and
> backoffice must be *"indefectible y necesaria […] no quede a decisión del usuario"*, with no
> orphaned invoices or records in either direction.
>
> This was findable all along — [who-to-ask.md](who-to-ask.md) flagged §5 as answering Q2 and
> noted the PDF resists normal fetching. It needed downloading and extracting locally, which
> nobody had done. **Lesson: when a research note says a source resists fetching, that is a task,
> not a footnote.**

The reasoning that demoted it before the source was found, retained because it held up:

> mdiago endorsed the design directly (*"me parece la opción más adecuada"*, on security and
> chain-clarity grounds) but offered no source, and did not engage with the *volcado* FAQ. That
> alone would not be enough. What settles it is four things pointing the same way:
>
> 1. **Proof by existence.** Irene Solutions' hosted REST API *is* a central service transmitting
>    records generated by someone else's SIF, sold as a product, running for years. If relayed
>    transmission were prohibited, that product could not exist.
> 2. **AEAT built a route for it.** Convenio 017 exists precisely so a software company can
>    submit records on behalf of third parties. If a *different legal person* may transmit for
>    you, a different *machine within your own system* plainly may.
> 3. **The rule says "capacidad".** Art. 8.1 requires the SIF to *"tener capacidad de remitir"* —
>    a property of the system, not an instruction about which process opens the socket.
> 4. **Every cloud POS on the market works this way.** A reading that forbids it would make the
>    entire hosted segment non-compliant, which is not a reading AEAT can have intended.
>
> **The volcado prohibition is about *when the record is generated*, not who transmits it.** Its
> stated rationale — *"los clientes ya se habrán llevado las facturas impresas"* — is a complaint
> that nothing was recorded at the point of sale. Our tills record at the point of sale. That is
> the distinction the FAQ is drawing, and we are on the right side of it.
>
> **What actually remains is an implementation requirement, not a question:** the record must
> carry the **generating till's** `IdSistemaInformatico` and `NumeroInstalacion`, never the
> relaying node's. The relay is a transport detail; the SIF identity in the record is not. Get
> that wrong and the objection becomes real, because the records would then genuinely claim to
> have been produced centrally.
>
> Residual timing worries are not Q2 — they are Q3, which is answered.

**Why it matters.** Our design deliberately keeps the fiscal certificate off tills sitting on
counters — records chain at the till, flow upstream, and the nearest node holding the
certificate submits. This resembles the pattern AEAT rejected as *"remisión en diferido"*,
though that FAQ's stated rationale (the customer already left with a printed invoice)
arguably confirms the till is the SIF rather than prohibiting relayed transmission. If the
answer is that the SIF itself must transmit, certificates land on every till and the security
model changes substantially.

> Nuestro diseño mantiene el certificado fiscal fuera de los TPV por seguridad — un TPV es una
> tablet en un mostrador. Los registros se encadenan en el TPV, se transmiten al nodo superior
> (servidor local o nube) y **ese nodo, que custodia el certificado, los remite a la AEAT** en
> nombre del obligado tributario, normalmente en segundos.
>
> **¿Es válida esta remisión delegada, siendo el TPV el SIF que genera el registro pero no
> quien abre la conexión con la AEAT?**
>
> El artículo 8.1 del RD 1007/2023 exige que el SIF "tenga capacidad de remitir" — ¿se cumple
> esa capacidad si la remisión se ejerce a través de un nodo superior del mismo sistema?
>
> Nos preocupa la FAQ de la AEAT que rechaza el "volcado" al final del día de los registros de
> un sistema desconectado a un sistema conectado para su remisión. Entendemos que esa
> prohibición se refiere a tratar el sistema central como el punto de expedición (el
> razonamiento de la AEAT es que "los clientes ya se habrán llevado las facturas impresas"),
> y no a la mera transmisión técnica por cuenta del SIF que sí expidió. **¿Es correcta esa
> lectura?**

---

## DEMOTED — no longer gating

> **Q3 and Q4 below were demoted** when we decided to build Veri\*Factu mode only and defer
> non-Veri\*Factu until a user actually needs it. Both questions only bite for users with no
> usable connectivity, which no current deployment has. Worth asking if the asesor is already
> engaged — not worth waiting on, and not worth a consulta.

## IMPORTANT — affects scope and product shape

### Q3. Is an intentionally-offline till in Verifactu mode compliant?

> **Answered — and the answer is no.** mdiago: *"según el sentido de la norma, el concepto de
> «incidencia» no es compatible con «permanente y conocida de antemano»."*
>
> Short, but it is the reading the wording supports and it matches our own reasoning. Treat as
> settled unless an asesor says otherwise: **a user who knows in advance they have no
> connectivity cannot rely on art. 16.4 and must run non-Veri\*Factu mode.** This strengthens
> rather than weakens the decision to defer non-Veri\*Factu — it just means the deferral has a
> hard edge, and those users cannot be onboarded onto Veri\*Factu as a stopgap.

**Why it matters.** Some users have no usable connectivity and would sync once daily. Art.
16.4 tolerates outages indefinitely provided hourly retries continue, and there is no
deadline — but deliberate offline operation is not an outage. Determines whether these users
can stay in Verifactu mode or must run the substantially more expensive non-Verifactu build.

> Un TPV en modalidad VERI\*FACTU permanece deliberadamente sin conexión durante toda la
> jornada (el usuario no dispone de conectividad fiable), reintentando la remisión cada hora
> sin éxito, marcando `Incidencia="S"` y mostrando el aviso de registros pendientes. Al cierre
> recupera conexión y remite todo en orden cronológico.
>
> **¿Es esto una incidencia técnica amparada por el artículo 16.4 de la Orden HAC/1177/2024, o
> se consideraría de facto la "remisión en diferido" prohibida?**
>
> ¿Cambia la respuesta si la falta de conexión es permanente y conocida de antemano, en lugar
> de sobrevenida? ¿Existe algún criterio sobre incidencias prolongadas o recurrentes?

### Q4. Can one taxpayer run some tills in Verifactu and others in no verificable?

> **Answered — favourably. Close it.** mdiago states the calendar-year lock-in applies **per
> SIF, independently**, not per taxpayer: a new till may be registered in non-verificable mode
> mid-year even where other tills under the same NIF are already sending under Veri\*Factu,
> *"siempre que cada SIF cumpla por sí mismo los requisitos de integridad y trazabilidad."*
>
> They have not seen mixed operation in production — clients run one way or the other — so their
> half of this is doctrine rather than observed practice.
>
> **Upgraded to closed on primary source, 2026-07-27.** Chasing the FAQ text mdiago asked for
> turned up the AEAT answer directly:
>
> > Comercios con múltiples terminales que cada uno es un SIF, ¿pueden comportarse de forma
> > distinta? […] Es lícito disponer de varios SIF, especialmente cuando las necesidades
> > empresariales así lo justifiquen […] **la opción por una u otra modalidad no es conjunta para
> > el obligado a facturar.**
>
> That is AEAT's own text answering the exact question, including the mixed VERI\*FACTU /
> no-verificable terminal pair. **Q4 is settled: the mode election does not contaminate the
> taxpayer's other SIFs.** Do not spend asesor time on it.

**Why it matters.** Mode is per SIF, so per till — but the Verifactu election has a
calendar-year lock-in whose scope (per taxpayer or per SIF) we could not determine. A venue
with one reliable till and one in a dead spot is a realistic configuration.

> La modalidad se elige por SIF, de modo que un obligado tributario puede tener un SIF en
> VERI\*FACTU y otro en modalidad no verificable. Un mismo local podría tener un TPV con buena
> conectividad y otro sin ella.
>
> **¿Es admisible esta configuración mixta dentro de un mismo local y un mismo NIF?**
>
> La AEAT la desaconseja por generar "listados incompletos de facturas emitidas" — ¿supone eso
> algún riesgo real de requerimiento o sanción, o es sólo una molestia administrativa?
>
> Además: la permanencia obligatoria en VERI\*FACTU hasta el fin del año natural, **¿se aplica
> por obligado tributario o por SIF?** Es decir, ¿puede darse de alta un TPV nuevo en
> modalidad no verificable a mitad de año si otros TPV del mismo NIF ya operan en VERI\*FACTU?

### Q5. Series requirements — the part we could not source

> **(d)(i) no longer arises, 2026-11-28.** Waitron will issue no F3: a full invoice for a past ticket
> credits the ticket with a negative F2 and issues an F1 ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6 and D9). (d)(i) was
> answered by answer 1.14 in any case, and (d)(ii) stands as answered there. Do not ask (d).

> **(b) CLOSED on primary source, 2026-07-31.** RD 1619/2012 art. 6.1.a) makes a specific series
> for rectificativas obligatory *«en todo caso»* — read twice from the BOE. **(c) partly answered**:
> simplified invoices are absent from that mandatory list. **(a) remains open** — the article's
> example is *varios establecimientos*, not several tills in one. See
> [verifactu-findings.md §10.1](verifactu-findings.md). Do not re-ask (b).

> **(c) answered on primary source, 2026-09-29 — the 2026-07-31 reading was incomplete.** It read
> only art. 6.1.a)'s mandatory list. The last paragraph of art. 7.1.a) (BOE consolidated text,
> `buscar/act.php?id=BOE-A-2012-14696`, read 2026-09-29) says:
> *«Cuando el empresario o profesional expida facturas conforme a este artículo y al artículo 6 para
> la documentación de las operaciones efectuadas en un mismo año natural, será obligatoria la
> expedición mediante series separadas de unas y otras.»* So a taxpayer that issues both simplified
> and full invoices in one calendar year must keep them in separate series. Waitron's sale and
> substitution paths accept only a `standard` series (`packages/core/src/record-sale.ts`,
> `packages/core/src/record-substitution.ts`), so an F1 or an F3 would share the F2 tickets' series.
> Today every sale files as a simplified invoice (`counterparty: null` in `record-sale.ts`) and no
> route calls `recordSubstitution`, so no full invoice has shared the series yet. Build item:
> [backlog A1e](../backlog.md). Do not re-ask (c) as written; ask (d).

> **Update, 2026-10-04:** A231's implementation branch adds a `full` series and guards the F3 core
> path to it. This paragraph records the 2026-09-29 state; A231 still awaits review and landing.

> **(a) reshaped by server-as-SIF, 2026-08-01 (#33).** The subject of (a) has changed: under
> `../superpowers/specs/2026-08-01-local-server-sif-and-failover-design.md`
> a series belongs to the **server**-SIF, not the till, so "one series per till" is no longer the
> shape to ask about. What replaces it is a **hard architectural constraint, not an open question**: a
> venue runs **two** concurrent SIFs (active-active), and AEAT identifies a record by the triple
> `(NIF, NumSerieFactura, FechaExpedicionFactura)` — **not** by installation number — so the two
> servers **must issue under disjoint series**, or a same-day collision on that triple is a duplicate
> (AEAT error 3000). The Spanish below is now best framed as *"¿una serie por SIF-servidor, y qué
> exige que dos SIF concurrentes usen series disjuntas?"* rather than *"una serie por TPV"*. (The
> disaster-*restore* flow is different — the dead server is confirmed dead and numbering resumes above
> a high-water mark on the same series, no concurrency; see cloud-storage §5.)

> **The 2026-08-01 banner is out of date, 2026-09-30.** Two servers selling at once is off the table:
> the owner shelved it on 2026-09-05 and chose a warm standby that a person promotes. Only the
> primary sells (`CLAUDE.md` §5). Today a venue has one server and no failover at all. What does
> happen today is a restore, from a backup file or from the owner's bucket copy. Restoring a server
> that was filing gives it a new installation number, retires its invoice series and opens new ones
> (`runRestoreHooks` in `apps/server/src/restore.ts`; #248). So the Spanish **(e)** below replaces
> (a). It asks about one series per server-SIF, with the old series closed and new ones opened each
> time a restored server starts a new chain: is that allowed, and does it need a documented reason? The note
> above about numbering resuming on the same series after a restore describes the older cloud-storage
> design, not what the software does.

**Why it matters.** We assume one series per till. Research confirmed the chaining rules but
never verified the underlying series permission in RD 1619/2012 art. 6.1.a. Low risk, but it
is the foundation of the numbering scheme. The rectificativa question is the practical one:
it is the case where a single till needs two series (and, per art. 7.c, still one chain).

> **(a) is superseded — see the 2026-08-01 banner above; do not hand this (a) to an advisor as
> written.** Under server-as-SIF the question is a series per SIF-servidor, with disjoint series
> across the two concurrent SIFs — not "una serie por TPV". Kept verbatim per CLAUDE.md §6.
>
> **(a)** ¿Permite el artículo 6.1.a del RD 1619/2012 que un mismo obligado tributario utilice
> una serie de facturación distinta por cada TPV? ¿Qué exige exactamente "cuando existan
> razones que lo justifiquen" — basta una justificación operativa, debe documentarse, y puede
> la AEAT cuestionarla a posteriori?
>
> **(b)** ¿Deben las facturas rectificativas emitirse obligatoriamente en una serie
> específica, distinta de la de las facturas ordinarias?
>
> **(c)** ¿Y las facturas simplificadas (tickets) frente a las facturas completas — requieren
> series separadas o pueden compartir serie?
>
> **(d)** *(añadida el 29-09-2026)* Según el último párrafo del artículo 7.1.a) del RD 1619/2012,
> si en un mismo año natural se expiden facturas simplificadas y facturas completas, deben
> expedirse en series separadas. Por ello vamos a usar una serie para los tickets (F2) y otra para
> las facturas completas (F1), además de la serie de rectificativas. ¿Es correcta esta lectura? En
> particular:
>
> - (i) ¿La factura de canje (F3) debe ir en la serie de las facturas completas, o necesita una serie
>   propia?
> - (ii) ¿Las rectificativas de facturas simplificadas (R5) deben ir en una serie distinta de las
>   rectificativas de facturas completas (R1–R4), o pueden compartir una única serie de
>   rectificativas?
>
> **(e)** *(añadida el 30-09-2026; sustituye a la (a))* En cada local factura un único servidor, que
> es el SIF, con su propio número de instalación y sus propias series. Si ese servidor se pierde y se
> restaura desde una copia de seguridad, el servidor restaurado recibe un número de instalación
> nuevo y empieza una cadena nueva. Además, cerramos sus series y abrimos otras nuevas. ¿Es
> admisible abrir series nuevas por este motivo? ¿Debe documentarse la razón en algún sitio?

**(f), added 2026-10-03; revised 2026-10-04.** *(Dated note, 2026-10-29: the cloud registry proposed below was dropped; series names now come from the box's clock minute instead. The text is kept as written.)* Recovery must work on new hardware with an old
backup and no internet. The proposed allocation history lives outside that backup: a paper
register in the recovery pack, or a cloud registry for customers who subscribe. An administrator
can reserve an allocation on a phone over cellular service and enter it into the offline box.
Subscribers can also keep allocations reserved in advance on paper. Customers without the
service rely on paper. Device reports and AEAT lookups are additional evidence; absence from
either is not a reservation or proof of non-use.

The owner accepted short sequential codes when allocation history is available and longer random
emergency codes when it is not. Randomness reduces collision risk; it does not prove a code has
never been used. Returning to a short code is an explicit change to a freshly allocated series,
never a return to the old potentially reused series. The exact emergency format remains a
technical design question. Q33 covers installation identity and the recovery evidence.

> **(f)** *(revisada el 04-10-2026)* Tras una restauración o un conflicto abrimos series nuevas.
> Proponemos llevar las asignaciones fuera de la copia restaurada: en un registro en papel dentro
> del paquete de recuperación, o en un servicio opcional en la nube. Un administrador puede
> reservarlas desde su teléfono y transcribirlas al equipo sin Internet; también puede usar una
> reserva previa en papel. Las asignaciones abandonadas no se reutilizan.
>
> Cuando consta el historial, preferimos códigos cortos: FS, FS-2, FS-3. Si no hay historial
> fiable, proponemos un prefijo de emergencia más largo y aleatorio, con numeración correlativa
> dentro de esa serie. Más adelante el administrador puede cerrar esa serie y abrir otra nueva
> con un código corto, sin renumerar las facturas emitidas ni retomar una serie antigua.
>
> - (i) ¿Son la restauración, el conflicto y el posterior cambio de la serie de emergencia a una
>   serie corta motivos suficientes para abrir series nuevas? ¿Cómo deben justificarse?
> - (ii) ¿Hay algún inconveniente fiscal en estos formatos? ¿Deben incluir el año o el nº de
>   instalación, aparte de respetar los límites técnicos del formato de remisión?
> - (iii) Si al pasar de la serie de emergencia a la corta se mantiene la misma instalación y su
>   cadena, ¿basta con documentar el cambio de serie? ¿Exige este supuesto alguna otra actuación?

---

### Q13. Propinas — outside the VAT base, and off the invoice? (added 2026-07-31)

> **Reopened in part, 2026-10-18 (A793).** **(d)** below is new and open: ask it. (a)–(c) stay
> answered. Two statements in the banner below go further than the rulings' text, as
> [research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md) §1 and §5 show with quotes:
> the request in V3095-17 put the casino gambling tax as its only direct question; the DGT also
> answered on corporate tax, income tax, VAT and the gaming activities tax because the request discussed them. The casino
> regulation it quotes requires tips to go into boxes on the gaming tables (or at reception and the
> cash desk), and the ruling does not mention cards, so it is not "the card-present shape"; and its
> corporate-tax line holds only «en la medida en que» the tips are accounting income, on the casinos'
> own accounting rules. Binding VAT rulings on tips collected electronically include V2182-23 (2023, tips
> passed on to drivers), V5110-26 (2026) and V1808-22 (2022, tips a company keeps). For (c), RD 1619/2012 art. 7.1 allows «cualesquiera otras
> menciones» on a simplified invoice; our reading is that the tip may be printed as information,
> outside the «Contraprestación total», since it is not consideration.
> The booking question the banner calls a workforce/accounting matter is now **Q49**.

> 🟢 **CLOSED 2026-08-01 — moved to [verifactu-findings.md §11](verifactu-findings.md). Do not ask
> (a) or (b).** A voluntary tip is not *contraprestación*, so it is outside the base imponible del IVA,
> off the factura and out of the huella — the assumption the schema already encodes. The test is
> *voluntariedad*, **not** payment method, which is what answers (b): **V3095-17** (vinculante) is the
> case where the *house collects the tips into a tronco and redistributes them* — the card-present
> shape — and still holds them outside the IVA base. The card case does, though, create a **non-fiscal**
> duty the cash case does not: a tip collected through the merchant account is *ingreso* for the
> Impuesto sobre Sociedades and *rendimiento del trabajo* (with retención) for the employee. That is a
> workforce/accounting matter, not a fiscal-record one, and a product decision — it does not touch the
> factura or the huella.
>
> **Correction to this question's own citation:** **2174-03 is a consulta GENERAL, not vinculante** —
> the binding restatements are V3095-17 and V1808-22. **(c)** (whether to show the tip on the receipt)
> is the only genuine residual and it is a design choice, not an asesor question: no consulta requires
> it, and if shown it must be an amount *outside* the base imponible. **Provenance caveat:** PETETE
> failed TLS on every fetch, so the DGT consultas were read via faithful legal-database reproductions
> and cross-checked; confirm the exact wording on PETETE if an asesor engages.
>
> **Schema note, 2026-08-02 (#39).** The tip now lives on `tenders.tip_amount` (attributed to the
> payer who left it), not `sales.tip_amount` — #39 took it off the immutable sale row. The fiscal
> path is unchanged: the tip still never reaches `computeHuella`. The current picture is in
> [verifactu-findings.md §11](verifactu-findings.md).

**Why it matters.** The schema already asserts it. `tenders.tip_amount` is documented as the payer's
*"affirmed gratuity, non-taxable and on no invoice"* (the tip moved off the sale in #39), and
`record-sale.ts` hands the fiscal backend only `total`, never the tip, so the tip never reaches
`computeHuella`'s inputs. **None of that was ever put to an
advisor.** The sources are asesor commentary citing **DGT consulta vinculante 2174-03** — the DGT
text itself was not read. If the position is wrong, every invoice we have ever modelled understates
its base imponible, and the tip would have to enter `computeHuella`'s inputs.

The card-present case is the one commentary does not obviously cover: the tip is not a separate
gesture but part of a single card capture that exceeds the invoice total.

> **(a)** ¿Confirma que las propinas voluntarias entregadas por el cliente en un establecimiento de
> hostelería no forman parte de la base imponible del IVA y, por tanto, no deben figurar en la
> factura simplificada?
>
> **(b)** ¿Cambia esa conclusión cuando la propina se cobra junto con el importe de la factura en
> una única operación con tarjeta, de modo que el importe cargado al cliente excede el total
> facturado?
>
> **(c)** ¿Existe alguna obligación de documentar la propina frente al cliente, o basta con el
> justificante de pago de la entidad adquirente? Si la incluimos como bloque informativo separado
> al pie del ticket, ¿hay algún requisito de forma?

**(d) Suggested percentages, and a service charge added by default (added 2026-10-18, open).** The
A793 tips design shows no suggested tip percentages until this is answered. A tip stays outside VAT
only while it is voluntary. The DGT's tip rulings (V2182-23, V5110-26) quote an earlier ruling that
adds «en la medida en que no se haya establecido una cuantía fija», in so far as no fixed amount has
been set. The EU Court of Justice held in C-404/99 (Commission v France, 29 March 2001) that a
compulsory service charge is part of the VAT base, even when it is announced to customers and paid
in full to staff. No ruling covers an amount the guest is offered and may refuse, or a charge added
by default that the guest may ask to remove. Quotes:
[research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md) §§1–2.

> **(d)** Si el datáfono o el ticket sugiere porcentajes de propina que el cliente puede rechazar,
> ¿sigue siendo propina voluntaria fuera de la base imponible? ¿Y si añadimos por defecto un
> «servicio» que el cliente puede pedir que se quite? (Según la sentencia del TJUE de 29 de marzo
> de 2001, asunto C-404/99, el recargo de servicio obligatorio forma parte de la base imponible.)

---

### Q49. Card tips in the venue's books — income, or money owed to staff? (added 2026-10-18)

**For the asesor fiscal and the venue's accountant.** Not a Veri*Factu question: the tip stays off
the invoice and out of the huella whatever the answer.

**Why it matters.** A tip a guest adds to a card payment lands in the venue's bank account, and the
venue passes it to staff through payroll (the A793 design, which never treats a tip as the venue's
own money). The DGT's rulings point in different directions, and none settles the booking:

- **2174-03** (general, 2003, under the corporate tax law since repealed): a restaurant receives
  tips «como mero intermediario entre sus clientes y sus camareros», so they are neither taxable
  income nor, when shared out, an expense.
- **V3095-17** (binding, 2017, a casino): tips go into corporate tax «en la medida en que» they are
  accounting income, on the casinos' own accounting rules.
- **V1808-22** (binding, 2022, a website's tip button): tips a company obtains for itself go into
  its corporate-tax base, and stay outside VAT while they pay for nothing.
- In V1808-22 the DGT declined the request's bookkeeping question (one entry per tip, or one total)
  as outside its remit, and no ruling of the
  ICAC (the accounting standards institute) on tips was found.

Asked separately on the payroll side as [L6](asesor-laboral-questions.md). Quotes:
[research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md) §5.

> **(a)** ¿Cómo contabilizamos las propinas cobradas por datáfono que repartimos al personal: como
> ingreso y gasto, o como deuda con el personal? La consulta 2174-03 dice que la entidad las recibe
> «como mero intermediario entre sus clientes y sus camareros».
>
> **(b)** Si la casa se queda una parte de las propinas, ¿tributa esa parte en el Impuesto sobre
> Sociedades (consulta V1808-22) y sigue fuera de la base imponible del IVA?

---

### Q50. A fixed "service" charge on the bill — allowed by consumer law? (added 2026-10-18)

**Not a tax question.** This is consumer law, and the rules on restaurants differ by region. It is
asked only in case the owner ever wants a service charge: the A793 design adds none. Part (c) lets
the advisor point us elsewhere.

**Why it matters.** The consumer authority of Andalucía (Dirección General de Consumo, 29 November
2024) says no amount may be charged for cover or service, and a higher price for terrace service
may not be set as a percentage; its note names no regulation. The national consumer code (TRLGDCU)
requires the full final price, with any extra charges broken out, before the contract (arts. 20.1.c
and 60.2.c), and lists as abusive a surcharge that pays for no extra service the customer can accept
or refuse (art. 89.5). Our reading is that a compulsory "servicio" is exposed under art. 89.5; that
is a reading, not a ruling. If one were charged, it would be part of the VAT base (C-404/99, see
Q13(d)). Castilla y León's and Madrid's pages could not be read. Quotes:
[research/2026-10-18-a793-tips.md](research/2026-10-18-a793-tips.md) §2.

> **(a)** En nuestra comunidad autónoma, ¿podemos cobrar un «servicio» o un porcentaje fijo, o la
> normativa de restauración lo prohíbe? La Dirección General de Consumo de la Junta de Andalucía
> indicó el 29/11/2024: «No se puede cobrar ninguna cantidad por cubierto o por servicio porque tanto
> el servicio como el cubierto son inherentes a la prestación que se realiza por el
> establecimiento.», sin citar la norma.
>
> **(b)** Si es lícito, ¿cómo debe anunciarse en la carta y en el ticket (arts. 20.1.c, 60.2.c y 89.5
> TRLGDCU)?
>
> **(c)** Si estas cuestiones quedan fuera de su ámbito, ¿a quién nos recomienda consultar?

---

### Q14. Is a restaurant *precuenta* a *prefactura* for art. 29.2.j LGT? (added 2026-07-31)

> **Still OPEN — bounded search 2026-08-01 found no primary text on point.** A pass over PETETE and
> AEAT material for *"precuenta"* turned up the general prefactura/proforma treatment already in
> [verifactu-findings.md §8](verifactu-findings.md) (a *documento sin validez fiscal* that, once
> *expedido*, carries a preservation duty under art. 29.2.j LGT, amendable via a later logged record)
> but **nothing that names the restaurant *precuenta* specifically**. Whether AEAT's list *albaranes,
> proformas, prefacturas* is exhaustive is the interpretive hinge, and it is unresolved — this is the
> genuinely-still-open one of Q13/Q14/Q15, exactly as anticipated. Keep it for the asesor; do not
> treat the prefactura doctrine as settling the precuenta question.

**Why it matters.** It decides whether printing a bill obliges us to keep an append-only record of
every subsequent change to the order — see [verifactu-findings.md §8](verifactu-findings.md). AEAT's
developer FAQ says preparatory documents *«se expidan»* carry a preservation duty, with alteration
permitted only *«por medio de un registro posterior, que también deberá quedar anotado en el
sistema»*. **Their list reads *albaranes, proformas, prefacturas* and never says *precuenta*** —
treating the restaurant pre-bill as one of that family is our reading, not their word.

Part (b) is the design question: we intend to keep the working order mutable and log amendments,
rather than freezing it.

> **(a)** A efectos del artículo 29.2.j) de la LGT, ¿debe considerarse la "precuenta" que se entrega
> al cliente en un restaurante antes del pago como una prefactura o documento sin validez fiscal,
> con la consiguiente obligación de conservar su registro de forma inalterable?
>
> **(b)** En caso afirmativo, ¿basta con conservar un registro de las modificaciones posteriores,
> anotadas en el propio sistema, manteniendo el pedido modificable — o debe congelarse el estado
> del documento entregado?
>
> **(c)** ¿Debe la precuenta llevar mención expresa de que no tiene validez de factura, y existe
> algún requisito formal sobre su contenido o numeración que evite que se confunda con una factura?

---

### Q21. When a table asks for the bill — pre-bill first, or the invoice straight away? (added 2026-09-23)

**Why it matters.** Today the table screen has no "print the bill" action: charging the table takes
the payment, issues the invoice and prints the ticket in one step, so nothing is printed before
payment. *2026-09-30:* staff can now mark that a table has asked for the bill (#908). That mark
only shows on the floor plan and prints nothing. The counter already offers both orders of events per venue (invoice issued when the order is
confirmed, or a pre-bill then the invoice at payment), and the
[service design](../superpowers/specs/2026-09-20-service-ordering-and-billing-design.md) leaves the
timing for tables to be settled with the advisor. *2026-10-06 (#1285, A261-2c):* the counter no
longer issues the invoice when the order is confirmed; a quick sale is paid before preparation or on
collection, and its invoice is issued at payment either way. The two routes trade against each other:

- **Pre-bill, invoice at payment.** The order stays editable until payment, so a late dessert, a
  disputed item or an accepted shortfall is fixed before the invoice exists (a shortfall agreed before
  issue is a *descuento*, [verifactu-findings.md §12](verifactu-findings.md)). The cost is Q14: if the
  *precuenta* is a preparatory document, it must be preserved and its changes logged.
- **Invoice when the bill is presented.** Q14 does not arise, but every later change needs a
  rectificativa or a second invoice. Art. 11.1 says the invoice is issued *«en el momento de
  realizarse la operación»*, and whether that is when the meal is served or when it is paid is the
  point we cannot settle from the text.

Ask it beside Q14: the answer to one decides how much the other matters.

> **(a)** Cuando una mesa pide la cuenta, ¿podemos entregar una precuenta, sin validez de factura, y
> expedir la factura simplificada sólo en el momento del cobro? ¿O debe expedirse la factura al
> presentar la cuenta, por entenderse ya realizada la prestación del servicio (artículo 11.1 del RD
> 1619/2012, «en el momento de realizarse la operación»)?
>
> **(b)** Si cabe la precuenta, ¿qué ocurre si entre la precuenta y el cobro la mesa pide algo más o
> discute alguna partida? ¿Basta con modificar el pedido y dejar anotado el cambio en el sistema?
>
> **(c)** A la inversa, si expedimos la factura al presentar la cuenta y el cliente finalmente paga
> menos, o consume algo más, ¿procede siempre una factura rectificativa o una nueva factura?

**(d) and (e), added 2026-10-06 (owner).** The owner wants the general question asked as well:
whether we may, or should, issue the invoice before payment at all, at the counter as much as at the
table. #1285 retired issuing it at placement without an adviser answer, so that removal is a product
decision and does not settle the question.

> **(d)** Con carácter general, ¿puede un restaurante expedir la factura simplificada antes de que
> el cliente pague, por ejemplo al registrar el pedido, al servirlo o al presentar la cuenta? ¿O
> debe esperar al cobro? ¿Hay algún caso en que expedirla antes del cobro sea obligatorio y no sólo
> admisible?
>
> **(e)** En barra, cuando el cliente pide, se prepara el pedido y paga al recogerlo: ¿puede
> expedirse la factura al registrar el pedido, antes del cobro, o debe expedirse al cobrar? Y cuando
> el cliente paga antes de que se prepare el pedido, ¿es correcto expedir la factura en ese cobro,
> aunque el servicio todavía no se haya prestado?

---

### Q15. Short payment — a discount, or a bad debt? (added 2026-07-31)

> 🟢 **Core CLOSED 2026-08-01 on primary law — moved to [verifactu-findings.md §12](verifactu-findings.md).**
> A reduction agreed as payment in full **before the factura is issued** is a *descuento* — LIVA
> art. 78.Tres.2º (*«Los descuentos y bonificaciones que se justifiquen por cualquier medio de prueba
> admitido en derecho y que se concedan previa o simultáneamente al momento en que la operación se
> realice y en función de ella»*, the law's own text at BOE; corrected 2026-10-09, the wording first
> quoted here was the Manual práctico de IVA's, not the law's) keeps it **out of the
> base imponible**, so the invoice is issued for the amount actually agreed (€65 on a €70 bill), VAT
> on €65. This confirms the design assumption *"the reduction has to reach the bill before the invoice
> is issued"*. **(b)** once the factura is issued, correcting it needs a *factura rectificativa* —
> art. 80.Uno.2º (agreed descuento posterior) or the impractical art. 80.Cuatro incobrable route for a
> genuine impago; for €5 nobody does either. **(c)** cash rounding down is the same *descuento
> simultáneo*, applied before issuance so the invoiced and collected amounts coincide. **Residual:**
> the descuento-vs-impago characterization is interpretive but low-stakes at this size, and the exact
> art. 80.Cuatro thresholds should be confirmed at BOE (findings §12 flags them). Worth a sentence if
> an asesor is engaged; not worth a consulta.

**Why it matters.** It happens at the counter: the bill is €70, the customer is paying cash and is
€5 short, and staff accept €65 as payment in full. The two readings have different consequences and
the till has to record one of them.

- **A discount** — the sale really was €65. Taxable base €65, VAT on €65, one invoice, nothing
  outstanding. The reduction has to reach the bill *before* the invoice is issued.
- **A bad debt** — the sale was €70 and €5 is uncollectible. VAT stays due on €70 unless the base is
  formally modified, which for €5 nobody will ever do.

We assume the first for anything of this size, and want to know where the boundary sits — and
whether the answer changes once the invoice has already been handed over, since then reducing it
requires a factura rectificativa.

Cash rounding is the same shape at higher frequency: if cash totals are rounded to the nearest five
cents, the cash never matches the invoice exactly.

> **(a)** Cuando un cliente no dispone del importe completo y el establecimiento acepta un importe
> inferior como pago total, ¿debe documentarse como un descuento — reduciendo la base imponible y
> emitiendo la factura por el importe efectivamente cobrado — o como un crédito incobrable que
> mantiene la base imponible original?
>
> **(b)** ¿Cambia la respuesta si la factura ya se había expedido y entregado al cliente antes de
> conocerse el importe finalmente cobrado? En ese caso, ¿procede una factura rectificativa por
> diferencias?
>
> **(c)** Si se redondean los importes en efectivo al múltiplo de cinco céntimos más próximo, ¿debe
> el redondeo figurar como una línea o un descuento en la propia factura, de modo que el importe
> facturado y el cobrado coincidan?

---

### Q27. Money taken against a bill before its invoice exists, then a split (added 2026-09-26)

**Why it matters.** The owner decided on 2026-09-26 that a table's bill is invoiced when it is
fully paid, and that paying must be flexible
([service design §6](../superpowers/specs/2026-09-20-service-ordering-and-billing-design.md#6-take-contributions-without-consuming-somebody-elses-tip),
decision 3). The case that needs an answer:

- A table's bill is €120. One guest hands over €50 "towards the bill". No invoice exists yet.
- A second guest then asks for their own invoice for two items (€30). Staff move those two lines
  to a separate bill, take €30, and issue and print that bill's simplified invoice.
- The table returns to the original bill (now €90, with €50 already received) and pays the other
  €40. Only then is the original bill's simplified invoice issued, for €90.

So money is held for a while against consumption that has no invoice yet, and the lines that
invoice covers change after money was received. It also touches Q21 (pre-bill or invoice when the
bill is asked for) and Q14 (whether a *precuenta* is a *prefactura*).

**What the software does, 2026-09-30.** The server side of this has landed (#721, 2026-09-27;
[bill payments design](../superpowers/specs/2026-09-26-bill-payments-design.md)). The till does not
use it yet (service plan Task 15), so at the till every bill is still paid in one go, at the moment
its invoice is issued. On the server:

- a bill can take several payments, and no invoice exists until the payments cover the total;
- the invoice is issued in the same database transaction as whatever makes the bill fully paid. That
  can be a payment, or a change that lowers the total to what has already been received: lines moved
  or split away, a line removed, a quantity reduced, a comp or a discount;
- lines can be moved off a bill that has received money only if the bill's total stays at or above
  what it has received. Otherwise the move is refused, and staff move fewer lines or refund first
  (design §4.3);
- the daily cash-up counts each payment and refund on the day the money moves, separately from
  invoiced sales, and does not count it again when the invoice is issued (owner decision 2026-09-26,
  design §9a). (2026-12-26, A2458: a card payment confirmed after its business day ended counts on
  the day it is confirmed. If the day close then issues its bill's invoice, which the daily report
  counts on the day the bill was opened, it counts on the day the card was asked for. 2026-12-28: the
  daily report counts such an invoice on the day the bill was opened only until that day's report is
  written, and after that on the day it is issued. Money an old box hands back after an emergency
  switch counts on the day it comes back; the VAT return keeps the invoice's date.)

What waits for this answer: printing the invoice before anyone pays, and correcting it if the table
then splits (design §10).

The owner also wants the option of printing the invoice at the START, before anyone pays. If the
table then splits, the original has to be corrected. We would build that only after this answer.

> **(a)** En un restaurante que expide facturas simplificadas, ¿puede el establecimiento recibir
> uno o varios pagos parciales de los comensales a cuenta de la cuenta de la mesa, y expedir la
> factura simplificada sólo cuando la cuenta queda totalmente pagada? ¿Existe algún plazo máximo
> entre el primer cobro y la expedición?
>
> **(b)** Si, después de un pago parcial a cuenta, un comensal pide su propia factura por algunas de
> las consumiciones, ¿es correcto separar esas consumiciones, expedir para ellas una factura
> simplificada independiente, y expedir después la factura de la cuenta original sólo por las
> consumiciones restantes (con el pago parcial anterior aplicado a esa cuenta)?
>
> **(c)** Si, en cambio, la factura simplificada de toda la mesa se expide y se entrega ANTES de
> cobrar, y después los comensales piden facturas separadas, ¿procede una factura rectificativa de
> la original y la expedición de nuevas facturas por cada parte? ¿Hay un procedimiento más sencillo
> admitido en hostelería?
>
> **(d)** *(añadida el 30-09-2026)* Nuestro cierre diario de caja (un documento interno, no una
> declaración) recoge cada cobro a cuenta el día en que se recibe, separado de las ventas facturadas,
> y no lo vuelve a contar cuando después se expide la factura. Si la factura se expide otro día, el
> cobro y la venta facturada quedan en días distintos. ¿Hay algún inconveniente?

---

### Q28. A table leaves without paying — is the invoice still owed? (added 2026-09-26)

**Why it matters.** The service design lets staff record an *unpaid departure*: the guests left,
the table is released, and the unpaid amount and the staff member who recorded it are kept
([service design §8](../superpowers/specs/2026-09-20-service-ordering-and-billing-design.md#8-finish-the-visit-without-hiding-outstanding-bills)).
In a venue that invoices at payment, no invoice exists at that moment although the food was
served. Q15 (closed) covers a shortfall the venue ACCEPTS as payment in full, which is a discount;
this is the case where nothing is accepted and the debt stands.

The software can either issue the simplified invoice anyway, for the full amount, and record it as
unpaid; or issue nothing and keep the debt only in its own records until it is collected. We
assume the first is the safe reading, and we will not build unpaid departure until this is
answered. *(2026-10-01: built on the owner's decision without the asesor — see below.)*

> **(a)** Cuando un cliente abandona el restaurante sin pagar lo consumido, ¿debe el establecimiento
> expedir igualmente la factura simplificada por el importe total de lo servido, aunque no se haya
> cobrado, y registrarla en el sistema de facturación?
>
> **(b)** Si se cobra más tarde (en todo o en parte), ¿basta con registrar el cobro contra esa
> factura? Si no se cobra nunca, ¿el único cauce para recuperar el IVA es la modificación de la base
> imponible por créditos incobrables (artículo 80.Cuatro de la Ley del IVA)?

**Owner decided without the asesor, 2026-10-01: yes to (a), and to the first half of (b).** When a table leaves without paying, the
simplified invoice is issued for the full amount at that moment and filed like any other sale, and
a later payment is recorded against that invoice. Nothing is held back from the fiscal chain until
the money is collected. Recovering the VAT on a debt never collected (art. 80.Cuatro) is the
venue's own business and is not built. *(2026-10-02, C126: cancelling such a bill, by a person
holding `sale.rectify` or on the PIN of one who does (B33, 2026-10-02), now credits its whole invoice, VAT included, with a corrective invoice,
unless the cancel is refused (see Q32), and leaves the departure as recorded — see Q32, part (c).)* *(2026-11-26, CANCEL-UNSERVED PR 3: when such a bill never held a payment, names no customer, its receipt was never corrected or replaced and nothing on it was served, the cancel files a cancellation of its receipt under `sale.void` instead; when anything on it was served, the cancel is refused.)* *(2026-12-10, A1986: the box can now leave the unserved dishes off the invoice, or take them off one already issued; see `docs/backlog/fiscal.md`, the note of that date.)* *(2026-12-16, A1986: a bill already recorded as left without paying can no longer be cancelled; **Reopen bill** credits its receipt instead. `cancelPlacedOrder`, which cancelled it, is gone.)* The basis, quoted from the BOE
consolidated texts fetched 2026-10-01:

- Ley 37/1992 (IVA), art. 75.Uno.2.º — the tax falls due «En las prestaciones de servicios, cuando
  se presten, ejecuten o efectúen las operaciones gravadas»
  (<https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740>, last updated there 30/09/2026).
- RD 1619/2012, art. 2.1 — an invoice must be issued «por las entregas de bienes y prestaciones de
  servicios que realicen en el desarrollo de su actividad»; art. 11.1 — «Las facturas deberán ser
  expedidas en el momento de realizarse la operación»
  (<https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696>, last updated there 31/03/2026).

Built on this decision (service plan Task 17, lane B item B17): **Record unpaid departure** on the
till issues an invoice for the full amount for each unpaid bill not yet invoiced (a bill already
invoiced keeps its invoice), files it, records what each invoice still owes, when it owes anything,
with the reason, who recorded it and who authorised it (an invoice owing nothing is settled
instead), and closes the table. Collecting the debt later in full uses
the existing collect route; collecting PART of it is not built, because `settleSale`
(`packages/core/src/settle-sale.ts`) refuses a second settlement of one invoice and a settlement
whose payments do not add up to the amount due. The question stays open: if the asesor
answers otherwise, this is what changes.

**(c) A free dish that never came (added 2026-12-10, A1986, open).** On a takeaway receipt with two
VAT rates, the price charged is shared over every dish by menu price, a free one included
([Q29](#q29-how-a-discount-or-comp-appears-on-a-simplified-invoice-added-2026-09-26), the note of
2026-11-23). If the guests leave without paying and only the free dish was never brought, closing the
bill files nothing today, because that dish was charged at 0.00. The receipt's total is right, but the free
dish keeps its share of the VAT. A €30.00 wine (21%) served, with a free €12.00 burger (10%) never
brought, leaves 4.50 of VAT filed, where the wine alone is 5.21. The other way round, a €12.00 burger
served and a free €30.00 wine never brought, it is 1.80, where the burger alone is 1.09. Should we
issue a corrective invoice to correct the VAT? No enquiry has been sent.

> **(c)** En una factura simplificada de comida para llevar con dos tipos de IVA, repartimos el precio
> facturado entre todos los productos, incluido el regalado, en proporción a sus precios de carta. Si el cliente se marcha sin pagar y solo
> quedó sin servir el producto regalado, el total de la factura no cambia, pero el reparto del IVA sí
> cambiaría. Por ejemplo, un vino de 30,00 € (21 %) servido y una hamburguesa de 12,00 € (10 %)
> regalada y no servida: la factura lleva 4,50 € de IVA, y el vino solo llevaría 5,21 €. Al revés,
> servida la hamburguesa y no el vino regalado, lleva 1,80 € en lugar de 1,09 €. Hoy no emitimos
> ninguna rectificación en ese caso. ¿Debemos rectificar la factura para corregir el IVA?

---

### Q29. How a discount or comp appears on a simplified invoice (added 2026-09-26)

**Why it matters.** Q15 (closed) settled that a reduction agreed before the invoice is issued is a
*descuento* and stays out of the taxable base. It did not settle how the reduction is SHOWN. The
owner decided on 2026-09-26
([service design §7](../superpowers/specs/2026-09-20-service-ordering-and-billing-design.md#7-resolve-complaints-without-erasing-what-happened))
that:

- a discount lowers the line's own price, so the invoice shows the reduced price and no separate
  discount line;
- a whole-bill discount is shared across the lines in proportion, so each VAT rate's taxable amount
  drops by its lines' share;
- a comp (an item given free) appears as its own line at €0.00, beside its original price;
- an item sold by weight takes a discount by lowering its per-kilo price to a whole cent, so on a
  heavy item the discount actually applied can differ from the one agreed by a few cents (up to
  1 cent up to 3 kg, 2 cents up to 5 kg, 5 cents at 10 kg). A whole-bill discount can miss in the
  same way when the bill's other items cannot absorb the difference (for example, when the only
  other item is one given free). The invoice shows what was actually charged, and staff see it
  before confirming.

_2026-09-30, C90: the receipt now prints the dish at its full price with the comp or discount on a
line of its own beneath it._

_2026-10-21, A758-4 (owner D11): a full comp now prints «Descuento 100% -12,00 €» where (c)'s
example and the 2026-09-30 paragraph below say «Invitación -12,00 €»; the figures and the filed
record are unchanged. S10 already
treats a free item as a discount (V0555-17)._

_2026-10-28, A803 slice 1 (owner): an amount that leaves the dish at zero after an earlier discount
also prints «Descuento 100%», and on the ticket any other amount prints the percentage it took, as
«Descuento 10,01% -1,00 €»; a full invoice's row joining several steps still prints one row without
a step's percentage. The figures and the filed record are unchanged._

_2026-11-23, A445 (adviser answer 1.10): on a ticket at two or more VAT rates holding an item given
free, the filed record shares the price paid over every line by menu price, the free one included;
the ticket still prints the free item as given free, and a full invoice's row whose adjustment's
words would not describe its amount prints «Descuento» without a percentage. Question 14 of the
[19 November sheet](2026-11-19-adviser-meeting.md) asks the adviser to confirm._

**What the software does, 2026-09-30.** This is now built (service plan Task 11, #916). Staff can
comp or discount only a bill whose invoice has not been issued yet (an open bill of a table). The
filed record carries only the reduced price. The printed ticket, and the ticket the till shows
once the invoice is issued, use the usual layout (owner decision 2026-09-30): each dish at its full
price, then, after its extras, a line of its own for each comp or discount made on it, naming it and
the amount taken off. A comped burger prints at `12,00 €` with `Invitación -12,00 €` beneath it, and a bottle
with 10% off at `30,00 €` with `Descuento 10% -3,00 €`. A discount on the whole bill prints once,
on its own line after the goods and before the VAT breakdown. So the ticket shows each discount as
a line of its own, while the filed record has no lines at all: only totals and the VAT breakdown,
worked out from the reduced prices. When the bill's adjustment records no longer add up to what its
lines show (part of a discounted line cancelled afterwards, for one), each dish instead gets one
line for what it lost, and a discount on the whole bill is not shown on its own. One more case the
list above does not cover: a discount on a dish sold by the piece can split its line in two,
because every unit price must be a whole cent. Three croquetas at €3.33, less €1.00, are recorded
by the software as 2 × €3.00 and 1 × €2.99 (the filed totals are worked out from those); the ticket
shows both lines at €3.33 a unit (`6,66 €` and `3,33 €`, the second possibly after other dishes)
with `Descuento -1,00 €` beneath the first.

> **(a)** En una factura simplificada, ¿es correcto que, para un descuento concedido antes de la
> expedición, el ticket muestre la línea afectada a su precio habitual y, debajo, una línea propia
> con el descuento (por ejemplo «Descuento 10% -3,00 €»), mientras que los importes del registro
> de facturación, que no recoge líneas, se calculan con el precio ya reducido? *(30-09-2026: un
> descuento sobre el total de la cuenta figura en el ticket una sola vez, en su propia línea, antes
> del desglose del IVA.)*
>
> **(b)** Cuando el descuento se aplica al total de la cuenta, ¿es correcto repartirlo entre las
> líneas en proporción a su importe, de modo que la base imponible de cada tipo de IVA se reduzca en
> la parte correspondiente?
>
> **(c)** Una consumición invitada por el establecimiento, ¿puede figurar en el ticket a su precio
> habitual con una línea propia debajo que lo descuenta entero (por ejemplo «Invitación -12,00 €»),
> mientras que los importes del registro de facturación, que no recoge líneas, se calculan con su
> precio reducido, cero? ¿O debe omitirse del ticket? ¿Tiene alguna consecuencia en el IVA (por
> ejemplo, como autoconsumo) que el establecimiento entregue esa consumición sin contraprestación?
>
> **(d)** En productos vendidos al peso, si el descuento acordado se aplica redondeando el precio por
> kilo al céntimo, de modo que el importe descontado puede diferir en algunos céntimos del acordado
> (hasta 2 céntimos en una pieza de 3 a 5 kg, 5 céntimos en una de 10 kg) — también en un descuento
> sobre el total de la cuenta, cuando las demás líneas no pueden absorber esa diferencia —, ¿basta
> con que la factura refleje el importe efectivamente cobrado, que el personal confirma antes de
> aplicarlo?
>
> **(e)** *(añadida el 30-09-2026)* Los precios unitarios van siempre en céntimos enteros. Por eso un
> descuento sobre un producto vendido por unidades puede dividir su línea en dos, con precios
> unitarios distintos. Por ejemplo, 3 croquetas a 3,33 € con 1,00 € de descuento quedan en el
> sistema como 2 × 3,00 € y 1 × 2,99 € (los importes del registro de facturación se calculan a
> partir de ellas); el ticket muestra ambas líneas a 3,33 € la unidad, con «Descuento -1,00 €»
> debajo de la primera. ¿Es correcto que un mismo producto figure así en dos líneas con precios
> distintos?

---

### Q42. A bill paid later by bank transfer — invoice now, or a proforma and the invoice on payment? (added 2026-10-06)

**Why it matters.** The owner, 2026-10-06: *"We may still need to have the ability to issue an
invoice before it is paid. For instance, with a big invoice of 5,000 euros, it's unlikely that the
person will pay in the moment. We give them the invoice or we send them the invoice and then they
pay afterwards by, for instance, a bank transfer."* And: *"in Italy, I've seen companies send a
draft invoice, wait for payment, and then issue the final invoice. That may be the way forward, but
we need confirmation."* Nothing is designed or built for this until the asesor answers and the
owner decides.

It applies to both kinds of invoice:

- **The full invoice (F1)**, with the customer's NIF and address. A bill above €3,000 VAT included
  must be one: a simplified invoice is allowed up to that amount for restaurant services (RD
  1619/2012 art. 4.2.e, quoted in [verifactu-findings.md §15.3](verifactu-findings.md#153-the-deli-qualifies-for-facturas-simplificadas-twice-over);
  the [full-invoices design](../superpowers/specs/2026-10-03-full-invoices-at-till-design.md)
  requires an F1 from €3,000.01). On `main` the software issues no F1 yet: every sale files as a
  simplified invoice (`counterparty: null` in `packages/core/src/record-sale.ts`), and the F1 build
  (A231) is an open pull request.
- **The simplified invoice (F2)** the till prints as the receipt — for example a regular customer,
  or a group, who settles a bill of up to €3,000 by transfer later. An F2 as Waitron issues it names
  no customer, so there is nobody on the invoice to chase.

The two shapes we could build:

- **(a) Invoice now, paid later.** Issue the invoice at once, unpaid; the bill closes owing the
  amount; the transfer is recorded against that invoice when it arrives. Much of this exists for
  F2: an order can file its invoice with no payment (`issueUnpaidInvoice`,
  `apps/server/src/working-order-invoice.ts`), the amount due on each issued invoice (its total net of
  corrections; 0.00 once voided, 2026-11-25) is read in `apps/server/src/sale-due.ts`, and a table that leaves without paying already gets an F2 for the
  full amount, collected later (Q28, on the owner's 2026-10-01 decision); the dashboard's Orders
  screen filters unpaid orders and shows what each still owes (`apps/server/src/orders-list.ts`).
  Missing: recording a payment by transfer (collecting an issued invoice accepts only cash or card —
  `sale.unsupported_tender`, `apps/server/src/till-sale.ts`) and collecting part of what an issued
  invoice owes.

  **2026-11-21 product update.** Bill payments can take part of an issued invoice in cash or by
  card. Recording a bank transfer remains open. [Payment plan](../superpowers/plans/2026-11-19-a1308-one-way-to-pay.md)

- **(b) A proforma first, the invoice on payment** (the owner's Italian example). Send a proforma
  with no fiscal value; issue the invoice only when the transfer arrives, perhaps days or weeks
  after the meal.

What the texts say, quoted from the BOE consolidated texts fetched 2026-10-06 (RD 1619/2012 at
<https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696>, last updated there 31/03/2026; Ley 37/1992
at <https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740>, last updated there 02/10/2026). They
are why shape (b) is the one we cannot settle ourselves:

- RD 1619/2012, art. 11.1: «Las facturas deberán ser expedidas en el momento de realizarse la
  operación. No obstante, cuando el destinatario de la operación sea un empresario o profesional que
  actúe como tal, las facturas deberán expedirse antes del día 16 del mes siguiente a aquél en que se
  haya producido el devengo del Impuesto correspondiente a la citada operación.»
- Ley 37/1992, art. 75.Uno.2.º: the tax falls due «En las prestaciones de servicios, cuando se
  presten, ejecuten o efectúen las operaciones gravadas». Art. 75.Dos: «en las operaciones sujetas a
  gravamen que originen pagos anticipados anteriores a la realización del hecho imponible el
  impuesto se devengará en el momento del cobro total o parcial del precio por los importes
  efectivamente percibidos».
- RD 1619/2012, art. 2.1, last paragraph: «También deberá expedirse factura y copia de esta por los
  pagos recibidos con anterioridad a la realización de las entregas de bienes o prestaciones de
  servicios por las que deba asimismo cumplirse esta obligación conforme al párrafo anterior […]».
- RD 1619/2012, art. 6.1.i) (full invoice) and art. 7.1.c) (simplified invoice): the invoice carries
  «La fecha en que se hayan efectuado las operaciones que se documentan o en la que, en su caso, se
  haya recibido el pago anticipado, siempre que se trate de una fecha distinta a la de expedición de
  la factura».

[verifactu-findings.md §15.4](verifactu-findings.md#154-issue-and-deliver-at-the-moment-of-the-operation)
reads art. 11.1 as issuing a consumer's invoice when the sale happens, and Q21 asks whether, in a
restaurant, that moment is when the meal is served or when it is paid. If it is when the meal is
served, shape (b) does not work for a consumer. For a business customer the day-16 deadline gives
up to about six weeks, counted from when the tax fell due, not from payment. These readings are
ours, and they are what we ask the asesor to confirm or correct. AEAT's own words on proformas — lawful, and kept
unaltered once issued, under art. 29.2.j LGT — are quoted in
[verifactu-findings.md §8](verifactu-findings.md#8-pre-facturas-are-lawful-and-preserved-once-issued-added-2026-07-31);
whether a restaurant pre-bill counts as one is Q14, still open.

Ask it with **Q27** (money taken before the invoice exists; its part (c) is printing the invoice
before anyone pays), **Q28** (a table that leaves without paying: the same "invoice issued, paid
later" shape for an F2), **Q21** (pre-bill or invoice when the bill is asked for) and **Q14** (is a
*precuenta* a *prefactura*). Part (c) meets the full-invoices design's open decision 5: how an
issued F1 is cancelled or corrected, which the first F1 build will not do automatically. The same
decision asks which operation date an F1 carries for a service spanning dates, which sits beside
(b3).

> **(a)** *Factura ahora, cobro después.* Prestado el servicio (por ejemplo, una comida de grupo de
> 5.000 €), ¿podemos expedir la factura en ese momento, entregarla o enviarla sin haber cobrado, y
> registrar el cobro cuando llegue la transferencia?
>
> - **(a1) Factura completa (F1)**, con NIF y domicilio del cliente: ¿qué debe conservar o mostrar
>   el sistema sobre el importe pendiente de cobro (por ejemplo, una relación de facturas
>   pendientes, o la referencia de la transferencia al cobrarla)?
> - **(a2) Factura simplificada (F2)**, de hasta 3.000 €, IVA incluido (por ejemplo, un cliente habitual o un
>   grupo que paga días después): ¿es igualmente admisible, aunque la factura no identifique al
>   cliente? ¿Debemos conservar en otro sitio quién debe el importe?
> - **(a3)** Nuestro cierre diario de caja es un documento interno, no una declaración. ¿Cómo debe
>   tratar una factura expedida y no cobrada: como venta del día de expedición con el importe
>   pendiente aparte, y el cobro por transferencia en el día en que se reciba? ¿Hay algún
>   inconveniente?
>
> **(b)** *Proforma primero, factura al cobro.* ¿Podemos enviar al cliente una proforma o
> prefactura sin validez fiscal y expedir la factura sólo cuando se reciba la transferencia, días o
> semanas después de prestado el servicio? Lo preguntamos a la vista del artículo 11.1 del RD
> 1619/2012 («en el momento de realizarse la operación») y del artículo 75.Uno.2.º de la Ley
> 37/1992 (devengo «cuando se presten, ejecuten o efectúen las operaciones gravadas»).
>
> - **(b1) Factura completa (F1)**, a un empresario o profesional: ¿basta con expedirla antes del
>   día 16 del mes siguiente al devengo, aunque el cobro llegue después? Y si el destinatario de la
>   F1 es un particular, ¿cabe esperar al cobro?
> - **(b2) Factura simplificada (F2)**, a un consumidor final: ¿cabe esperar al cobro, o debe
>   expedirse en el momento de la comida?
> - **(b3)** Si cabe esperar, ¿debe indicar la factura la fecha de la operación, al ser distinta de
>   la de expedición (artículos 6.1.i y 7.1.c del RD 1619/2012)? Entendemos, según la
>   interpretación de la AEAT sobre albaranes, proformas y prefacturas (artículo 29.2.j de la LGT),
>   que la proforma enviada debe conservarse de forma inalterable y que cualquier cambio se anota como
>   un registro posterior. ¿Cambia algo por el hecho de que la factura se expida días o semanas
>   después?
> - **(b4)** De las dos formas, (a) y (b), ¿son lícitas ambas? ¿Cuál nos recomienda?
>
> **(c)** *Impago.* Si el cliente no paga nunca:
>
> - **(c1)** con la forma (a), la factura ya está expedida y registrada. ¿El único cauce para
>   recuperar el IVA es la modificación de la base imponible por créditos incobrables (artículo
>   80.Cuatro de la Ley 37/1992)? ¿Es igual para una F1 que para una F2? Para una F1, ¿qué
>   procedimiento recomienda para anularla o rectificarla si la operación no llega a cobrarse, o se
>   anula por acuerdo con el cliente?
> - **(c2)** con la forma (b), no se ha expedido ninguna factura. Si el servicio ya se prestó, ¿debe
>   expedirse igualmente la factura, aunque no se cobre?
>
> **(d)** *Señal o anticipo.* Si el cliente paga una señal antes del evento (por ejemplo, el 30 % al
> reservar), entendemos que el IVA de esa parte se devenga al cobrarla (artículo 75.Dos de la Ley
> 37/1992) y que debe expedirse factura por ella (artículo 2.1 del RD 1619/2012). ¿Es así, también
> cuando el cliente es un particular y la factura sería simplificada? ¿Cómo debe reflejar la factura
> final la señal ya facturada? ¿Cambia la señal la respuesta a (a) o (b) para el resto del
> importe?


### Q44. Sending a full invoice as a PDF, by email or on A4 — the owner's interim answers (added 2026-10-07)

**Why it matters.** A231d lets a full invoice (F1) reach the customer by email as a PDF, or printed
on an ordinary office printer, as well as on the receipt printer
([design](../superpowers/specs/2026-10-03-invoice-pdf-email-and-office-printing-design.md), whose
"Questions for the asesor" are the five parts below). The customer picks ONE way to receive the
original. On 2026-10-07 the owner answered the five parts in place of the asesor so the build (A231p)
can go ahead, with public F1 still disabled; the asesor is asked to confirm or correct each answer.
The owner's answers:

- **(a)** a PDF emailed after a paper original, or paper after an emailed original, is a «duplicado» and is marked so;
- **(b)** staff ask the customer and record the consent on the till; the customer does not sign or confirm anything;
- **(c)** keeping is the same as for a printed F1: the invoice's database record, from which the invoice can be drawn again. The PDF file sent is not stored;
- **(d)** to a business customer, before the business regime (Q45) applies, the PDF goes unsigned, with the QR and legend as on paper;
- **(e)** a retry after a failed or uncertain send is still the original.

Sources, each found word for word in the BOE or AEAT page fetched 2026-10-07: RD 1619/2012 art. 14.3
(a duplicate has the original's effect only in art. 14.2's cases, quoted in the design's register);
art. 9.2, sending an electronic invoice «estará condicionada a que su destinatario haya dado su
consentimiento»; art. 21.1, keeping by electronic means must ensure «su legibilidad en el formato
original en el que se hayan recibido o remitido»; art. 8.4, origin and integrity «se presumirá
acreditada cuando se haya expedido utilizando un sistema o programa informático en conformidad con
los requisitos»; DGT binding ruling V2891-18 (08/11/2018), an emailed PDF «con independencia de que
no haya sido firmada digitalmente por el emisor de la misma, tendrá la calificación de factura
electrónica»; AEAT's Veri*Factu FAQ, the QR on a PDF «no tendrá especialidades respecto de la que
corresponde a la emisión en papel». Part (c) is the one where the owner's answer departs from our
reading of art. 21.1: we read "the format sent" as the PDF itself, and the design proposed keeping it.

> Vamos a permitir entregar la factura completa (F1) por correo electrónico, en PDF, o impresa en
> una impresora de oficina (A4), además de en la impresora de tickets. El cliente elige una sola forma
> de recibir el original. Hasta tener su respuesta hemos decidido lo siguiente; le rogamos que lo
> confirme o lo corrija.
>
> **(a) Duplicados.** Cada factura tiene un único original (artículo 14.1 del RD 1619/2012). Si el
> original se entregó en papel y el cliente pide además el PDF por correo, lo enviamos marcado
> «duplicado»; y al revés, si el original se envió por correo y el cliente pide el papel. El artículo
> 14.2 sólo prevé duplicados cuando hay varios destinatarios o se ha perdido el original. ¿Es correcto
> marcarlo como duplicado, o debe ser otra cosa (por ejemplo, una copia sin valor fiscal)? ¿Cómo debe
> marcarse?
>
> **(b) Consentimiento.** El personal pregunta al cliente si quiere recibir la factura por correo y
> lo anota en la caja; el cliente no firma ni confirma nada por sí mismo. ¿Basta como consentimiento
> del destinatario (artículo 9.2 del RD 1619/2012) y, si el cliente es un consumidor, como
> consentimiento expreso del artículo 63.3 del Real Decreto Legislativo 1/2007? ¿Basta con que la
> revocación se comunique al personal o por escrito al establecimiento?
>
> **(c) Conservación.** De una factura impresa conservamos su registro en nuestra base de datos, a
> partir del cual puede volver a generarse. Haremos lo mismo con la enviada en PDF: no guardamos el
> fichero enviado. El artículo 21.1 del RD 1619/2012 pide, en la conservación por medios
> electrónicos, que se asegure «su legibilidad en el formato original en el que se hayan recibido o
> remitido». ¿Basta con conservar el registro, o debemos guardar el PDF tal como se envió? ¿Durante
> cuánto tiempo?
>
> **(d) Firma.** A un cliente empresario o profesional, antes de que le sea aplicable la factura
> electrónica obligatoria (Q45), enviamos el PDF sin firma electrónica, con el código QR y la leyenda
> igual que en papel, apoyándonos en el artículo 8.4 del RD 1619/2012 y en la consulta vinculante
> V2891-18 de la DGT. ¿Está de acuerdo?
>
> **(e) Reintentos.** Si el servidor de correo rechaza el envío, si la impresora rechaza el trabajo
> antes de imprimir, o si no podemos saber si el correo o la impresión llegaron a salir, tratamos el
> siguiente intento como el original, no como un duplicado. ¿Es correcto? ¿Y si el servidor de correo
> aceptó el envío pero el cliente dice que no lo ha recibido?

### Q45. When does structured business invoicing reach a restaurant's full invoices? (added 2026-10-07)

**Why it matters.** Once the business regime applies, an invoice to a Spanish business must be a
structured message and a PDF alone is not enough (RD 238/2026 art. 7.1, quoted in the A231d design's
register). A231 already holds Spanish business sales behind the owner's and the asesor's answer on
that date. The date is now set: [Orden HAC/1028/2026](https://www.boe.es/buscar/doc.php?id=BOE-A-2026-20587)
(BOE núm. 247, 5 October 2026) «entrará en vigor el día siguiente al de su publicación en el
«Boletín Oficial del Estado», dándose inicio al cómputo de los plazos» of
[RD 238/2026](https://www.boe.es/buscar/act.php?id=BOE-A-2026-7295)'s fourth final provision:
«Doce meses después, para los empresarios y profesionales cuyo volumen de operaciones […] haya
excedido de 8 millones de euros durante el año natural inmediato anterior» and «Veinticuatro meses
después, para el resto de los empresarios y profesionales». RD 1619/2012 art. 8 bis.1 says the
regime «no será de aplicación cuando se expida factura simplificada a que se refiere el artículo 4,
salvo las referidas en el artículo 7.2». Each quote was found word for word in the BOE text fetched
2026-10-07. Our reading: about October 2027 for the largest businesses, about October 2028 for the
rest, and a restaurant's full invoices to businesses are inside the regime.

> La Orden HAC/1028/2026 (BOE de 5 de octubre de 2026) entró en vigor el día siguiente a su
> publicación e inició el cómputo de los plazos de la disposición final cuarta del RD 238/2026: doce
> meses para los empresarios con un volumen de operaciones superior a 8 millones de euros, y
> veinticuatro meses para el resto.
>
> **(a)** ¿En qué día exacto termina cada plazo?
>
> **(b)** Un restaurante expide sobre todo facturas simplificadas y, a clientes empresarios que lo
> piden, facturas completas (F1). Entendemos que el artículo 8 bis.1 del RD 1619/2012 excluye las
> simplificadas, salvo las del artículo 7.2. ¿Deben las facturas completas a empresarios expedirse
> como factura electrónica estructurada desde esa fecha, también en hostelería? ¿Qué plazo aplica al
> restaurante: el de su propio volumen de operaciones o el del cliente?
---

### Q46. Selling by weight: when the till works out the price (added 2026-10-09)

**Not a tax question.** This is legal metrology (the rules on weighing instruments used in trade),
not tax. It is asked here because the advisor is the one contact engaged; part (c) lets them point us
to the right body instead of researching it at their hourly rate.

**Why it matters.** Some venues sell food by weight. Our reading of the rules, **not verified**: when
a till works out a price from a connected scale's weight, the two may together count as one legally
controlled weighing instrument. That would need an assessment of the combination, and possibly a
certificate for the till's software, with every release re-approved. The European guide that
approved testing bodies follow (WELMEC 2.10) is read as saying that pricing software running on a
web server is, for now, outside its standard approach. We need to know which of two set-ups we can
offer, and whether what Waitron already does is allowed.

- **(a) A connected scale that works out the price itself.** The scale is certified (EU
  type-examined, class III, with the M mark) and shows weight, price per kilo and total on its own
  customer display. It sends those three figures by cable to Waitron, which records and prints them
  without recalculating anything.
- **(b) No connection, weight typed in.** This is what Waitron does today. Staff weigh on a
  certified scale, read the weight off its display and type it into the till. Waitron multiplies it
  by its own price per kilo and prints weight, price per kilo and total on the receipt.
- **(c)** If this is outside the advisor's field, whom to ask: a notified body, the Centro Español
  de Metrología, or the regional metrology office.

> **Venta a peso: cálculo del importe en el TPV.** Nuestro TPV (Waitron) expide las facturas como
> SIF y funciona en un navegador con un servidor local en el establecimiento. Algunos clientes venden
> productos a peso. Le planteamos dos situaciones:
>
> **(a) Balanza conectada que calcula el importe.** Una balanza verificada (examen UE de tipo,
> clase III, marcado M), con visor propio para el cliente, pesa, calcula el importe con su propio
> precio por kilo y envía por cable al TPV el peso, el precio por kilo y el importe. El TPV solo los
> registra e imprime, sin recalcular nada.
>
> - ¿Forman la balanza y el TPV un único instrumento sujeto a control metrológico (Directiva
>   2014/31/UE, Real Decreto 244/2016, Orden ICT/155/2020)?
> - ¿Necesita nuestro software una evaluación o un certificado de un organismo notificado, y cada
>   nueva versión una nueva aprobación?
> - ¿Quién debe firmar la declaración de conformidad del conjunto: el fabricante de la balanza,
>   nosotros o el establecimiento?
>
> **(b) Sin conexión, peso introducido a mano.** El empleado pesa en una balanza verificada, lee el
> peso en su visor y lo teclea en el TPV. El TPV lo multiplica por su propio precio por kilo e
> imprime en el ticket el peso, el precio por kilo y el importe.
>
> - ¿Es esto conforme con la normativa de metrología legal y de protección del consumidor?
> - ¿Exige algo adicional, por ejemplo que el cliente vea el importe en la propia balanza, o una
>   mención concreta en el ticket?
>
> **(c)** Si estas cuestiones quedan fuera de su ámbito, ¿a quién nos recomienda consultar: un
> organismo notificado, el Centro Español de Metrología o el órgano de metrología de la comunidad
> autónoma?

### Q53. The software's declaración responsable: our draft of item d), and what the system code and the yes/no answers mean for us (added 2026-10-21)

**Why we ask.** The first release a venue runs needs its own declaración responsable (Orden
HAC/1177/2024, art. 15; design in
[`docs/superpowers/specs/2026-10-21-a940-declaracion-responsable-design.md`](../superpowers/specs/2026-10-21-a940-declaracion-responsable-design.md)).
The owner approved the producer (himself, for now) and asked for the points below to be checked
with you before the first release. Art. 15.1 d) asks only for «Componentes, hardware y software, de
que consta el sistema informático …, junto con una breve descripción de lo que hace dicho sistema
informático y de sus principales funcionalidades». Our draft of d) is below, in Spanish, as it would
be published; the list of functions is filled in per release from what that release can actually do.

**What we would like confirmed:**

- **(a) Is the draft of d) enough, and accurate?** In particular: we supply no hardware and the
  server may run on the venue's own computer or on a server in the cloud; an optional second server
  on site keeps a continuous copy and can take over. Does running the server in the cloud (operated
  by Waitron or by the venue) change anything in the declaration, or in who is the SIF?
- **(b) Item e) for this version.** The product is designed so that each country's fiscal rules come
  from a "country pack", and Spain could one day offer both VERI\*FACTU and non-VERI\*FACTU; each
  installation only ever uses one. But the first version only supports VERI\*FACTU. We read e) as a
  statement about the version declared, so «S» for this version (and g) not applicable), changing to
  «N» in the first version that ships a non-VERI\*FACTU mode, with its signature types in g). Is that
  right?
- **(c) Item f)** = «N»: each installation keeps the invoicing of a single taxpayer. Agreed?
- **(d) The two-character system code (b).** Art. 15.1 b) and the developer FAQ §4 (pp. 9–10): the
  code is ours, must not match another system of the same producer, and is globally unique only
  together with the producer's NIF («como si formara parte de él»); a new version does not make a
  new system. When the producer changes from the owner personally to a future Waitron company:
  (1) may the same two characters continue under the new producer's NIF, or must they change?
  (2) we read the change of producer as making a new system, so every installation then running
  starts a new installation number and a new chain — confirm, and what else it costs (each venue
  needs its new declaration; anything to notify?), and whether the new system may then record
  cancellations, corrective invoices and corrections of rejected records for invoices the old
  system issued, or how those should be made. We intend the box to do this automatically
  whenever the identity it runs under changes. (Widened 2026-11-11, as the A940 design §5.6 asks;
  the Spanish batch of 2026-11-05 already asks it.)
- **(e) Failover between hosting places.** A venue whose server fails over from its own box on site
  to a server hosted in the cloud (or back): the same software, the same producer, the same
  taxpayer; the server that takes over starts its own new installation number and chain (as our
  failover between two boxes on site already does). Does moving from on-site to cloud-hosted
  require a different two-character code, or any other change in the declaration or the records?

> **Borrador del apartado d) (para revisar):**
>
> d) Componentes, hardware y software, de que consta el sistema informático, junto con una breve
> descripción de lo que hace dicho sistema informático y de sus principales funcionalidades:
>
> Waitron es un software de punto de venta para restaurantes y bares. Se ejecuta en un servidor
> —un equipo del propio establecimiento o un servidor en la nube— con Linux y Docker, y los
> terminales del establecimiento (cajas, comanderos, pantallas de cocina y el panel de gestión) se
> conectan a él por la red mediante un navegador. Opcionalmente, un segundo servidor de reserva en
> el establecimiento mantiene una copia continua de los datos y puede sustituir al principal si este
> falla.
>
> Hardware: Waitron no incluye hardware propio; funciona en cualquier ordenador que cumpla lo
> anterior.
>
> Software: el servidor Waitron, que genera, encadena, conserva y remite los registros de
> facturación; la biblioteca @waitron/verifactu (versión indicada en el sistema), que construye cada
> registro, su huella y el contenido del código QR, y lo remite, y que cuenta con su propia
> declaración responsable; las aplicaciones de los terminales, que no generan registros de
> facturación; el agente de impresión; y los componentes de terceros de los que nos hacemos
> responsables: Node.js, SQLite, Litestream, Linux y Docker (la lista completa se muestra en el
> propio sistema).
>
> Cada instalación lleva la facturación de un único obligado tributario y aplica una única modalidad
> de cumplimiento, determinada por el paquete de país instalado; esta versión solo funciona como
> VERI\*FACTU.
>
> Principales funcionalidades: [lista de la versión, comprobada en cada publicación].

## USEFUL — reduces uncertainty, not blocking

### Q6. Consequences of breaching the hourly-retry duty

No source addressed enforcement. LGT art. 201 bis has no delay-specific tipo, so it is
unclear whether a breach falls under *tenencia* of non-conforming software, general
obstruction, or is effectively unenforceable.

> El artículo 16.4 de la Orden HAC/1177/2024 obliga a reintentar el envío "al menos una vez
> cada hora" durante una incidencia. El artículo 201 bis de la LGT no contempla un tipo
> específico por retraso en la remisión.
>
> **¿Qué consecuencia tiene incumplir el deber de reintento horario?** ¿Se consideraría que el
> sistema deja de ajustarse al artículo 29.2.j) LGT, con la sanción por tenencia de 50.000 €
> por ejercicio, o queda fuera del régimen sancionador?
>
> Y sobre la justificación exigida en el art. 16.4 ("deberán ser debidamente justificadas por
> el remitente si así se lo requiere la AEAT"): **¿qué nivel de justificación se acepta, y a
> partir de cuánto tiempo de incidencia cabe esperar un requerimiento?**

### Q7. Installation-number lifecycle

> **Partly answered — and it surfaces a practice to avoid.** mdiago: *"cambiamos el número de
> instalación cuando hacemos cambios de software; no tenemos en cuenta los cambios de hardware.
> Mantenemos histórico de todos los datos de cada cadena."*
>
> 🔴 **Do not copy this — now settled on primary source.** Developer FAQ §4: *"un cambio en dicha
> versión (cuando se actualiza, por ejemplo) **no significa que el SIF pase a ser otro SIF con
> Id. distinto**"*. A release therefore needs a new declaración responsable but **not** a new
> installation number and **not** a new chain.
>
> The tempting inference — §5 says a component change bumps the CPF's version, and AEAT calls
> each version *"un producto distinto"*, so surely a release starts a new SIF — conflates two
> senses. *Distinct product* is a **certification** concept (one DR per version); *distinct SIF*
> is an **identity** concept, and §4 rules version out of it explicitly. Rotating per release
> ends every chain on every release for no regulatory reason, irreversibly, since chains cannot
> be merged. Our rule stays: rotate on re-provisioning, **not** on upgrade.
>
> Their hardware answer is more useful — hardware changes do not trigger a new number, which
> matches treating the installation as a logical rather than physical identity. The remaining
> unknowns (reimage, relocation, retirement of a chain) are unaddressed.

The número de instalación must never repeat, including on reinstalling the same software on
the same reformatted machine. We need to know how far that extends before designing
provisioning.

> El nº de instalación no puede repetirse nunca para un mismo obligado. **¿Qué eventos exigen
> un nuevo número?** En concreto: reinstalación del software, reimagen del dispositivo,
> sustitución del hardware conservando los datos, traslado de un TPV a otro local del mismo
> NIF, y actualización de versión del software.
>
> Cuando un TPV se retira o se sustituye, **¿qué ocurre con su cadena de registros? ¿Basta con
> que termine, o hay que comunicar algo a la AEAT?**

### Q8. Clock accuracy on long-offline devices

> **Answered. Closed** — the substance has moved to
> [verifactu-findings.md](verifactu-findings.md). Short version: mdiago accepts internal clock
> drift and does not block invoicing, because the binding constraint at submission time is
> AEAT's own tolerance on `FechaHoraHusoGenRegistro` (error `2004`), which they report as **240
> seconds** — far tighter than art. 7.f's one minute would suggest, but a *submission* check
> rather than a *generation* check.

The original question, retained for the record:

> El artículo 7.f de la Orden exige exactitud de fecha y hora "con un margen máximo de error
> admitido de un minuto". Un TPV puede permanecer días sin conexión y por tanto sin
> sincronización horaria.
>
> **¿Qué se espera de un dispositivo que no puede sincronizar su reloj durante ese tiempo?**
> ¿Es aceptable la deriva del reloj interno, o hay que impedir la facturación si no puede
> garantizarse el margen de un minuto?

### Q10. Is a certificate renewal gap an incidencia, or negligence?

> **Pointer, 2026-10-18:** open again if the overlap fails — see A795's design, worked example E8
> ([2026-10-18-a795-aeat-certificate-after-setup-design.md](../superpowers/specs/2026-10-18-a795-aeat-certificate-after-setup-design.md)).

> **Dissolved 2026-07-27 — the premise was wrong.** Retained because the reasoning is still
> worth having if the mitigation ever fails.
>
> FNMT's seal procedure permits *"dos o más certificados del mismo tipo, y para un mismo
> suscriptor"* to be active simultaneously. So a gap is avoidable: apply for the successor
> months early and cut over. Asked how they handle it, mdiago said they renew far in advance and
> swap one for the other, and therefore have never faced the question. **Treat certificate
> overlap as the control, and this stops being a compliance question at all.**

**Why it matters.** An FNMT **sello de entidad cannot be renewed** — *"No existe la renovación
de certificados. Cuando el certificado haya caducado, se deberá solicitar uno nuevo."* Expiry
means a fresh application: a Registro Mercantil certification less than 15 business days old, a
contract signed with a representante certificate, a manual FNMT validation and a payment step.
Weeks, not minutes, and mostly outside our control. Submissions stop meanwhile.

This turns on the same distinction as Q3 — and lands on the wrong side of it. A network outage
is unforeseen; a certificate expiry date is known years in advance. If the answer is that a
renewal gap is not an incidencia, then certificate lifecycle stops being an operational nicety
and becomes a hard compliance control, with implications for how far ahead the scheduler must
warn and whether the system should refuse to trade rather than accumulate unsendable records.

> El certificado cualificado de sello de entidad de la FNMT no admite renovación: al caducar hay
> que solicitar uno nuevo, aportando certificación registral reciente y con validación manual por
> parte de la FNMT. El proceso puede durar semanas. Durante ese tiempo el SIF sigue generando y
> encadenando correctamente sus registros de facturación, pero no puede remitirlos a la AEAT.
>
> **¿Constituye esta situación una incidencia técnica amparada por el artículo 16.4 de la Orden
> HAC/1177/2024?**
>
> Nos preocupa que, a diferencia de un corte de red, la caducidad de un certificado es previsible
> con años de antelación, por lo que podría entenderse como falta de diligencia y no como
> incidencia sobrevenida.
>
> ¿Existe algún criterio sobre la antelación exigible en la sustitución de certificados? Y si la
> AEAT requiere al obligado durante ese periodo, **¿qué justificación se considera suficiente?**

---

### Q30. Which certificate permissions cover issuer and recipient consultations? (added 2026-09-27)

**Why it matters.** The default local-server SIF submits with the client's own certificate; Q16
covers the separate question of certificate custody in a future hosted SIF. AEAT's
[service description](https://sede.agenciatributaria.gob.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Veri-Factu_Descripcion_SWeb.pdf)
describes consultations as issuer (`ObligadoEmision`) and recipient (`Destinatario`), with optional
filters. That describes the request, not the authority granted to a particular certificate or
representative. Before relying on either consultation mode for a client, confirm the required
mandate and what proof to retain. An authorized preproduction query must separately check the
service's actual response; the asesor's opinion cannot establish that behavior.

> Nuestro SIF local utiliza el certificado cualificado del propio cliente para acceder a los
> servicios de la AEAT. La documentación del servicio permite consultar registros como emisor
> (`ObligadoEmision`) y como destinatario (`Destinatario`). En una modalidad futura podría actuar
> un representante o colaborador social con su propio certificado.
>
> **¿Qué autorización, representación o apoderamiento se necesita en cada caso para consultar los
> registros del cliente como emisor o destinatario, y qué justificantes debemos conservar?**
> ¿Cubre la autorización para remitir registros también estas consultas, o requiere un alcance
> distinto? ¿Existen límites para una consulta sin filtro de contraparte?

**Route.** Ask the asesor about the mandate and retained evidence. Ask AEAT's technical channel
about any unresolved service-permission detail, then verify it with an authorized preproduction
certificate. Do not treat a successful test as proof of a broader legal mandate.

---

### Q19. Several guests, one table — separate facturas, or one factura with *duplicados*? (added 2026-09-12)

> **Bounded search 2026-09-12 found nothing on point.** A full-text search of PETETE for `comensales`
> in DESCRIPCION-HECHOS returns **zero** documents across the whole 1997–2026 corpus (positive control:
> `restaurante` in the same field returns 3 pages). The nearest doctrine is **1693-02**, which gives the
> *destinatario* test but is a consulta **general** on the **repealed** RD 2402/1985 — see
> [verifactu-findings.md §15.2](verifactu-findings.md). This is genuinely unaddressed; do not treat the
> *comunidad de vecinos* answer as settling a restaurant table.

**Why it matters.** It decides what the till prints when a table splits, and the two candidate designs
are very different amounts of work. RD 1619/2012 **art. 14.1** allows only one original per invoice, and
**art. 14.2.a)** permits *duplicados* only where *«en una misma entrega de bienes o prestación de
servicios concurriesen varios destinatarios»*, each copy then having to carry *«la porción de base
imponible y de cuota repercutida a cada uno de ellos»* and the word *«duplicado»* (art. 14.4).

Two readings, and we need to know which is right before building:

- **(A) Each guest's consumption is its own operation** → N independent facturas simplificadas, one per
  guest. This is what the software already does (Move dishes to a new bill, `moveDishes`), and it needs no duplicados at all.
- **(B) The table is one operation with several *destinatarios*** → one original plus *duplicados*
  under art. 14.2.a). Note the friction: a factura simplificada is not otherwise required to show the
  **cuota** (art. 7.1.f), yet 14.2.a) demands a per-person base **and cuota** split — so this route
  forces figures onto a simplified ticket that art. 7 does not contemplate.

Note also that in (B) the guests are anonymous: a factura simplificada identifies no recipient at all,
so there is nothing on the document that says who each *duplicado* belongs to.

**What the software already prints, for (d) and (e), 2026-09-30.** Both were built in #324
(2026-09-12):

- **(d)** The till's Reprint prints the word **DUPLICADO** on the ticket (`reprintSale`,
  `apps/server/src/till-sale.ts`). In a venue that does not print automatically (Q22), the till
  first offers a Print receipt button, which prints the ticket as an original. The till hides that
  button once one print has been queued (`#onPrintReceipt`, `apps/till/src/till-app.ts`); the server
  does not refuse a second original. A person with `hardware.manage` can resend a job from the
  dashboard's Printers screen once its automatic delivery has ended, whether it failed or
  succeeded (`canResendPrintJob`, `packages/printing/src/outbox.ts`). A resend sends the same bytes
  again, so an original that failed to print comes out as an original. That is the case (d) asks
  the advisor to confirm. Resending a print that succeeded also prints another original.
- **(e)** Staff can print a slip for each card payment on its own: *JUSTIFICANTE DE PAGO — Este
  documento no es una factura*, with no invoice number, series or QR code
  (`apps/server/src/payment-slip.ts`).

**Source update, 2026-10-10 (A435-2):** for (d), a job whose printer was deleted cannot be resent;
`resendPrintJob` answers `printer.not_found`.

**Source update, 2026-11-09 (A405):** for (d), a resend can also go to another printer. On another
printer a receipt or full invoice is laid out again from the sale rather than sent as the same
bytes: the invoice data is the same, while the trim, logo and address are today's and the words
are in the sale's receipt language. It keeps its own marking: an original that failed still comes
out as an original, and a copy carries the duplicate marking (`reprintJobOn`,
`apps/server/src/print-job-reprint.ts`). An original still
waiting on a disabled printer, or on a USB or Bluetooth printer no print agent sees, can be moved the same way; it is ended on
its own printer when it is moved.

**Source update, 2026-11-20:** for (d), a sale's receipt resent from the print queue is laid out
again from the sale on its own printer too, not sent as the same bytes. An original that already
printed comes back marked as a duplicate copy, and the reprint is recorded
(`enqueueCompletedReceiptCopy`); any other resend keeps its own marking. On either printer its
words are in the language it was first printed in: the one staff chose at the till, or the sale's
own when none was chosen (`print_jobs.page_language`; `laidOutAgain`,
`apps/server/src/invoice-print.ts`; `reprintJobOn`, `apps/server/src/print-job-reprint.ts`).

**Source update, 2026-12-03.** For (d), the till's Print receipt handler is now
[`onPrintReceipt`](../../apps/till/src/screens/till-document-delivery.ts).

**Source update, 2026-12-24 (A2011).** For (d), a receipt or correction recorded as not delivered
prints as the original the first time staff print it from **Find a bill**, unless an email of it has
gone or may still arrive, and so does a correction printed after a refund (`owesFirstPaper`,
`apps/server/src/owed-receipts.ts`). The bill's own Reprint (`reprintSale`) still prints **DUPLICADO**.

**Source update, 2026-12-25 (A2392).** For (d), a receipt or correction whose email failed also prints
as the original the first time staff print it from **Find a bill**, though it was never recorded as
not delivered. When the box never learned whether the email arrived, it prints **DUPLICADO**, except for a full invoice.

**Source update, 2026-12-29 (A2011).** For (d), when a receipt's original waits at a switched-off
printer, or after a minute no printer has taken it or its printer cannot be reached, printing it from **Find a bill** on another printer
moves the original there, unmarked, and ends the waiting print. If one of its
tries, or of the print it was sent again for, failed for a reason other than not connecting, or was never reported, the first paper may be out, so a
paper staff ask for meanwhile says **DUPLICADO** and the receipt cannot be emailed while that print waits. The dashboard's Print queue can still move it to another printer, unmarked. Once such a print has given up, or its printer was deleted,
an email of it is still an original. A full invoice, or its corrective, printed again after stopping halfway comes out as an original too.

**Source update, 2026-12-30 (A2011).** For (d), the owner kept answer (e) of Q44 for a print that may have come out ("No, stay with
the original"), so the 29 December rule for a try that may have left paper is gone: the waiting original can be emailed or moved to another printer, unmarked, and once the
box has given up on the print, or a paid receipt is recorded as not delivered or its email failed, the next paper from **Find a bill**, the bill's own Reprint or the dashboard's Orders is the original (`owesFirstPaper`,
`reprintsAsOriginal`, `apps/server/src/owed-receipts.ts`), unless a **DUPLICADO** has printed or is still waiting to, an email of it may have arrived, or staff recorded the bill as left without paying and it is still unpaid. While it is still being tried, Reprint and Orders print **DUPLICADO**.
This replaces the 24 December sentence on the bill's own Reprint. The owner's words are about a second try after such a print; giving the original from Reprint and Orders too is Waitron's build, not a decision of his recorded here.
After an emergency switch, a receipt the old box made after the last copy and was still printing comes back recorded as not delivered, unless a DUPLICADO of it had printed or an email of it was sent or may have arrived. Its next paper is then the original even if the first did come out (the watcher, 30 December 2026, not an owner decision).

> **(a)** En un establecimiento de hostelería que expide **facturas simplificadas**, cuando varios
> clientes comparten mesa y desean cada uno su propio justificante, ¿es conforme a derecho expedir una
> **factura simplificada independiente por cada cliente**, documentando cada una los consumos que se le
> imputan, considerando a cada cliente destinatario de su propia operación? ¿O debe entenderse que
> existe una sola operación con varios destinatarios?
>
> **(b)** Si se entiende que hay una sola operación con varios destinatarios, ¿es el cauce del artículo
> 14.2.a) del RD 1619/2012 (original más ejemplares duplicados, con la porción de base imponible y de
> cuota repercutida de cada uno y la mención «duplicado») aplicable a una **factura simplificada**, que
> conforme al artículo 7.1.f) no está obligada a consignar la cuota ni identifica al destinatario?
>
> **(c)** ¿Qué criterio debe seguir el establecimiento para determinar el **destinatario** cuando no
> hay contrato expreso — el criterio de 1693-02 («quienes están obligados frente al sujeto pasivo a
> efectuar el pago»), de modo que el reparto acordado entre los comensales determina la pluralidad de
> destinatarios? ¿Basta la petición del cliente?
>
> **(d)** Cuando se **reimprime** una factura simplificada ya expedida (por pérdida del original, o
> porque la impresión inicial falló), ¿debe llevar el ejemplar la mención **«duplicado»** del artículo
> 14.4? ¿Y si la impresión original **nunca llegó a entregarse** al cliente — sigue siendo un duplicado,
> o es el original?
>
> **(e)** ¿Es admisible entregar, además de la factura simplificada, un **justificante de pago con
> tarjeta** separado y sin valor fiscal (sin número de factura, sin serie y sin código QR), uno por cada
> pago recibido? ¿Existe algún requisito formal que evite que se confunda con una factura?

### Q22. Printing the ticket only on request, or never (added 2026-09-23)

**Source update, 2026-11-11:** A739 retires the stored receipt-print setting. Final payment offers Receipt / Full invoice / None, and paper is explicit. This does not answer the delivery question below.

**Source update, 2026-10-06:** A261 step 8 removes the unused location receipt column.
The current receipt policy is declared in `packages/db/src/schema/venue-service/service.ts` and read
by `packages/venue-service/src/operations.ts`; [the retirement plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-05-printing-rules-and-drawer-policy-retirement.md)
records the release. Q22 remains unanswered; the earlier source references below describe the
implementation when this question was written.

**Scope update, 2026-10-05:** A261 step 2 moves the receipt choice from the venue to each
department, with an optional zone override. A sale without a zone uses automatic printing. The
delivery question below applies to a manager choosing **On request** or **Never** at either scope;
the change of scope does not answer it. See the [step 2 plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-10-04-departments-and-zones.md).

**Why it matters.** Each venue sets `receipt_print_mode` (`packages/db/src/schema/tenants.ts`):
`auto` prints after every sale, `on_request` and `never` do not. In every mode the invoice is issued
and filed, and the reprint route has no mode gate, so a customer who asks can always be handed paper.
RD 1619/2012 art. 1 obliges the business to *«expedir y entregar»*, and
[verifactu-findings.md §9](verifactu-findings.md) reads art. 18 as making delivery to a consumer
immediate, not on request. §15.6 flagged the tension for the advisor; this is that question.

> Cada local elige cómo se imprime el ticket: automáticamente tras cada venta, sólo cuando el cliente
> lo pide, o nunca. En todos los casos la factura simplificada se expide y se remite, y siempre puede
> imprimirse si el cliente la pide. El artículo 1 del RD 1619/2012 obliga a «expedir y entregar» la
> factura.
>
> **(a)** ¿Cumple la obligación de entrega un local que imprime la factura simplificada sólo cuando el
> cliente la solicita?
>
> **(b)** ¿Y un local que nunca la imprime automáticamente? Si no cumple, ¿debería el programa dejar
> de ofrecer estas opciones?

---

## SEPARATE — for a lawyer, not the asesor fiscal

**For the food information lawyer.** May the guest menu’s allergen and diet key start closed if each dish’s page lists its allergens in words?

### Q9. Who signs the declaración responsable for source-available software?

**Why it matters.** Blocks public release, not the build — but it has the largest financial
exposure of anything here, and the answer shapes the distribution model. What is already
settled is in [verifactu-findings.md](verifactu-findings.md) and §3 of the architecture design:
AEAT guidance explicitly covers open source (*"ya sea o no de código abierto"*), liability
attaches to whoever programs or integrates the code, and there is no homologación or registry.
Our working position is `josemmo`'s — a library is a tool for building SIFs, not a SIF — with
each deploying business signing for its own installation.

> **Substantially answered 2026-07-27 — our working position is confirmed by the strongest
> available precedent.** mdiago issues a DR per release for the library, and their reasoning is
> exactly ours: *"Nuestra librería no constituye en sí misma un SIF; es un componente diseñado
> únicamente para cumplir la función de VERI\*FACTU."* A SIF must additionally guarantee
> non-modifiability, numbering and sequencing — all outside a library's scope. The position was
> set by their in-house tax advisers, and in the years since **no client, adviser or AEAT
> contact has objected**.
>
> **Correction, same day.** An earlier revision of this note read mdiago's *"la AEAT lo dice
> explícitamente en sus FAQs"* as meaning nobody downstream is ever covered, and concluded that
> part (b) was dead. That over-generalised his point. His claim is about **integrators of a
> library** — which is the only kind of downstream party his product has. Checked against the
> AEAT FAQ, the duty splits four ways:
>
> | Party | Duty |
> | --- | --- |
> | Producer of the SIF | Issues the DR, per version |
> | **Cliente / comercializador** | *"estar a disposición del cliente y del comercializador en el momento de la adquisición del producto"* — **receives** it; issues nothing |
> | Integrator building a SIF around a component | Is the producer of *that* SIF → issues their own |
> | Third party modifying an existing SIF | *"no están cubiertas por la certificación del productor del SIF original […] es necesario que incorporen su propia certificación"* |
>
> The regulation only makes sense this way: art. 13.2 obliges the producer to hand the DR **to
> the client**, which would be pointless if the client had to author one anyway.
>
> **So (b) is strengthened, not killed.** Shipping a complete, ready-to-run SIF makes us the
> producer and the deploying business a client — our DR is the one they receive.
>
> **Decided 2026-07-27, not asked: if the source is ours, the DR stands.** Someone who compiles
> our unmodified source at a given version is running our product; compiling is neither
> *programación* nor *integración* of anything new, so nothing has been produced that our
> declaration does not already cover. **Modification is the boundary**, and that case is already
> answered — a modifier owes their own.
>
> One consequence worth carrying into the design: this makes the DR **version-scoped, not
> digest-scoped**. A declaration naming a source version covers every faithful build of it; a
> declaration naming one container digest would not, which is a worse fit for a source-available
> product people are expected to build. It also puts weight on the version identity in the DR
> actually meaning something — pinned dependencies and a reproducible build, so that "our source
> at vX" is a determinate thing rather than a hopeful one.
>
> On part (a) they are encouraging without settling it: *"quien adapta o integra asume la
> responsabilidad legal"* — liability follows the integrator, which is the answer we wanted. It
> remains their reading rather than a ruling, and (a) still carries the 150.000 € exposure.
>
> **Net: (b) can come out of the consulta; (a) is the whole of the residual risk.** Every
> downstream party (b) was invented to worry about is now accounted for — clients are covered by
> our DR, faithful builders are covered by the decision above, modifiers owe their own. What (a)
> asks is different in kind and unaffected by any of it: whether *publishing* is itself
> *fabricación o comercialización*, so that exposure attaches to us regardless of who deploys.

Two things that position does not settle:

**(a) Does publishing the source itself constitute *fabricación o comercialización*?**
LGT art. 201 bis sanctions the production and marketing of non-compliant software at
150.000 €/ejercicio plus 1.000 € per uncertified system sold. If publishing a source-available
codebase intended for building SIFs falls within *fabricación*, exposure attaches to the
project regardless of who deploys it. The `josemmo` disclaimer is a bet that it does not.

> Publicamos el código fuente de un sistema de punto de venta que, una vez desplegado por un
> tercero, constituye un SIF. Lo publicamos bajo una licencia restrictiva («source-available»,
> no de código abierto): cualquier empresa puede descargarlo, instalarlo y utilizarlo
> gratuitamente para su propio negocio, pero no puede ofrecerlo a terceros como servicio
> alojado («en la nube»). Nosotros no lo desplegamos para esas empresas; cada empresa lo instala y lo
> configura por su cuenta. Con independencia de lo anterior, la licencia nos reserva en
> exclusiva la facultad de ofrecerlo como servicio alojado, y tenemos previsto explotarlo
> comercialmente como servicio en la nube para nuestros propios clientes.
>
> **¿Constituye la mera publicación del código fuente "fabricación o comercialización" de
> sistemas informáticos de facturación a efectos del artículo 201 bis de la LGT?**
>
> ¿Cambia la respuesta el hecho de que nosotros mismos tengamos previsto explotar además ese
> software comercialmente como servicio en la nube?
>
> ¿Cambia la respuesta si además publicamos artefactos ejecutables (imágenes de contenedor)
> listos para desplegar, en lugar de sólo el código fuente?

**(b) Can a declaration be scoped to an immutable artifact?**

> **Largely closed 2026-07-27 — retained for the reasoning, not for the consulta.** The premise
> was that a project-wide declaration needed an immutable anchor in order to reach third parties
> at all. That turned out to be the wrong problem: clients running a complete SIF are covered by
> the producer's DR as a matter of art. 13.2, and a faithful build of our own source is our own
> product. The declaration should therefore be **scoped to a source version**, as every
> commercial producer's already is — a digest would be *narrower* than we need, not safer.
>
> The one thing worth preserving from this line of thinking is the engineering obligation it
> implies: if the DR names a version, that version must be a determinate artifact. Pinned
> dependencies and a reproducible build, so "our source at vX" identifies one thing.

The original framing, for the record: it covers a specific container digest, so anyone running
that exact digest runs exactly what was declared, and a rebuild is unambiguously outside it.
Untested — no AEAT doctrine addresses it.

> Estamos considerando emitir una declaración responsable referida a un artefacto concreto e
> inmutable (una imagen de contenedor identificada por su digest criptográfico), de modo que
> quien ejecute exactamente ese artefacto esté cubierto, y cualquier recompilación o
> modificación quede fuera.
>
> **¿Es admisible una declaración responsable así delimitada, y cubriría a los terceros que
> despliegan ese artefacto sin modificarlo?**
>
> ¿O debe cada obligado tributario emitir necesariamente la suya propia, con independencia de
> que el software sea idéntico al declarado por el fabricante?

**Route.** A DGT consulta vinculante is the only binding answer. **File (a) alone** — (b) is
closed above, and bundling a question we have already answered invites a confident restatement
that muddies the one that matters. Given the exposure, a lawyer rather than a gestor.

### Q11. May the software provider hold the client's qualified certificate?

> **Premise largely retired, 2026-08-01 (#19 / #33). Do not ask as written.** This question assumes
> Waitron **hosts and operates the client's fiscal system** — the Spanish text below says so in as
> many words (*"ese servidor lo operamos nosotros, no el cliente"*). The
> [cloud-storage design](https://github.com/waitron-io/waitron-cloud/blob/main/docs/reference/2026-07-31-cloud-storage-model-design.md) (#19) abolishes
> that as the default: the cloud never holds the key ring, the fiscal certificate stays on the
> **client's own local server**, which is the SIF (#33) and always submits. So in the default
> architecture there is no third-party key custody to ask about. Custody by Waitron **re-emerges only
> in the opt-in cloud-primary/standalone topology**, where the key ring follows the primary into the
> cloud (server-SIF §9) — and there it is the **same** problem as the new **Q16** (a cloud server that
> issues invoices operating the SIF abroad). Fold Q11 into Q16 for that topology; do not send it
> against the default. Part (d) — seal vs representante certificate — survives as a small sub-point of
> Q16 if that topology is pursued.

**Why it matters.** Under the architecture recorded in
[getting-to-production.md §3](getting-to-production.md) each client is the obligado and files
under its own certificate — but we host the system, so the client's private key lives on our
infrastructure. We already reduce the exposure by specifying a **sello de entidad** rather than a
director's personal representante certificate: the seal belongs to the company, is generated by
CSR on the machine that uses it, and machine custody is its stated purpose. That still leaves a
third party holding a qualified key belonging to someone else, and no source we found addresses
it.

This is the commercial counterpart of Q2. Q2 asks whether a node other than the till may
transmit *within one taxpayer's system*; this asks whether that node may belong to somebody else.

> **See also Q12**, which is the same problem approached from the other end — mdiago's answer was
> that a hosted provider should sidestep custody entirely by using its own certificate under a
> convenio. Q11 asks whether custody is permissible; Q12 asks whether the alternative is
> mandatory.

To hand over:

> Nuestro cliente (el obligado tributario) dispone de un certificado cualificado de sello de
> entidad a su nombre. Nosotros alojamos y operamos su sistema de facturación: la clave privada
> se genera en el servidor que la utiliza y nunca sale de él, pero ese servidor lo operamos
> nosotros, no el cliente.
>
> **(a)** ¿Es admisible que el proveedor del software custodie la clave privada del certificado
> de sello de entidad de su cliente? ¿Lo permiten las condiciones de uso de la FNMT y el
> Reglamento eIDAS, o exigen que el suscriptor conserve el control exclusivo?
>
> **(b)** ¿Qué debería recoger el contrato entre las partes — mandato, límites de uso, obligación
> de revocación, encargo de tratamiento a efectos del RGPD?
>
> **(c)** A efectos del artículo 16.4 de la Orden HAC/1177/2024 ("deberán ser debidamente
> justificadas por el remitente"), **¿quién es el remitente** cuando el registro lo genera el SIF
> del cliente y la conexión con la AEAT la abre nuestra infraestructura con el certificado del
> cliente?
>
> **(d)** ¿Cambiaría la respuesta si el cliente utilizase un certificado de representante a
> nombre de una persona física (un administrador) en lugar de un sello de entidad?

Part (d) matters because it tests whether our stated reason for preferring the seal is actually
load-bearing or merely tidy.

### Q12. Must a hosting provider use its own certificate under convenio 017?

> **Premise largely retired, 2026-08-01 (#19 / #33). Do not ask as written.** Like Q11, this assumes
> Waitron **hosts** the client's fiscal system (*"la clave privada se genera y permanece en la
> infraestructura que nosotros operamos"*). Under the [cloud-storage default](https://github.com/waitron-io/waitron-cloud/blob/main/docs/reference/2026-07-31-cloud-storage-model-design.md)
> (#19) the client's own local server is the SIF and submits under the client's own certificate — the
> convenio-017 "provider submits under its own certificate" model is not in play. It **re-emerges only
> in the opt-in cloud-primary/standalone topology**, which is exactly the new **Q16**. The convenio
> mechanics (its obligations, revocability) remain a real AEAT question **if** that topology is offered
> at scale, and can still be asked directly at `comunicacion.sepri@correo.aeat.es`; but they belong
> under Q16 now, not as a standalone question premised on hosting being the default.

**Why it matters.** [getting-to-production.md §3](getting-to-production.md) records Model A —
each client is the obligado and files under its own certificate, which our software presents.
mdiago's answer points the other way for hosted deployments, and if they are right the
colaboración social work moves from "later, optional" to "before the second hosted client".

Asked about custody of a client's key in a SaaS deployment, they replied that the provider
*"debe formalizar un convenio con la AEAT (código 017) y manejar únicamente su propio
certificado, autorizado para presentar por cuenta de terceros"*
([discussion #154](https://github.com/mdiago/VeriFactu/discussions/154)).

> ⚠️ **The claim is broader than the evidence behind it.** The linked discussion answers a
> narrower question — a developer whose own certificate was rejected when submitting under a
> client's CIF — and the answer there is conditional: *"si queréis enviar facturas en nombre de
> vuestros clientes **utilizando vuestro propio certificado digital**, es necesario formalizar
> un convenio"*. That establishes convenio 017 as the route **for Model B**. It does not
> establish that Model A is unavailable, and it says nothing about a client submitting under its
> own certificate.
>
> Against it stands AEAT's own text, already quoted in §3: submission may use *"cualquiera de
> las vías actuales de identificación admitidas"*, including the obligado's own representation.
> **Model A remains lawful on the primary source.** Treat mdiago's answer as a strong signal
> about what the ecosystem does at scale, not as a prohibition.

What actually needs deciding is where the crossover sits — one hosted client whose own seal we
hold is clearly fine; fifty is clearly Model B.

> Alojamos el sistema de facturación de nuestros clientes. Cada cliente es el obligado
> tributario y dispone de su propio certificado de sello de entidad, cuya clave privada se
> genera y permanece en la infraestructura que nosotros operamos.
>
> **(a)** ¿Es válida esta configuración, o exige la AEAT que en un entorno alojado sea el
> proveedor quien presente con su propio certificado al amparo de un convenio de colaboración
> social (código 017)?
>
> **(b)** Si ambas son válidas, **¿a partir de qué punto deja de ser razonable custodiar
> certificados ajenos** — número de clientes, volumen, o alguna otra circunstancia?
>
> **(c)** ¿Qué obligaciones adicionales asume el proveedor al firmar el convenio 017, y son
> revocables si más adelante quiere volver al modelo anterior?

**Route.** Partly a lawyer question (custody, contract) and partly an AEAT one (convenio
mechanics). The convenio side can be asked directly at `comunicacion.sepri@correo.aeat.es`.

### Q16. Where may an *active* cloud SIF run — issuing invoices from abroad? (added 2026-08-01)

> **Reopened 2026-11-25 (owner): for the next list sent to the adviser.** The 2026-09-05 closing below
> rested on cloud instances being in Spain. On 2026-11-06 the owner said venue data "can be anywhere in
> Europe", so the question is live for a venue hosted elsewhere in the EU (Cloud's plans keep Spanish data,
> logs and keys in AWS Spain, and its full-scale test runs are in Stockholm). Ask it for a server **inside
> the EU** only. Each venue files for itself under its own certificate, a company seal or a representative
> certificate, so the Spanish text's "certificado de sello de entidad" becomes "certificado (de sello o de
> representante)". Send Q11(a) and (d), whether we may hold that key and whether the kind of certificate
> changes the answer, with it. Until answered, the working reading is best guess: nothing found forbids it
> inside the EU, and ROF art. 22.2's prior notice may apply.

> **Closed 2026-09-05 by an owner decision, not an answer: cloud instances are hosted in Spain.** The
> premise — a SIF operating from abroad — does not arise, for a cloud-only primary or for a promoted
> cloud standby. Do not send this question. The Q11/Q12 custody remnant folded in here dies with it
> (the certificate stays in Spain either way). Text below left as written.

> **Sharpened 2026-08-26 (#86).** The distribution & client-topology design makes cloud-hosted a
> first-class **planned** mode, not the disaster-edge this question was written against — so the
> "only if a cloud-primary or standalone topology is offered" framing below now **understates** it:
> the mode is on the roadmap and gated on this answer. Draw the line at production, though — the cloud
> **trial** on-ramp (preproduction, shared demo tenant, no real invoices) needs no answer here; only
> **production-cloud-primary**, which issues real invoices from a cloud we operate, does. Left as
> written below per `CLAUDE.md` §6.

**Why it matters.** [cloud-storage §8a](https://github.com/waitron-io/waitron-cloud/blob/main/docs/reference/2026-07-31-cloud-storage-model-design.md)
constrains where the cloud may **conserve** records: records kept outside Spain trigger a
prior-notification duty on the client (ROF art. 22.2), and outside the EU is more restricted
(art. 19.4). That analysis leaned on *"the archive is not a SIF."* The
server-as-SIF design §13
raises the stronger case: a cloud server that **issues** invoices *is* the SIF, operating the
invoicing system abroad, not merely holding a copy of its output. Under the tertiary/disaster default
that is an edge; under a **cloud-primary or standalone** topology it is the **normal operating
state**, and it must be answered before those topologies are offered. This is also where the retired
custody question of Q11/Q12 lands: in a cloud-primary topology the key ring follows the primary into
the cloud (server-SIF §9), so the same node both issues invoices and holds the certificate abroad.

To hand over:

> Un servidor alojado en la nube, que nosotros operamos, actúa como el **sistema informático de
> facturación (SIF)** de nuestro cliente (el obligado tributario): genera y encadena los registros de
> facturación, expide las facturas y las remite a la AEAT con el certificado de sello de entidad del
> cliente, cuya clave privada reside en ese mismo servidor. El servidor puede estar ubicado fuera de
> España, o incluso fuera de la Unión Europea.
>
> **(a)** ¿Es admisible que el SIF de un obligado tributario español opere físicamente fuera de
> España? ¿Cambia la respuesta según esté dentro o fuera de la UE?
>
> **(b)** El artículo 22.2 del RD 1619/2012 exige comunicar con carácter previo a la AEAT la
> conservación de la documentación fuera de España, y el artículo 19.4 restringe el cumplimiento
> material por un tercero fuera de la UE. **¿Alcanzan estos deberes a un SIF que *expide* facturas
> desde el extranjero, y no sólo a la conservación de los registros?** ¿Sobre quién recae la
> comunicación previa — el cliente obligado, o nosotros como operadores del servidor?
>
> **(c)** En esa configuración alojada, ¿debe el proveedor presentar con su propio certificado al
> amparo de un convenio de colaboración social (código 017), o puede seguir presentándose con el
> certificado del cliente que reside en el servidor? (Esto absorbe las antiguas Q11 y Q12.)

**Route.** Partly a lawyer question (hosting location, custody) and partly an AEAT one (convenio, SIF
location); the AEAT side can be asked at `comunicacion.sepri@correo.aeat.es`. Only relevant if a
cloud-primary or standalone topology is offered — under the default (client's own local server is the
SIF) it does not arise. Server-SIF §13 records that everything else on the AEAT side is closed on
primary source.

---

## FISCAL FILINGS — built, but confirm before the first live submission (added 2026-08-26)

Both features below are implemented and tested against the committed AEAT schemas; neither blocks the
build. What each needs is an asesor's sign-off on one interpretive point **before a real filing goes
to AEAT** — so they belong here, not in [verifactu-findings.md](verifactu-findings.md), which records
only what is settled on primary source.

### Q17. F3 *canje* — recipient identity, series, and cross-SIF substitution (added 2026-08-26)

_2026-11-28: (b) to (d) no longer arise. Waitron will issue no F3: a full invoice for a past ticket credits the ticket with a negative F2 and issues an F1, and the F3 code is to be removed from `main` ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D6 and D9). (b) and (c) were answered (answers 1.14 and 2.4); (d) is not asked. (a)'s customer block is the F1's too and stands as corrected below. Question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) asks about the new route._

_2026-11-29: removed from `main`; kept on branch `archive/f3-canje`._

**2026-10-29 correction to (a), A963.** The refusal described below is historical. The shared
`buildDestinatarios` now accepts a Spanish NIF independently of the postal country, or an explicit
document with its type and issuing country. The document types map to `IDOtro` values 02–06;
Waitron does not offer 07. `fiscal.foreign_recipient_unsupported` remains for an invalid identity
with a non-ES postal country and neither document field supplied. The backend and recipient-builder
suites exercise these paths locally; they do not establish live AEAT acceptance. Questions (b)–(d)
remain separate.

Sources re-read on 29 October 2026:

| Source | Quotation | What it establishes |
| --- | --- | --- |
| [AEAT validation 1.2.2, §13, pp. 9–10](https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Validaciones_Errores_Veri-Factu.pdf) | “pero es obligatorio que se cumplimente uno de los dos” | A recipient must carry NIF or IDOtro; a foreign postal address does not remove the identifier requirement. |
| [AEAT SuministroInformacion.xsd, PersonaFisicaJuridicaType and IDOtroType](https://prewww2.aeat.es/static_files/common/internet/dep/aplicaciones/es/aeat/tikeV1.0/cont/ws/SuministroInformacion.xsd) | `choice`: `NIF`, `IDOtro`; `CodigoPais`, `IDType`, `ID` | The schema separates the two identity representations and names the other-document fields. The mapping above describes Waitron's implementation, not a live filing result. |

> **Actualización de (a), 29-10-2026.** Waitron admite NIF español con cualquier país postal,
> o un documento con su tipo y país de expedición explícitos, mediante `IDOtro` (02–06).
> No ofrece 07. La negativa general descrita abajo es histórica; las pruebas locales no acreditan
> aceptación por el servicio de la AEAT. Los apartados (b)–(d) siguen separados.

**Why it matters.** F3 (*factura expedida en sustitución de facturas simplificadas* — the *canje*)
is built (`recordSubstitution`, #51): when a customer asks for a full invoice for a ticket already
issued, we emit an F3 carrying a `Destinatarios` block with the recipient's identity. The shape was
validated against the committed AEAT schema, but four points rest on interpretation or on an
`IDType`/XSD detail we could not confirm from the schema alone, and each should be settled before the
first real F3 is filed:

- **(a)** the foreign-recipient path (`IDOtro` rather than a Spanish `NIF`) is **refused at the
  backend** today, because which `IDType` values AEAT expects for a non-resident, and when it demands
  a specific one, is unconfirmed. That refusal is no longer specific to the F3: since
  2026-09-12 it governs EVERY record that names a recipient, the F1 full invoice included, because
  both paths build the recipient block through the same function
  (`buildDestinatarios`, `packages/fiscal-verifactu/src/backend.ts`);
- **(b)** whether an F3 must use a **dedicated series** distinct from ordinary/simplified invoices, or
  may share one, is unsourced — we reuse the `standard` series today;
  *2026-09-29:* on our reading an F3 is a full invoice, so art. 7.1.a) keeps it out of the F2
  tickets' series (see Q5's (c) note). Where it goes instead is asked as Q5(d)(i);
- **(c)** whether an F3 may substitute tickets that a **different SIF** of the same taxpayer issued
  (another server/venue) is a sound *inference*, not confirmed;
- **(d)** a positive confirmation of the exact `Destinatarios` structure for `TipoFactura` F3 (which
  fields are mandatory) before the first live filing.

> Emitimos facturas **F3** (facturas expedidas en sustitución de facturas simplificadas — el "canje")
> cuando un cliente solicita factura completa de un ticket ya emitido. El registro incluye el bloque
> `Destinatarios` con la identificación del destinatario.
>
> **(a)** Para un destinatario extranjero sin NIF español, ¿qué valores de `IDType` (02 NIF-IVA,
> 03 pasaporte, 04 documento oficial del país de residencia, 05 certificado de residencia, 06 otro
> documento probatorio, 07 no censado) son admisibles en `IDOtro`, y en qué supuestos exige la AEAT
> uno concreto?
>
> **(b)** ¿Debe la factura F3 emitirse obligatoriamente en una serie específica, distinta de la de las
> facturas simplificadas y ordinarias, o puede compartir serie con las ordinarias?
>
> **(c)** ¿Es admisible expedir una F3 en sustitución de tickets emitidos por **otro SIF** del mismo
> obligado tributario (por ejemplo, un servidor o local distinto), o debe emitirla el mismo SIF que
> expidió los tickets sustituidos?
>
> **(d)** ¿Puede confirmarnos la estructura exacta del bloque `Destinatarios` que el esquema espera
> para el tipo F3 (campos obligatorios y opcionales), a fin de validar nuestra implementación antes de
> la primera remisión real?

### Q18. *Modelo 303* — IVA soportado deducible: prorrata and duplicate-invoice key (added 2026-08-26)

**2026-10-22 amendment to (b), A981.** The owner chose uniqueness on supplier tax ID, supplier
invoice number and the calendar year of the supplier's **issue date**. A number used in another
issue year is accepted with a warning naming that year. The receipt date continues to determine
the input-VAT reporting period. Please confirm this rule, including which date should determine
the year. The original question below records the earlier forever-unique implementation.

> **Actualización de (b), 22-10-2026.** Hemos elegido rechazar una factura recibida duplicada por
> NIF del proveedor, número de factura y año natural de su **fecha de expedición**. Si el mismo
> proveedor repite el número en otro año, permitimos registrarla con un aviso que indica el año
> ya registrado. La fecha de recepción sigue determinando el periodo del IVA soportado. ¿Puede
> confirmar este criterio y que el año debe ser el de expedición, no el de recepción?

**Why it matters.** We generate the *modelo 303* from issued invoices (IVA repercutido) and captured
received invoices (IVA soportado deducible), and emit the DR303 file for the AEAT "por fichero"
uploader (#91/#98, design).
The output-VAT side is settled on primary source; the input-VAT side rests on two interpretive points
plus the treatment of boxes not yet implemented. **(a) is the pre-filing blocker** — the whole
deducible figure turns on it:

- **(a) Prorrata.** For an operation with a `deducible_proportion` below 100 %, we emit the deducible
  **base in full** and scale only the **cuota** by the proportion. Confirm AEAT expects the base
  unscaled and only the cuota prorated (not the base prorated too).
- **(b) Duplicate-invoice key.** We treat a received invoice as a duplicate on
  `(supplier tax id, supplier invoice number)`, unique **forever**. Should that uniqueness be **per
  calendar year** instead (a supplier may legitimately repeat a number across years)?
- **(c) Boxes not yet built** — confirm the treatment for when we add them: rectificativas de facturas
  **recibidas** (casillas 40/41), regularización de bienes de inversión (43), the prorrata-definitiva
  rule (44), and intra-community / import operations (32–39).

> Generamos el **modelo 303** a partir de las facturas emitidas (IVA repercutido) y de las facturas
> recibidas que capturamos (IVA soportado deducible), y producimos el fichero DR303 para su remisión
> "por fichero".
>
> **(a) Prorrata.** En una operación con proporción de deducción inferior al 100 %, calculamos la
> **base deducible completa** y aplicamos la proporción **sólo a la cuota**. ¿Es correcto que la base
> figure sin prorratear, prorrateándose únicamente la cuota, o espera la AEAT que también la base se
> declare prorrateada?
>
> **(b)** Tratamos como **duplicada** una factura recibida con el mismo `(NIF del proveedor, número de
> factura del proveedor)`, de forma permanente. ¿Debe esa unicidad entenderse **por año natural** — de
> modo que un proveedor pueda repetir número entre ejercicios — o de forma permanente?
>
> **(c)** ¿Puede confirmarnos el tratamiento de las casillas que aún no implementamos, para cuando las
> incorporemos: rectificativas de facturas **recibidas** (40/41), regularización de bienes de
> inversión (43), regla de **prorrata definitiva** (44) y operaciones intracomunitarias e
> importaciones (32–39)?

### Q20. Products shown as **No tax (0%)** — zero-rated `S1` or non-subject `N1`/`N2`? (added 2026-09-13)

**Why it matters.** The Products screen exposes the catalogue's existing zero-rate VAT class as
**No tax (0%)**. Pricing puts the whole gross amount in the base and records zero VAT. The current
Veri*Factu backend files that line with `TipoImpositivo: 0.00`, `CuotaRepercutida: 0.00` and
`CalificacionOperacion: S1` (taxable, non-exempt). It does not classify the operation as non-subject.

*2026-11-28 pointer (VAT rates pieces A and B):* VAT classes are gone and no screen shows
**No tax (0%)**. A product's takeaway rate is picked as a percentage from the area's list, which
includes 0.00 (`pickableVatRates`, `packages/country-es/src/spain.ts`).

AEAT's record description says a non-subject operation must include its amount and the cause of
non-subjection. The current schema distinguishes `N1` (Articles 7, 14 or other causes) from `N2`
(place-of-supply rules). We need the asesor to confirm whether the venue has a real product case for
the existing zero-rated `S1` treatment, and to identify any intended “No tax” case that actually
belongs in `N1` or `N2` instead.

> En la ficha de producto mostramos la clase de IVA existente de tipo cero como **«Sin impuestos
> (0 %)»**. El cálculo considera todo el importe como base y cero como cuota. En el registro
> Veri*Factu enviamos `TipoImpositivo: 0.00`, `CuotaRepercutida: 0.00` y
> `CalificacionOperacion: S1` (operación sujeta y no exenta); no la marcamos como no sujeta.
>
> **(a)** Para los productos reales de este restaurante o delicatessen que se quieran configurar de
> esta forma, ¿es correcta la calificación **S1 con tipo 0 %**? ¿Qué supuestos concretos de su
> actividad pueden usarla?
>
> **(b)** Si alguno de esos supuestos es en realidad una operación **no sujeta**, ¿debemos exigir la
> causa **N1** (artículos 7, 14 u otros) o **N2** (reglas de localización) en lugar de permitir la
> clase de tipo cero?
>
> **(c)** ¿Recomienda mostrar la etiqueta **«IVA 0 %»** en vez de **«Sin impuestos»** para evitar que
> el personal confunda una operación sujeta a tipo cero con una operación no sujeta?

Primary-source boundary checked 2026-09-13:
[AEAT, contenido del registro de facturación de alta](https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu/cuestiones-generales/contenido-registro-facturacion-alta_.html)
requires the cause for a non-subject operation; the committed AEAT
`SuministroInformacion.xsd` defines the separate `N1` and `N2` values. Neither source determines the
correct treatment for the venue's particular product.

---

### Q26. A VAT change while an order is still open — the invoice takes the rate in force on the day it is issued; is that right? (added 2026-09-25; reworded 2026-09-27, twice)

**Why it matters.** An order can stay open for hours: a table's tab, or an order held for
collection. The owner decided on 2026-09-27 how the two things that can change are treated.

- **Which VAT class a product belongs to** (general, reduced, super-reduced, zero) is part of the
  published menu. A line records the class of the menu version it was sold from when its price is
  fixed, so a class change reaches the till on the day a menu is published.
- **The percentage of each class** is a dated table in the software: each class has its rates, each
  from a calendar date. A legal change is installed ahead of time as a new dated entry and changes
  nothing before its date. The invoice looks the percentage up for **the day it is issued**, in the
  venue's local time. The customer pays the same gross price either way, so only the VAT split is
  affected.

Since 2026-09-27 this is how the product works (`vatRateOn`, `packages/shared/src/menu-document/vat-rates.ts`;
the issuing paths in `apps/server/src/till-sale.ts`, `bill-payments.ts` and `working-order-invoice.ts`).
*2026-11-27 source pointer:* the bill-payment issuing functions now live in
`apps/server/src/bill-payment-settlement.ts`.
*2026-11-28 pointer (VAT rates piece B, PR B5):* `vatRateOn` and the class table are removed, and a
line records no VAT class. Eaten here, a line's rate comes from the area's dated dine-in list
(`dineInVatRates` in the country pack); taken away, from its product's dated rows in
`product_takeaway_vat_rates`, which reach open orders' lines too. Both are read for the day through
`rateOn`, in the same file.
The invoice is issued at payment on every path except orders invoiced when they are placed and paid
on collection, where it is issued at placing, so there the placing day's rate applies.
*2026-10-06 (#1285, A261-2c):* invoicing at placing is retired. Outside test helpers,
`issueUnpaidInvoice` is called only from `apps/server/src/unpaid-departure.ts`, so the one invoice
issued before payment is a table that leaves without paying (Q28). The Word copy's 2.2 says so, and
its version of (c)'s second question asks about an invoice issued first and paid later, as in Q28
and Q42. Two different events are affected:

- **A legal rate change effective from a given date**, for example 1 January. **The edge case: an
  order open across the change pays the new rate on every line.** A New Year's Eve table opened
  before midnight and paid after it is invoiced entirely at the new rate, including what was served
  before midnight, because the invoice is issued after midnight.
  *2026-11-19 (LATER-SALE-DATE):* an invoice issued on a later calendar day than its meal ended
  takes that day's rates; this table's invoice still takes the new rate.
- **A set-up error corrected mid-service**, for example a drink configured in the 10% class that
  should always have been in the 21% class. Once the product is corrected and the menu published
  again, new lines record the 21% class. Lines already in open orders keep the class they recorded,
  and so do invoices already issued. Correcting an issued invoice would take a corrective invoice
  (*factura rectificativa*), which the product cannot issue today.

*2026-11-28 pointer (VAT rates piece B, PR B5):* the second example describes the class model.
Eaten here, every line takes the area's one dine-in rate, so it cannot arise. Taken away, a line
already in an open order files its product's rate as it stands when the invoice is issued
(`apps/server/src/takeaway-vat-rate-at-issue.test.ts`). The Spanish question below still describes
the class model in its opening paragraph and in (b).

A wrong rate on a filed invoice can only be corrected by a further record, so we want the rule
confirmed before production, not after.

> En nuestro TPV, el precio (IVA incluido) de cada línea de un pedido abierto (una mesa, o un pedido
> pendiente de recoger) queda fijado cuando se añade, y en ese mismo momento queda fijada su
> categoría de IVA (general, reducido, superreducido o exento): la que figura en la carta publicada
> desde la que se vendió. El porcentaje de cada categoría no se guarda en la línea: el programa lleva
> una tabla de tipos con la fecha de entrada en vigor de cada uno, y la factura simplificada aplica
> el tipo vigente el día en que se emite, en hora local. Normalmente la emisión coincide con el cobro;
> en los pedidos que se facturan al hacerlos y se cobran al recoger, la emisión es anterior al cobro
> y se aplica el tipo vigente ese día.
>
> **(a)** Si entra en vigor un cambio legal de tipo (por ejemplo, el 1 de enero a las 00:00), una
> mesa abierta antes y cobrada después se factura entera al nuevo tipo, también lo consumido antes
> de medianoche, porque la factura se emite después. ¿Es correcto, o debe aplicarse a cada
> consumición el tipo vigente cuando se sirvió?
>
> **(b)** Si se descubre una configuración errónea (por ejemplo, una bebida dada de alta en la
> categoría del 10 % que debía estar en la del 21 %) y se corrige publicando una nueva carta, las
> líneas ya añadidas a pedidos abiertos se facturan en la categoría con la que se añadieron (10 %).
> ¿Es correcto, corrigiéndolo después con una factura rectificativa, o deben facturarse con la
> categoría corregida?
>
> **(c)** ¿Cambia algo si el cobro se hace días después (por ejemplo, un pedido de grupo facturado
> más tarde)? ¿Y si la factura se emite al hacer el pedido y se cobra después, con un cambio de tipo
> entre ambos momentos?

This records a question; no enquiry has been sent.

---

### Q25. A void made on a later day — which VAT period does the annulment land in? (added 2026-09-24)

**Why it matters.** The fiscal core voids a sale by filing an RF de anulación of the original
invoice, and it checks nothing about the sale's date (`recordVoid`,
`packages/core/src/record-void.ts`). No till screen or server route calls it yet (on 2026-09-24,
`git grep recordVoid` outside `packages/payments` and the fiscal packages found only tests; on
2026-09-30, `git grep -l "recordVoid" -- apps ':!*.test.ts'` found nothing), so the
product has not yet decided when a void is allowed — which part (b) below would settle. The
quarterly *modelo 303* figure (`packages/reporting/src/vat-return.ts`) leaves a voided sale out of
the period it was ISSUED in, whenever the void happened. Until 2026-09-24 the daily reports did the
same, so a void on 5 August of a 4 August sale changed 4 August's recomputed VAT after that day's
frozen close (*cierre Z*) had been taken (found by #601's review). The owner decided on 2026-09-24
that the daily reports count a void on the day it is made, and they now do, so a later void no
longer changes a closed day's re-derived figures. The
*modelo 303* keeps its current behaviour until this question is answered.

[verifactu-findings.md](verifactu-findings.md) §7 already settles that anulación is only for an
invoice that should never have existed, and that a real sale is corrected with a factura
rectificativa. Do not ask that. What it does not settle is the period, and whether elapsed time
changes which mechanism applies.

> Nuestro TPV podrá anular un ticket ya emitido (con el permiso correspondiente), y lo remitirá a
> la AEAT como registro de facturación de anulación de la factura original. Entendemos, por las
> preguntas frecuentes de la AEAT para desarrolladores, que la anulación solo procede cuando la
> factura no debió expedirse, y que en los demás casos procede una factura rectificativa.
>
> **(a)** Si la anulación se registra en un día, o en un trimestre, posterior al de la factura
> anulada, ¿en qué periodo debe reflejarse en el modelo 303: en el de la factura original, como si
> no se hubiera expedido, o en el periodo en que se registra la anulación? Si el periodo de la
> factura original ya se declaró, ¿cómo se regulariza?
>
> **(b)** ¿Hay algún plazo o circunstancia (por ejemplo, que ese periodo ya se haya declarado) a
> partir del cual un ticket emitido por error ya no pueda anularse y deba corregirse con una factura
> rectificativa? Nos serviría para limitar en el TPV cuándo se permite anular.
>
> **(c)** Nuestro cierre diario (cierre Z) es un documento interno de control de caja, no una
> declaración, y reflejará la anulación el día en que se hace. ¿Hay algún inconveniente en que ese
> documento interno la sitúe en un día distinto del que corresponda a efectos del IVA?

This records a question; no enquiry has been sent.

---

### Q31. Correcting an issued ticket — by differences, or by substitution? (added 2026-09-30)

_2026-11-28: decided; not to be sent as written. The 2026-10-09 research found the method is the business's choice and repeated corrections are allowed ([verifactu-findings.md](verifactu-findings.md) §17). The owner chose substitution for a correction that leaves the invoice above zero, each naming the latest version, and differences for one that takes it to zero ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D1 to D3). Not built yet. Question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) asks the adviser to confirm._

_2026-12-05: receipts are now corrected by substitution when something is left to pay, except in the cases question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) lists under "Added on 5 December" (A1642 PR 3), and full invoices too, as an R1, since A1642 PR 4._

**Why it matters.** The fiscal core can file a corrective invoice (R5) against a simplified invoice
(`recordCorrection`, `packages/core/src/record-correction.ts`). The Veri\*Factu backend files it
*by differences*: `TipoRectificativa: "I"` in `packages/fiscal-verifactu/src/backend.ts`, so the
record carries only the amount that changes. No till screen or server route calls it yet. Its only
callers under `apps/` are three demo scripts in `apps/server/scripts/`, plus tests. *(2026-10-02,
C126: the till's cancel route now calls it, crediting an issued ticket in full when its order is
cancelled — see Q32.)* *(2026-11-13, A802 slice 5b: the till's Correct invoice now calls it for
part of a paid ticket, by differences; the backlog entry named below is now* Correcting a paid
invoice: what A802 left open*.)* Since
2026-09-30 (#922), a correction that would take the invoice's total below zero, counting earlier
corrections, is refused (`sale.correction_exceeds_total`).

On 2026-09-29 the owner asked whether a correction should instead cancel the original and issue a
new invoice for the right amount: a corrective invoice *by substitution*, `TipoRectificativa` "S".
That is not decided, and it should be settled before the correction screen is designed
([backlog](../backlog/fiscal.md), the entry *Nothing in the product can issue a corrective invoice (R5, factura rectificativa) for a VAT error on an issued simplified invoice*). Two things are
already settled and not asked here. A void (*anulación*) is only for an invoice that should never
have existed ([verifactu-findings.md](verifactu-findings.md) §7; Q25 asks about its VAT period).
And tickets and full invoices need separate series (Q5).
*(2026-11-14, Q37-FIX: the backend also files "S", a replacement, for a simplified invoice AEAT
refused — Q37; a correction of an accepted invoice is still by differences.)*

> Nuestro TPV podrá corregir un ticket ya emitido (factura simplificada) mediante una factura
> rectificativa (R5). Hoy la rectificativa se emite por diferencias: sólo recoge el importe que
> cambia, en negativo si es una devolución. No se admite una rectificativa que deje el importe de la
> factura original por debajo de cero.
>
> **(a)** ¿Es preferible, o en algún caso obligatorio, emitir la rectificativa por sustitución, es
> decir, que sustituya a la factura original y recoja el importe correcto completo, en lugar de por
> diferencias? ¿Hay algún criterio para elegir entre las dos en hostelería?
>
> **(b)** Si se corrige varias veces la misma factura, ¿puede emitirse una rectificativa por
> diferencias sobre cada corrección anterior? ¿O conviene, a partir de la segunda, una rectificativa
> por sustitución que recoja el importe final?

This records a question; no enquiry has been sent.

---

### Q32. Cancelling an order whose ticket was already issued — a corrective invoice, or an annulment? (added 2026-10-02)

_2026-11-26: CANCEL-UNSERVED PR 3 ([plan](../superpowers/plans/2026-11-25-cancel-unserved.md) §5) replaces C126 for a printed bill nothing was served on, nobody paid and that names no customer: the till's **Nothing was served** files a cancellation of the receipt, not a corrective._

**Why it matters.** In a zone that invoices first, the simplified invoice is issued when the order
is placed, before anyone pays. If the order is then cancelled, the invoice must not be left standing
with nothing to collect it. On 2026-10-02 (lane C item C126, built in lane B) the owner decided,
without the asesor, that the cancel issues a corrective invoice for the whole amount in the same
step: an R5, *por diferencias*, through `recordCorrection`
(`packages/core/src/record-correction.ts`), the only kind the Veri\*Factu backend files
(`TipoRectificativa: "I"`, `packages/fiscal-verifactu/src/backend.ts`). *(2026-11-14: it also
files a replacement, "S", for a simplified invoice AEAT refused — Q37.)*
The original invoice is then settled at nothing owed. The same cancel reaches a bill recorded as
*left without paying* (Q28). The credit note's VAT breakdown is the original's, negated.

*2026-10-06 (#1285, A261-2c):* the zone that invoices first is retired, so the case above now
arises only for a bill recorded as left without paying (Q28). `cancelPlacedOrder`
(`apps/server/src/working-order-counter.ts`) still credits an issued invoice whose bill holds no payment.
The case would return with Q42's shape (a) or Q27(c). The Word copy's 3.5 says so; the Spanish
formulation below still opens with the retired case.

*2026-12-16 (A1986):* `cancelPlacedOrder` is gone, and a bill is cancelled through **Close without
paying**, only when nothing on it was served. It annuls the receipt, or files a corrective to zero when the
receipt names a customer, the bill ever held money or the receipt already has a corrective. A bill with no
receipt files nothing, and cancelling it now needs the **Void sales** permission. A bill already
recorded as left without paying is not cancelled; **Reopen bill** credits its receipt (Q28).

The sources, fetched raw on 2026-10-02:

- Ley 37/1992 (IVA), art. 80.Dos: «Cuando por resolución firme, judicial o administrativa o con
  arreglo a Derecho o a los usos de comercio queden sin efecto total o parcialmente las operaciones
  gravadas o se altere el precio después del momento en que la operación se haya efectuado, la base
  imponible se modificará en la cuantía correspondiente.»
  (<https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740>)
- RD 1619/2012, art. 15.2: a corrective invoice is due when «se hubieran producido las
  circunstancias que, según lo dispuesto en el artículo 80 de la Ley del Impuesto, dan lugar a la
  modificación de la base imponible» (<https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696>).
- AEAT, *FAQs-Desarrolladores* v1.3 (4 December 2025), §17, p.35: «Si se considera que "toda la
  factura" en sí misma está mal o no debería haberse emitido, siempre que para solucionarlo no deba
  emplearse algún procedimiento (de rectificativa u otro) previsto en el ROF, se podrá "anular"
  generando para ello un RF de anulación», and «La anulación no es, por lo tanto, un concepto
  jurídico […] cuando se llega a emitir con el SIF una factura por un servicio o una entrega que no
  existen y que, por tanto, no se han realizado.»

[verifactu-findings.md](verifactu-findings.md) §7 already settles that an annulment (*RF de
anulación*) is for when the "invoice should never have existed", and that «todas las facturas
emitidas, en la medida en que respondan a operaciones realmente efectuadas (como es el caso
habitual) no pueden anularse». Its §9 and §15.4 already settle that an invoice is issued AND
delivered — RD 1619/2012 art. 1, «expedir y entregar, en su caso» — and that art. 18 means
"transmission immediately on issuance to a non-business recipient". Do not ask those. Q31 asks
whether a correction should be filed by differences or by substitution; the cancel files by
differences, so Q31's answer bears on it too.

What those leave open: whether an order cancelled before it was served is an operation that
"quedó sin efecto" (a corrective invoice) or one that never took place (an annulment); and how the
duty to deliver applies to a corrective invoice issued when an order is cancelled, including when
the customer has already left.

> Nuestro TPV puede expedir la factura simplificada al registrar el pedido, antes del cobro. Si
> después se cancela el pedido, hoy emitimos en el mismo momento una factura rectificativa (R5) por
> diferencias por el importe total, y damos la factura original por saldada sin cobro.
>
> **(a)** Entendemos, por las preguntas frecuentes de la AEAT para desarrolladores, que una factura
> que responde a una operación realmente efectuada no puede anularse. Si el pedido se cancela antes
> de que se sirva lo pedido, ¿procede igualmente una rectificativa R5 por el total, o un registro de
> anulación de la factura original, por no haberse llegado a realizar la operación?
>
> **(b)** Entendemos que la factura debe expedirse y entregarse, en su caso (art. 1 del RD
> 1619/2012), y remitirse en el momento de su expedición (art. 18). ¿Debe entregarse al cliente (impresa o de otro modo), en el momento de la cancelación,
> la rectificativa emitida al cancelar el pedido? ¿Y si el cliente ya no está en el local, por
> ejemplo porque se marchó sin pagar?
>
> **(c)** Si el cliente se marchó sin pagar (pregunta Q28) y después se cancela esa cuenta, ¿es
> correcto emitir la rectificativa, o la deuda debe seguir registrada como impagada?

This records a question; no enquiry has been sent.

---

### Q23. Backup copies of the records held outside Spain, or by us (added 2026-09-23)

**Why it matters.** The
SQLite slice 2 design (finished in #652)
streams each venue's database, fiscal records included, to an S3-compatible bucket **the owner
supplies**, with any provider, so the copy may sit outside Spain; a dead box is rebuilt from it under a
fresh chain. Waitron Cloud's own bucket plugs into the same setting later; the owner decision that
closed Q16 places cloud instances in Spain, and the Spanish text below assumes the bucket follows. This revives two of the three ROF questions in
[cloud-storage §8a](https://github.com/waitron-io/waitron-cloud/blob/main/docs/reference/2026-07-31-cloud-storage-model-design.md) for a shape that
spec did not have: the owner's own bucket abroad, and our bucket as holder.

> Estamos desarrollando una copia continua de la base de datos de cada local, registros de
> facturación incluidos, a un almacenamiento en la nube que contrata el propio titular del local con
> el proveedor que elija, y que puede estar fuera de España. Si se pierde el servidor del local, se
> reconstruye uno nuevo a partir de esa copia, que inicia una nueva cadena. Más adelante podríamos
> ofrecer nosotros ese almacenamiento, alojado en España.
>
> **(a)** Si la copia se conserva fuera de España, ¿debe el local comunicarlo previamente a la AEAT
> conforme al artículo 22.2 del RD 1619/2012? ¿Influye que esté dentro o fuera de la Unión Europea?
>
> **(b)** Si somos nosotros quienes conservamos la copia por cuenta del local, ¿actuamos como tercero
> que conserva la documentación por cuenta del obligado, y nos supone alguna obligación, como la de
> facilitar a la AEAT el acceso en línea a los registros?

---

### Q24. Separate preparation environment (added 2026-09-09; numbered 2026-09-23)

You configure your actual restaurant in a separate preproduction database, practise only simulated
transactions and test payments, then export configuration into a fresh production database. Sales,
fiscal chains/counters and credentials do not transfer. Default preparation sends nothing to AEAT;
a deliberate functional check uses its external test service. The live system has no switch that
suppresses filing for training.

**Known boundary:** AEAT's developer FAQ v1.3, §11 pp.21–23, discusses systems invoicing
“en real” and treats their training invoices as real, followed by cancellation and retained history.
This is already recorded in `verifactu-findings.md`. The test portal separately states that its
submissions have no tax consequences. Neither statement alone answers the distribution and
operating constraints for the proposed preparation product.

**Question to resolve before releasing this mode:** What technical separation, output marking,
retention duties and product/declaration wording are required to distribute and use this separate
configuration-and-simulation environment, with no actual sales, alongside the live SIF?

**Para el asesor:** Queremos ofrecer un entorno separado de preparación, con su propia base de
datos, para configurar el restaurante y simular operaciones sin entregas de bienes ni prestaciones
reales, usando pagos de prueba. Solo se exportaría la configuración a una nueva base de producción;
no se trasladarían ventas, registros de facturación ni numeraciones. ¿Qué separación técnica,
identificación de los documentos simulados, obligaciones de conservación y descripción en el
producto y su declaración responsable exige esta modalidad? No proponemos desactivar la remisión
en el SIF que factura en real.

Sources checked 2026-09-09:
[AEAT developer FAQ, §11](https://sede.agenciatributaria.gob.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/FAQs-Desarrolladores.pdf#page=22)
and [external test portal](https://preportal.aeat.es/PRE-Exteriores/Inicio/Inicio.html).
This records a question; no enquiry has been sent.

## PREVENTING AND RECOVERING FROM CONFLICTS (added 2026-10-03; revised 2026-10-04)

**Why this section exists.** W41s now starts with preventing identity reuse during ordinary
operation and disaster recovery. The [2026-10-04 design update](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md)
records the owner's offline requirements and distinguishes agreed decisions from remaining
proposals. Q33–Q40 still ask how to recover when prevention fails; Q41 covers missing history
even when no identity is reused. Proposed defaults below are not claims about shipped behaviour
or conclusions that the adviser has approved.

**How it can happen.** An older copy of the restaurant's database is put back into use: a box
rolled back to a disk snapshot, a copied disk started on a second machine, or a second box set up
under the same tax ID. The older copy does not know about the last invoices that were sent, so it
issues the same invoice numbers again. AEAT identifies an invoice by tax ID + number + issue date
([verifactu-findings.md](verifactu-findings.md) §1, *Record identity and duplicates*), so:

- the same number on the **same** date: AEAT refuses the second record as a duplicate (error 3000);
- the same number on a **different** date: the invoice keys differ, so duplicate-key detection
  alone does not catch the number reuse. Other validation can still reject either record.

**The proposed recovery.** An administrator declares a database or disk restore, confirms that
the old machine is offline and that no other recovery is in progress, and allocates a new
installation identity and invoice series before trading resumes. Q5(f) describes the paper,
optional cloud and emergency routes. Neither internet access nor pairing surviving tills is a
prerequisite. A last-seen invoice is a lower bound on issued numbers, not proof of the final
invoice. A continuity file restored from the same disk supplies no independent history.

For an unexpected conflict detected during trading, the approved design qualifies D1's automatic
switch: it requires a consumable allocation and established selling authority; otherwise use
administrator recovery. The detailed evidence policy is the plan's allocation-contract checkpoint.
The 24-hour loop guard remains. A new identity does not by itself stop an old machine from selling.
Available original records and AEAT replies are preserved. Missing history is investigated
separately; opening a new series does not recover it.

**Settled, so not asked here.** Sending late after an incident ([verifactu-findings.md](verifactu-findings.md)
§2). That a cancellation or correction may come from a different SIF than the original invoice (§13).
The four ways to correct an issued invoice (§7). Whether anything must be communicated to AEAT when a
chain ends is Q7's second part.

---

### Q33. Switching to a new installation number when a collision is found (added 2026-10-03)

**Why it matters.** Q7 covers installation lifecycle and chain retirement. This question adds
an unexpected conflict and the evidence needed for an offline recovery. The proposed new
identity is allocated independently of the restored database; a timestamp alone is not treated
as proof of uniqueness. The emergency identity format is still to be designed. The adviser is
being asked about the justification and evidence, not to validate an allocation algorithm.

> Nuestro sistema identifica cada SIF por NIF + Id.SIF + nº de instalación y mantiene su cadena
> de registros. Una recuperación declarada desde una copia antigua requiere la intervención de
> un administrador y una nueva asignación de identidad y series según Q5(f).
>
> Si detecta que la AEAT tiene, con uno de nuestros números de factura, un registro distinto del
> nuestro, proponemos dejar de añadir registros a esa cadena y pasar a una identidad y series
> nuevas. Para este conflicto imprevisto estamos valorando un cambio automático, con un límite de
> una vez cada 24 horas y una vía manual. Conservamos los registros originales disponibles, las
> respuestas de la AEAT y el motivo y momento del cambio. El cambio de identidad no demuestra por
> sí solo que otro equipo haya dejado de facturar.
>
> **(a)** La FAQ §4 contempla un nº de instalación nuevo al reinstalar el software. ¿Es admisible que el propio sistema
> cambie de nº de instalación al detectar un conflicto, como máximo una vez cada 24 horas, y que un
> administrador pueda hacerlo también manualmente?
>
> **(b)** En una recuperación sin Internet proponemos guardar el motivo, la copia restaurada y su
> fecha, las identidades y series asignadas, quién las asignó y cuándo, las reservas abandonadas,
> y la declaración del administrador de que el equipo antiguo está fuera de servicio y no hay
> otra recuperación simultánea. El registro en papel se conserva con la clave de emergencia,
> sin incluir esa clave en los informes del incidente. Si hay servicio en la nube, se guarda
> también el justificante de reserva. ¿Qué documentación adicional se exige o recomienda, dónde
> debe conservarse y durante cuánto tiempo?
>
> **(c)** Si sólo quedan una copia antigua y la declaración del administrador, sin un historial
> completo de asignaciones, ¿qué justificación exige la recuperación con identidades de
> emergencia? ¿Hay alguna comunicación adicional a la AEAT por la incidencia, aparte de lo ya
> preguntado en Q7 sobre el fin de una cadena?

**Owner scope update, 2026-11-01:** [W41s-7 now requires an administrator switch](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-01-w41s-7-conflict-recovery.md) after stopping issuance on the clashing active identity. Automatic conflict switching is excluded permanently. The question and earlier treatment below retain their historical wording; this product decision supplies no legal answer and sends no enquiry.

**Treatment pending answers:** retain the available evidence and the administrator's declaration
without claiming that they satisfy every legal obligation. The owner approved conditional
automatic conflict recovery as described above; declared restores are administrator-led.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
Two first records with distinct invoice identities and installation names under software ID
`WT` each received `EstadoRegistro: "Correcto"` (run 37286364837). AEAT's test service accepted
both. The first installation was created by the probe, not restored from a backup. No collision
switch, allocation-history check or fencing of an old machine was tested. This is a test-system
observation, not a legal answer; (a)–(c) remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

---

### Q34. Sending the old installation's unsent records after the switch (added 2026-10-03)

**Why it matters.** After a conflict or a declared restore, surviving records from the old
installation may still need filing. Some may link to a record AEAT rejected or holds differently.
D5 proposes sending the surviving records unchanged. The live tests must distinguish those
cases and have not been run for this revision. If this treatment is inappropriate, the adviser
must identify the remedy without assuming that existing records can be rewritten. Q41 deals
with records missing entirely, which this procedure cannot send. Late submission itself is
already covered by the findings, §2.

> Tras un conflicto (Q33) o una recuperación desde una copia antigua, pueden quedar registros
> originales de la instalación anterior pendientes de remisión. Cada uno
> corresponde a una factura ya entregada, con su QR, y no puede modificarse (RD 1007/2023, art.
> 8.2.a). Algunos enlazan con un registro nuestro que la AEAT no tiene, porque con ese número la
> AEAT tiene el registro de la otra copia.
>
> Proponemos remitirlos sin cambios (nº de instalación anterior, encadenamiento y huella
> originales), por orden de generación y con `Incidencia` = "S" (Orden, art. 16.4), a la vez que los
> registros de la nueva instalación. Si alguno coincide también con un registro que ya tiene la AEAT,
> se trata como en Q35 o Q36.
>
> ¿Es correcto remitirlos así, incluidos los que enlazan con un registro que la AEAT tiene en otra
> versión? ¿O el cambio de instalación exige otro tratamiento para ellos?

**Proposed default:** send surviving original records unchanged, in generation order within
each chain. D5 remains conditional on the adviser answer and live probes; this is not a claim
that an untested link will be accepted.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
The fresh-installation probe received `EstadoRegistro: "Correcto"` for each of its two first
records (run 37286364837). The later-batch probe received `CodigoErrorRegistro: 1161` for its
first test record, then `EstadoRegistro: "Correcto"` for both linked successors in a separate
submission (run 37283909983). Neither probe continued a surviving old chain after an installation
switch, or linked to an original AEAT held with different contents. Old-chain continuation and
fencing remain unverified. These are test-system observations, not a legal answer; D5 and this
question remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

**Observed in AEAT's preproduction environment, 2026-10-23 (A1034).** A1–A3 were accepted,
then B1/B2 started another installation. Saved A4 and A5, prepared before B started and still
naming A's installation, returned `Correcto` with B3 sent between them. An unchanged retry of
A3 returned `Incorrecto`, code `3000`, “Registro de facturación duplicado.”, stored state
`Correcta`. Expanded issuer consulta returned its original fingerprint and generating software
identity, including installation `CI-HANDOVER-39970201368-A`. See
[run 39970201368](https://github.com/waitron-io/verifactu/actions/runs/39970201368) and the
[saved records and parsed/raw replies](../superpowers/specs/2026-10-23-aeat-handover-tail-evidence.json).
This is one synthetic run from one certificate and one process, with two generating installation
identities. It does not test a physical handover, fencing, conflicting predecessor contents,
missing-history transfer or production behaviour. The 5 October limitation above remains the
scope of those earlier probes. These observations supply no legal answer to Q34 or D5.

This records a question; no enquiry has been sent.

---

### Q35. Two real invoices with the same number and the same date (added 2026-10-03)

**Why it matters.** In this scenario two real sales share an invoice identity, and AEAT holds
only the first. A cancellation targets that identity; a credit note is a new invoice but would
reference the same ambiguous identity. A correction record (*subsanación*) would address the
record already held. The original W41s research did not establish an appropriate remedy for
the second sale. This question considers anonymous customers who cannot be contacted, then
asks whether an identified recipient changes the answer.
The revised recovery design must account for the chosen remedy; its implementation scope is
still to be agreed.

> Nuestras ventas son facturas simplificadas (F2), normalmente sin identificar al cliente. Una
> copia antigua de la base de datos expide, un día dado, la factura FS/120 al cliente B, cuando el
> sistema original ya había expedido ese mismo día la FS/120 al cliente A. Las dos ventas son reales
> y los dos clientes tienen su ticket con QR. La AEAT recibió primero la de A y rechaza la de B con el
> error 3000: nunca tendrá la de B, y el QR del ticket de B remite a la factura de A.
>
> La referencia a la factura original es NIF + número + fecha de expedición. La anulación
> identificaría el registro de A y la subsanación se dirigiría a ese registro. La rectificativa
> sería una factura nueva, pero referenciaría esa misma identidad ambigua. No encontramos ningún
> texto que contemple dos facturas reales con el mismo número; además, la numeración correlativa que
> exige el art. 7.1.a del RD 1619/2012 haría defectuoso el ticket de B.
>
> Vemos dos opciones: **(1)** expedir de nuevo la venta de B con un número nuevo de la serie nueva,
> con las mismas líneas e importe y sin referencia a la FS/120 ante la AEAT, dejando constancia
> interna de que sustituye al ticket de B; o **(2)** no remitir nada más, conservar el registro
> rechazado y la respuesta de la AEAT, y justificarlo si la AEAT lo pide.
>
> **(a)** ¿Qué debe expedirse o remitirse para la factura de B: una de estas opciones, u otra?
>
> **(b)** ¿Cambia la respuesta si B era un destinatario identificado (factura completa, F1) al que
> podemos entregar una factura nueva?

**Default until answered:** option 2. The invoice is listed for the adviser with AEAT's reply. Staff
can still cancel or credit it at the till, but that record is kept back, never sent (Q40; design
decision D4).

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
The original received `EstadoRegistro: "Correcto"`; a second record with the same invoice
identity, total changed from `1.21` to `2.42` and a different sent hash received
`EstadoRegistro: "Incorrecto"`, `CodigoErrorRegistro: 3000`, and “Registro de facturación
duplicado.” (run 37286361433). This observes rejection of changed contents under the same
identity, not a remedy for two real sales. The stored original fingerprint and a targeted
`SistemaInformatico` lookup were not captured. This is a test-system observation, not a legal
answer; (a) and (b) remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

---

### Q36. The same number reused on a different date (added 2026-10-03)

**Why it matters.** In this scenario AEAT has accepted both records under different invoice
keys, but the series has reused a number. A lookup or surviving receipts and device evidence may
expose the reuse. None is assumed to provide a complete history after an offline restore.

> Como en Q35, pero la copia antigua reutiliza el número otro día: la FS/120 de A es del 9 de marzo
> y la de B del 10 de marzo. Para la AEAT son facturas distintas y acepta las dos, de modo que tiene
> dos facturas reales con el número FS/120 en la misma serie. Los QR de los dos tickets son correctos.
>
> La AEAT tiene las dos, pero la serie ya no es correlativa (RD 1619/2012, art. 7.1.a). ¿Debe
> expedirse o remitirse algo para la factura de B? ¿Es la respuesta la misma que en Q35?

**Proposed default:** make no additional filing automatically; list the invoice for the adviser.
The prevention design retires series whose continuation cannot be established after a restore.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
W41s-1 did not send the same invoice number on two different issue dates. The duplicate probe
changed the total under the same invoice identity; its `CodigoErrorRegistro: 3000` does not
establish the different-date outcome in this question. Number reuse across dates and its remedy
remain unverified by these probes. This test-system evidence is not a legal answer; the question
remains for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

---

### Q37. Putting right a record AEAT refused (added 2026-10-03)

**Why it matters.** FAQ §17 already says how: a credit note for an error the ROF covers (case 2.a),
a correction record flagged `Subsanacion = S`, `RechazoPrevio = X` for an error only in internal
record fields (case 2.b); such a correction came back `Correcto` from AEAT's test service on
2026-09-27. What is open is which case each refusal we expect falls under. The two most likely,
a wrong registered name and an issue date in the future, are both printed invoice content (RD
1619/2012 art. 7.1.b and 7.1.d), so they look like case 2.a. A credit note here does not have Q35's
problem: AEAT holds nothing under the refused invoice's key. AEAT's test service accepted a credit note
naming a refused invoice on 2026-10-05 (verifactu run 37286368370). The original plan excluded
the correction-record builder; the revised scope must explicitly decide how operators resolve
these rejections. Advancing the queue does not resolve the rejected invoice.

> La FAQ de desarrolladores, §17, distingue: si el error está previsto en el ROF (caso 2.a), se
> expide una factura rectificativa y el registro rechazado no se toca; si sólo afecta a campos
> «internos» del registro (caso 2.b), se genera un alta de subsanación con `Subsanacion` = "S" y
> `RechazoPrevio` = "X".
>
> Los rechazos que esperamos son: **(1)** la razón social del registro no coincide con la que la AEAT
> tiene para el NIF (por ejemplo, porque se configuró el nombre comercial), lo que hace rechazar
> todas las ventas hasta que se corrige; **(2)** la fecha de expedición es futura, porque el reloj del
> equipo iba adelantado un día; **(3)** un error de formato o de codificación en un campo que no
> figura en el ticket.
>
> **(a)** ¿Cada uno de los tres es caso 2.a (rectificativa) o caso 2.b (subsanación)? Entendemos que
> (1) y (2) son caso 2.a, porque la razón social y la fecha de expedición son contenido obligatorio
> de la factura simplificada (RD 1619/2012, art. 7.1.d y 7.1.b), y que (3) es caso 2.b.
>
> **(b)** En el caso (1), ¿basta una rectificativa por sustitución con la razón social correcta, o
> hace falta otra cosa?
>
> **(c)** ¿Qué debe hacer y conservar el restaurante mientras se corrige el rechazo y cómo debe
> reflejarlo en sus libros y declaraciones? Distinguimos la remisión de las facturas posteriores
> de la resolución de esta factura: continuar enviando no la da por resuelta.

**Answered by the owner, 2026-11-11** (watcher session; the owner: "this doesn't need more
confirmation. it is confirmed." and "all of this is already established"):

- **(a)** "1 and 2 needs a corrective invoice / 3 can be fixed in place": a wrong registered name
  (1) and an issue date in the future (2) are put right with a corrective invoice (case 2.a); a
  format or encoding error in a field not printed on the ticket (3) is put right with a correction
  record (case 2.b).
- **(b)** one replacement invoice carrying the right registered name is enough: "yes".
- **(c)** what the restaurant keeps while the refusal is put right: "the old invoice and the new
  invoice".

Consequence (owner, 2026-11-11 14:12, option A): a correction record (subsanación) for a refused
invoice never changes its amounts — the VAT rate, the base, the VAT or the total.
_2026-11-11 19:11 (owner, "Yes"): nor what a line is — its tax type, regime, taxed or not-subject
class or exemption reason (`fiscal.remedy_class_changed`; A1481 in `docs/backlog/fiscal.md`)._
_2026-11-14: the corrective for (1) and (2) is built as a replacement (R5, `TipoRectificativa` "S",
rectified amounts 0.00, and the sale's real day as `FechaOperacion` when it differs from the
replacement's date). Waitron files it only when AEAT refused every record Waitron sent under that
invoice's number, none with code 3000 (AEAT already holds one). No screen offers it yet._
_2026-11-14: the Fiscal filing case dialog offers it for (2), a simplified invoice refused for a future date (Q37-FIX PR 3); (1) is not offered._
_2026-12-01: it also offers, for a full invoice refused for a future date, a replacement R4 "S" naming the same customer (A1407)._
_2026-12-24: for a correction refused for a future date, it offers to issue that correction again, dated today, and the box also does it by itself once its time is right (question 17 of the [19 November sheet](2026-11-19-adviser-meeting.md))._
_2026-12-28 (A2554): for any other refusal of an invoice or correction it offers to send the same record again, unchanged. That does not put right a wrong registered name (1)._
_2026-12-28 (A2559): **Change customer** on the till does, for the customer of a full invoice (Q73)._
_2026-12-28 (A2571): except when AEAT answers with a technical error of its own (1241, 1243, 1256, 1288): the box sends the same record again by itself (Q47)._

**Proposed interim treatment:** preserve the rejected record and response, show the invoice as
unresolved, and require an explicit corrective action. D2 proposes continuing later submissions
after a definitive rejection, conditional on the live test. An unknown outcome remains a
different case. No automated choice of legal remedy is approved by this question.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
In the 1,000-record test batch, the first record received `EstadoRegistro: "Incorrecto"` and
`CodigoErrorRegistro: 1161`; all 999 linked successors received `EstadoRegistro: "Correcto"`.
All 1,000 control records received `Correcto` (run 37283910284). In the three-record same-batch
probe, the test envelope was `ParcialmenteCorrecto` while both successors were `Correcto`
(run 37283677375). In a separate later submission, both successors of a refused first record
were also `Correcto` (run 37283909983). The rejection was triggered by `RechazoPrevio=S` without
`Subsanacion=S`, not by a future date or a wrong registered name.

A credit naming and chaining to an original refused with 1161 received `EstadoRegistro:
"Correcto"`; the control original and credit were also `Correcto` (run 37286368370). A separate
record carrying `Nombre incorrecto para prueba` also received `Correcto`, as did its correct-name
control; the authenticated request header retained the configured name (run 37286371546).
That observation does not establish rejection of a wrong header name or taxpayer identity.
Raw SOAP bytes were not retained; the evidence contains request projections and parsed replies.
These are test-system observations, not legal answers or resolution of the refused invoice;
(a)–(c) remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

**A change of legal name (added 2026-10-11, A494).** A manager can now change the taxpayer's legal
name, keeping the tax ID. Each record keeps the name it was written with, so a record written before
the change but sent after it carries the old name, while a cancellation written after the change
carries the new one, even for an invoice issued before it. Since 2026-12-29 (A2573) one envío can
carry records of both names, and its heading carries the name saved when it is sent.

> **(d)** Si el restaurante cambia su razón social (mismo NIF), ¿qué nombre debe llevar un registro
> generado antes del cambio pero remitido después: el que figura en la factura expedida o el que la
> AEAT tiene ya en el censo? ¿Y una anulación, generada después del cambio, de una factura expedida
> antes?

---

### Q38. The same sale recorded a second time (added 2026-10-03)

**Why it matters.** A lost reply followed by an old-backup restore can leave an operator
investigating whether one sale was recorded twice. Matching invoice date, amount and tax do not
distinguish that from two real sales. This question assumes independent evidence has established
one sale; it does not authorise automatic classification. Until then, a fingerprint mismatch
remains a conflict requiring investigation.

> Tras investigar con pruebas independientes de la mera coincidencia de fecha e importes,
> establecemos que una copia antigua registró por segunda vez una única venta que la AEAT ya tiene:
> mismo número, fecha, líneas e importe, pero generada en otro momento y con otro encadenamiento, y
> por tanto con otra huella (y, si el sistema ya cambió de instalación, con otro nº de instalación).
> La AEAT rechaza el segundo registro con el error 3000. Hubo una sola venta y un solo cliente, y su
> ticket y su QR coinciden con lo que tiene la AEAT.
>
> **(a)** ¿Podemos tratar el registro que ya tiene la AEAT como el registro de esa venta, no remitir
> nada más y conservar nuestro duplicado rechazado junto con la respuesta de la AEAT? ¿O debemos
> sustituir el de la AEAT por el nuestro con una subsanación, aunque sólo difieran campos que el
> cliente no ve?
>
> **(b)** ¿Cuenta nuestro duplicado rechazado como un registro «sin remitir» (FAQ §5), si la AEAT
> tiene la misma venta con la misma factura?
>
> **(c)** ¿Qué pruebas deben conservarse para justificar que se trata de una sola venta?

**Proposed interim treatment:** preserve both available versions and the response; make no
automatic replacement or statement that the AEAT record represents the local sale. Record the
investigation and its evidence. If that evidence is inconclusive, keep the conflict unresolved.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
The changed-duplicate probe received `CodigoErrorRegistro: 3000` for the second record after
changing its total from `1.21` to `2.42` and its sent hash (run 37286361433). Unlike this question,
it did not keep the same lines and amount while changing only generation or chaining fields.
It did not establish one real sale, retrieve the stored original fingerprint, or perform a
targeted `SistemaInformatico` lookup. You cannot use this result to classify a duplicate as the
same sale. This is a test-system observation, not a legal answer; (a)–(c) remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

---

### Q39. AEAT holds a sale that never happened (added 2026-10-03)

**Why it matters.** Absence from a restored database does not establish that a sale never happened.
AEAT may hold real sales made after the backup. The proposed procedure requires evidence and a
person's confirmation before cancelling an alleged phantom sale; if the evidence is insufficient,
it remains unresolved. That a cancellation may come from a different
SIF than the one that issued the invoice is settled (findings §13), so it is not asked.

> La AEAT tiene, con uno de nuestros números de factura, un registro que no corresponde a ninguna
> venta de nuestra base de datos, y tras comprobarlo el restaurante confirma que nunca fue una venta
> real: por ejemplo, un técnico arrancó una copia del sistema para probarla y sus ventas de prueba se
> remitieron como reales. No hubo entrega de bienes ni prestación de servicios. (Las ventas reales
> que una copia restaurada no conserva son otro caso y no se anulan.)
>
> La FAQ §17, caso 2.d, admite anular una factura expedida por error por un servicio o una entrega
> que no existen, cita las facturas de prueba o de formación, e indica que no haberla entregado al
> cliente favorece que pueda anularse.
>
> **(a)** En este caso, ¿es correcto un registro de anulación remitido desde la instalación actual?
>
> **(b)** Si se imprimió un ticket pero no hubo cliente (una impresión de prueba que nadie se llevó),
> ¿cambia la respuesta? ¿Y si no podemos saber si alguien lo recibió?
>
> **(c)** Para justificar la anulación si la AEAT lo pide, ¿basta con anotar quién la confirmó y por
> qué?

**Default until answered:** nothing is filed; the record is listed for the adviser. Cancelling it
later is a step a person confirms, never automatic.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
An ordinary original and its cancellation each received `EstadoRegistro: "Correcto"`
(run 37286358223). This was synthetic protocol data, not an investigation establishing that an
AEAT-held sale never happened. The separate absent-original cancellation in that run belongs to
Q40(c), not to this question's AEAT-held original. This is a test-system observation, not a legal
answer; the evidence and remedy in (a)–(c) remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

---

### Q40. Records the software deliberately keeps back (added 2026-10-03)

**Why it matters.** In Q35, a cancellation would target the invoice AEAT holds under the shared
key, and a credit note would refer to that same ambiguous identity. D4 proposes allowing the
staff action while holding its fiscal submission for resolution. That leaves a question about
the obligation to submit generated records, and about how to resolve the held record later.

**Correction, 2026-10-04:** part (c) originally assumed an absent original inevitably produced
error 3002. The service specification, §9.2.3, documents `SinRegistroPrevio = S`, including an
original rejected by AEAT when cancellation is appropriate. Technical support for that operation
does not establish that a real sale should be cancelled. The source and quotation are recorded
in the provenance table below.

> Proponemos permitir que el personal registre una cancelación o devolución aunque la factura
> tenga el conflicto de Q35. Sin embargo, la anulación fiscal identificaría la factura de otro
> cliente en la AEAT y una rectificativa referenciaría esa misma clave ambigua. Por ello se retiene
> la remisión del registro generado y se muestra al asesor. También pueden existir registros
> generados antes de detectar el conflicto, por ejemplo durante un corte de Internet.
>
> **(a)** La FAQ §5 dice que «no pueden quedar RF generados sin remitir a la AEAT». ¿Es admisible
> retener estos registros, dado que identificarían ante la AEAT la factura de otro cliente?
> ¿Qué conviene conservar para justificarlo?
>
> **(b)** Una vez resuelta la factura original según Q35, ¿qué se hace con la anulación o la
> rectificativa retenida? Por ejemplo, si la venta se expide de nuevo con otro número (opción 1 de
> Q35), ¿se aplica a la nueva factura?
>
> **(c)** Caso distinto: la AEAT rechazó el alta original y no tiene ningún registro con esa clave
> (Q37). La especificación del servicio, §9.2.3, permite una anulación con `SinRegistroPrevio = S`
> cuando proceda anular. ¿En qué supuestos concretos de nuestro restaurante corresponde esa
> anulación y en cuáles debe emitirse una rectificativa o una subsanación? Distinguimos una
> operación real posteriormente devuelta de una factura emitida por error sin operación real.
> Si ya se había generado un registro de anulación inadecuado, ¿cómo se resuelve sin modificarlo?

**Proposed interim treatment:** D4's hold for conflicting identities remains subject to answers
to (a) and (b). For an absent rejected original, remove the blanket instruction to send and expect
a refusal. Select the remedy on the facts, generate the appropriate new record and preserve any
earlier record unchanged. The precise operator workflow remains under design review.
_(2026-10-12, owner: a cancellation of a refused original is kept back on its own, opens a filing
case for a person to resolve with its original, and no longer holds the later records.)_

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
A cancellation carrying `SinRegistroPrevio: "S"` for an identity never submitted as an alta
in that run received `EstadoRegistro: "Correcto"` (run 37286358223). The ordinary original and
its ordinary cancellation also received `Correcto`. The absent identity was not the refused
predecessor from the other runs. A credit naming and chaining to an original refused with 1161
was separately accepted (run 37286368370; Q37). These observations distinguish technical
acceptance from the choice of remedy. No cancellation of Q35's colliding invoice was tested.
Raw SOAP bytes were not captured. These are test-system observations, not legal answers;
(a)–(c), including when to cancel an absent original, remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

---

### Q41. Issued invoices missing from the restored backup (added 2026-10-04)

**Why it matters.** Avoiding identity reuse does not recover invoices issued after the backup.
Some may be held by AEAT, some may survive only
as customer tickets or payment evidence, and some may have no recoverable detail. A last-seen
invoice number gives no complete list of those sales or their contents. Q34 covers surviving
original records; Q35 covers two sales with a shared identity; neither answers this case.

> Tras perder el equipo, restauramos una copia antigua en otro y reanudamos la actividad con
> nuevas series e identidad. Hay facturas reales expedidas después de la copia que ya no están
> en la base de datos restaurada. Algunas constan en la AEAT; otras se expidieron sin Internet y
> nunca llegaron a remitirse. Puede haber tickets, justificantes de cobro o números recordados,
> pero no necesariamente todos los datos originales ni su encadenamiento.
>
> **(a)** ¿Cómo debemos recuperar o documentar las facturas que constan en la AEAT? ¿Qué datos
> deben conservarse localmente y cómo se reflejan en los libros sin volver a contabilizarlas?
>
> **(b)** Para una factura entregada al cliente pero nunca recibida por la AEAT, ¿qué procede si
> sólo conservamos el ticket o pruebas parciales y no el registro de facturación original?
> ¿Qué documento o registro debe generarse, con qué identificación y referencias?
>
> **(c)** Si no puede reconstruirse el detalle, ¿cómo se documenta la pérdida y se regularizan los
> libros y declaraciones? ¿Exige alguna comunicación específica a la AEAT, con qué plazo y pruebas?
>
> **(d)** Si más tarde aparece el disco original o una copia más reciente, ¿cómo se incorpora lo
> recuperado sin duplicar facturas, remisiones ni apuntes ya regularizados?

**Proposed interim treatment:** preserve every recovered source and mark the missing period for
investigation. Do not invent fiscal contents, hashes or links, treat missing sales as cancelled,
or present new numbering as resolution of the historical loss. The adviser must specify the
remedy for each evidence case.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; added 2026-10-05).**
The fresh-installation probe received `EstadoRegistro: "Correcto"` for two first records with
distinct identities (run 37286364837). It did not lose or recover issued invoices, reconstruct
missing contents or retrieve a targeted `SistemaInformatico` lookup. New-installation acceptance
does not establish how to recover the missing history in this question. This is a test-system
observation, not a legal answer; (a)–(d) remain for the asesor.

Source: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json)
and [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1).

This records a question; no enquiry has been sent.

### Q43. Does AEAT answer a batch's records in the order they were sent? (added 2026-10-06)

**Why it matters.** One submission (an envío) carries up to 1,000 records, and AEAT's reply has
one line per record. Waitron decides which reply line belongs to which record, and a wrong
pairing could mark a refused invoice as accepted. If AEAT's reply follows the order of the
submission, line N belongs to record N and any other line is irrelevant to it. We have found no
document that promises this order: the developer FAQ we hold is silent, and the web-service
specification has not been checked for it.

> Cuando remitimos un envío con varios registros de facturación (hasta 1.000), la respuesta de la
> AEAT contiene una línea (`RespuestaLinea`) por registro. En nuestras pruebas en el entorno de
> preproducción, cada registro enviado apareció en exactamente una línea de la respuesta. El 7 de
> octubre de 2026 lo medimos en dos pruebas, con envíos de 2, 5, 50 y 1.000 registros cuyos números
> de factura, fechas de expedición y horas de generación iban desordenados, y con un registro
> rechazado en medio de los envíos de 5, 50 y 1.000: en los ocho envíos, la respuesta listó los
> registros en el mismo orden en que se enviaron. No conocemos ningún documento que lo garantice.
>
> **(a)** ¿Garantiza la AEAT que las líneas de la respuesta siguen el orden de los registros del
> envío, de modo que la línea N corresponde siempre al registro N? ¿Consta en alguna
> especificación técnica o documento oficial?
>
> **(b)** Si la línea de una posición no identifica al registro enviado en esa posición (otra
> referencia u otros datos de factura), o la respuesta trae un número de líneas distinto del de
> registros enviados, ¿cómo debe tratarlo el sistema? Proponemos considerar desconocido el
> resultado de esos registros, volver a remitirlos y conservar la respuesta recibida. ¿Es
> correcto, o procede además dirigirse a la AEAT?

**Proposed interim treatment (owner, 2026-10-06):** pair line N with record N, and apply it only
when it also names that record (our reference and the invoice's issuer, number and date) and names
no other operation. Any other record's outcome is unknown: it is sent again, an alert is raised, and
the line it was compared with is kept in the alert's details, which `GET /management-api/alerts`
returns (`readOpenAlerts`, `apps/server/src/alerts.ts`); the dashboard's sentence does not show it.
When the reply's line count differs from the records sent, every record of that envío is unknown and
the whole reply is kept once in an alert, unless an alert for a mismatched reply is already open for
the sale of the envío's first record. A reordered reply can therefore never make an invoice wrongly
taken as accepted. A record whose line is still at its position is applied as usual; a record whose
line AEAT moved in every reply it was sent in, though, would never be confirmed and would be sent
again and again while the later records of its chain wait behind it.

**Approved, 2026-10-07 (owner).** After the measurement below, the owner approved this treatment to
land unchanged as #1304 (W41s-3c), with two choices made explicit. Only the line at a record's own
position is read: a second line elsewhere naming the same record, even one saying it was refused, is
ignored. And records left unknown after a mismatch are sent again together, in the same order as
before, not one record per envío. The probe that measured the order (`reply-order`, verifactu PR #138) was
approved to land the same day. Questions (a) and (b) still stand, because a measurement is not a
guarantee.

**Observed in AEAT's preproduction environment, 2026-10-05 (W41s-1; corrected 2026-10-07).** In
all six replies with more than one line, including both 1,000-record envíos, each record sent was
named by exactly one line (runs 37283677375, 37283909983 and 37283910284). The ORDER of the lines
was not recorded: the probe (`scripts/live-aeat.mjs` in the `@waitron/verifactu` repository) looks
each sent record up in the reply by invoice number and saves the results in the order sent,
whatever order AEAT used. An earlier version of this paragraph said the replies listed the records
in the order sent; those runs do not show that.

**Measured in AEAT's preproduction environment, 2026-10-07 (owner's request, for #1304).** A new
probe mode (`reply-order`, verifactu PR #138) sent four envíos per run, one chain each, of 2, 5, 50
and 1,000 records. In each envío the invoice numbers, the issue dates and the record generation
times were in three different shuffled orders, none sorted either way, so a reply sorted by any of
them could not match the sent order. A size-2 envío cannot meet that for all three: it reverses
only the numbers. In the envíos of 5, 50 and 1,000 the middle record was one AEAT refuses (code
1161). The probe read the reply's order both from the parsed reply and from the raw SOAP text. In
both runs (37546185953 and 37546549380) all eight replies listed every record in the order sent,
with the refused record at its own position (3rd, 26th, 501st), and the raw text agreed with the
parsed lines. Limits: two runs, preproduction only; both runs sent the same shuffle, because the
order is fixed by envío size; and no AEAT document we hold promises the order. (a) and (b) remain
for the asesor.

Sources: [saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json);
[reply-order evidence](../superpowers/specs/2026-10-07-aeat-reply-order-evidence.json).

This records a question; no enquiry has been sent.

### Q47. Keeping a chain's later records unsent (added 2026-10-12)

**Why it matters.** Each record carries the fingerprint of the record before it on its chain. When
one record cannot be settled, Waitron keeps the records after it unsent. On 2026-10-06 the owner kept
the wait below and the holds after a duplicate conflict and behind a cancellation of a refused
invoice, and
asked to revisit them once the asesor answers; on 2026-10-12 the owner dropped the last two. This
question is about what remains. The
developer FAQ, §5, says «no pueden quedar RF generados sin remitir a la AEAT»
([findings](verifactu-findings.md)), and the order requires a retry at least once an hour of «los
registros de facturación pendientes de remitir» (OM art. 16.4, as quoted in
[research/2026-10-09-operations.md](research/2026-10-09-operations.md)).

What Waitron does today, in `packages/fiscal-verifactu/src/drain.ts`:

While an earlier record of the chain is being sent, or waits for a retry because its answer is
unknown, a later record not yet sent waits, and goes with that retry or after the answer.
*(2026-12-28, A2571: the hold after three refusals in a row with one code is gone, by the owner's
decision.)*

*(2026-12-29, A2571: records also wait while AEAT refuses the whole sending, for example because it
does not recognise the business's tax number (4107) or its certificate may not send for the business
(4112). They are tried again at up to hourly intervals, with the later ones, until AEAT accepts; that
can last days.)*

*(2026-12-28, A2571: when AEAT answers with a technical error of its own, 1241, 1243, 1256 or 1288,
Waitron sends the same record again, unchanged, after a minute and then at up to hourly intervals,
and goes on sending the later ones. That record can so reach AEAT after its successors.
AEAT's test service accepted two such late records without a warning, 28 and 29 December.)*

After AEAT refuses single records, Waitron keeps sending the later ones (design D2), however many come in a row.
Since 2026-10-12 that includes a duplicate refusal (3000) where AEAT holds a different or cancelled
record under that invoice number and date: the owner dropped the hold there after AEAT's test
service accepted, without a warning, a later record after a conflict over changed contents (none
after a conflict over a cancelled record was tested). Also since 2026-10-12, a cancellation whose
original AEAT refused is set aside on its own: it is not sent, it holds nothing behind it, and it
opens a filing case for a person to resolve with its original (Q40 asks whether keeping it back is
admissible). Only a remedy that is switched off sets `SinRegistroPrevio` (Q40(c)).

> Cada registro de facturación lleva la huella del registro anterior de su cadena. Cuando un
> registro no puede darse por resuelto, nuestro SIF retiene sin remitir los registros posteriores
> de esa cadena en dos casos. El primero, mientras se desconoce la respuesta de la AEAT a un
> registro anterior y está pendiente su reenvío: se remiten junto con ese reenvío o tras su
> respuesta. El segundo, mientras la AEAT rechaza el envío completo, por ejemplo porque no identifica
> el NIF del obligado (4107) o porque el titular del certificado no está facultado (4112): los
> registros rechazados se vuelven a enviar al menos cada hora, junto con los posteriores, hasta que la
> AEAT acepte el envío, lo que puede durar días.
>
> Cuando la AEAT rechaza registros sueltos, uno o varios seguidos, seguimos remitiendo los
> posteriores, también tras un rechazo por duplicado (error 3000) cuando la AEAT conserva con ese
> número y fecha otro registro distinto o uno anulado (Q35, Q39). Una anulación de una factura que la AEAT rechazó no se remite
> (Q40): queda apartada sola, sin retener nada detrás, y abre un caso para que una persona la
> resuelva junto con la original.
>
> En el entorno de pruebas de la AEAT se aceptaron sin avisos (`Correcto`) registros encadenados a
> uno rechazado, a uno rechazado por duplicado (también en el mismo envío) y a una anulación que la
> AEAT nunca recibió. También se aceptaron sin avisos dos registros que llegaron después de los que
> les siguen. No hemos probado el entorno de producción.
>
> **(a)** La FAQ de desarrolladores, §5, dice que «no pueden quedar RF generados sin remitir a la
> AEAT», y la OM, art. 16.4, exige reintentar al menos cada hora el envío de los registros
> pendientes de remitir. ¿Es admisible retener los registros posteriores en esos casos?
> ¿Influye cuánto dure la espera?
>
> **(b)** Si deben remitirse, ¿es correcto hacerlo en su orden, encadenados a un registro que la
> AEAT rechazó o no recibió, o debe tratarse la cadena de otra forma?
>
> **(c)** Si la retención es admisible, ¿hay un plazo a partir del cual deben remitirse en todo caso?
> ¿Qué debemos conservar para justificarla si la AEAT lo requiere?
>
> **(d)** Cuando la AEAT responde con un error técnico propio (1241, 1243, 1256 o 1288), volvemos a
> enviar el mismo registro sin cambios y seguimos remitiendo los posteriores. ¿Puede un registro
> llegar a la AEAT después de los que le siguen?

**Proposed interim treatment (owner, 2026-10-06; revised 2026-10-12):** keep the wait behind an
unknown answer; keep sending after a duplicate conflict and after a cancellation of a refused
invoice, which is set aside with its own case. Each held record stays unchanged. A technical error
of AEAT's own holds nothing (2026-12-28, A2571). The wait while AEAT refuses the whole sending already
existed, but this treatment did not name it (2026-12-29, A2571).

**Observed in AEAT's preproduction environment (W41s-1, 2026-10-05; W41s-1c, 2026-10-12).** Records
chained to a record refused with 1161 were `Correcto` in the same envío, in a later envío and as
all 999 successors in a 1,000-record envío (runs 37283677375, 37283909983, 37283910284). A record
chained to one refused as a duplicate (3000) was `Correcto` in a later envío and in the same envío
(run 38260029961). A record chained to a cancellation never sent was `Correcto` (run 38261082840).
The 1161 refusal was triggered artificially. No consulta checked what AEAT stored, and production
was not tested. These are test-system observations, not legal answers.

Sources: [W41s-1 receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1);
[W41s-1c receipt](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#successor-receipt-2026-10-12-w41s-1c-both-probes-re-run-with-fresh-chains).

This records a question; no enquiry has been sent.

### Q51. A chain whose record times step back once, when the box's clock is confirmed (added 2026-10-21; revised 2026-10-24)

**Why it matters.** Each record's `FechaHoraHusoGenRegistro` (the moment it was generated) comes from
the box's clock, and the same reading dates the invoice. The owner has decided (2026-10-19) that while
the box's clock reads more than a minute earlier than the latest generation time of any record in its
database, the box takes no payment and writes no record. That case has two causes the box cannot tell
apart by its own clock: the clock is wrong now (a power cut reset it), or the clock is right now and
the last record was stamped by a clock that ran ahead (someone set the date a day wrong). For the
second, the owner first chose (2026-10-20) a manager's restart with fresh proof and at most 24 hours
behind; on 2026-10-24 the owner replaced it: payments restart by themselves, whatever the gap, as
soon as the box's clock is confirmed
([design §4.9 e](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md#e-payments-restart-by-themselves-whatever-the-gap)).
What confirms it, in order: AEAT's time agreeing with the box within a minute; at least two
enrolled tills or handhelds, from two different network addresses, that reported their time in the
last five minutes, each within a minute of the box; or an administrator's own phone or computer,
never the box's own screen. Nobody types a time on the screen: the device's browser sends its own,
though a scripted request could send any time. AEAT's time outranks the devices: when AEAT
disagrees, neither the devices nor an administrator can confirm for the rest of that stop, unless
the box's server restarts, which forgets the disagreement. The next record in the chain then carries a generation time earlier than the
record before it, with no limit on how much earlier; each later record carries a time no more than a
minute earlier than the box's clock read at the confirmation, nor than the latest time written since.
If the clock steps back again, payments stop again until a fresh confirmation. Nothing already
recorded is changed. Separately, inside the one-minute margin the box keeps selling with no
confirmation, so a record can already carry a time up to a minute earlier than the one before it, as
after an automatic time correction.

Our own reading is that a chain runs in the order records are generated
([findings](verifactu-findings.md), "Chain position is unrelated to invoice number"), and the house
reading of Orden HAC/1177/2024 art. 16.4 lists "chronological generation order on recovery" among the
duties during an outage (same file, the art. 16.4 table). AEAT's validation document, as we read it,
describes only one check on `FechaHoraHusoGenRegistro`: an upper bound against AEAT's own clock
(findings, "Nothing rejects a late record, but a late one is flagged", in "There is no submission
deadline"). In AEAT's preproduction environment on 2026-10-12, though, records sent more than five
minutes after they were generated came back accepted with errors under code 2004 (same paragraph,
and "Clock tolerance is enforced at submission"). We have found nothing that says what AEAT does
with a generation time earlier than the previous record's. That case was not tested in AEAT's
preproduction environment.

> Nuestro SIF deja de cobrar y de generar registros de facturación cuando la hora del equipo es más
> de un minuto anterior a la fecha y hora de generación (`FechaHoraHusoGenRegistro`) del último
> registro que conserva. Puede ocurrir que la hora actual sea la correcta y que el último registro se
> generase con un reloj adelantado (por ejemplo, con la fecha puesta un día por delante por error). En
> ese caso, el sistema reanuda los cobros por sí solo, sea cual sea la diferencia con el último
> registro, en cuanto confirma que la hora actual es correcta. La confirmación viene, por este orden,
> de la hora de la AEAT, si coincide con la del equipo con menos de un minuto de diferencia; de la de
> al menos dos dispositivos de venta dados de alta, conectados desde dos direcciones de red
> distintas, que hayan comunicado su hora en los últimos cinco minutos, cada uno con menos de un
> minuto de diferencia; o de la de un teléfono u ordenador propio de un administrador, nunca la
> pantalla del propio equipo. En la pantalla nadie teclea una hora: la envía el navegador del
> dispositivo, aunque una petición programada podría enviar cualquier hora. Si la hora de la AEAT no
> coincide, ni los dispositivos ni el administrador pueden confirmarla mientras dure esa parada,
> salvo que se reinicie el servidor del equipo, que olvida esa discrepancia.
> Desde ese momento, el siguiente registro de la cadena lleva una fecha y hora de generación anterior a
> la del registro que le precede (sin límite), y cada registro posterior lleva una hora que, como
> mucho, es un minuto anterior a la que marcaba el reloj del equipo al confirmarse y a la más reciente
> generada desde entonces. Si la hora vuelve a retroceder, los cobros se detienen de nuevo hasta una
> nueva confirmación. No se modifica ningún registro ya generado, ni su huella ni su encadenamiento.
> Además, dentro del margen de un minuto el sistema sigue facturando sin confirmación, de modo que un
> registro puede llevar una hora hasta un minuto anterior a la del registro anterior, por ejemplo tras
> una corrección automática de la hora.
>
> **(a)** ¿Admite la normativa (RD 1007/2023 y Orden HAC/1177/2024), y acepta la AEAT, una cadena en
> la que la fecha y hora de generación de un registro es anterior a la del registro que le precede?
> ¿Debe hacerse constar en el registro (por ejemplo, con algún indicador) o en otro lugar?
>
> **(b)** Si no es admisible, ¿qué debe hacer el sistema cuando la hora correcta es anterior a la del
> último registro: no facturar hasta que la hora real lo alcance, generar los registros con la hora
> del último registro, o de otra forma?
>
> **(c)** ¿Cambia la respuesta cuando la diferencia es de segundos o de un minuto (un ajuste de hora)
> y no de horas o días?

**Proposed interim treatment (owner, 2026-10-19, 2026-10-20 and 2026-10-24):** as described above:
stop at more than a minute behind; restart by itself, with no cap on the gap, once AEAT, two devices
from two addresses, or an administrator (the `person.admin` permission) from their own device
confirms the clock, AEAT first; every confirmation kept in an append-only table,
`clock_confirmations`, with its source, the administrator where there is one, the proof, both times
and the record it names; the managers told by the bell and by email
([design §4.9](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md#49-revision-7-checking-and-correcting-the-boxs-clock-the-owners-answers-2026-10-24)).
The stop was built by A798-B slice 8 (#2012); the confirmation by slice 9 (#2025), revised
2026-10-24 and parked for the owner. One step back per confirmation; later records are held to the
minute. Until slice 9b (not built) the box cannot set its own clock, so a confirmation only lifts
the stop. Sales that a clock running ahead stamped later than the real time are listed for the owner
(Q60). _2026-11-01: slice 9b (#2331) sets the clock and adds a staff member's confirmation from a
till; see [Q61](#q61-a-system-that-corrects-its-own-clock-from-a-tills-clock-when-it-has-no-internet-added-2026-11-01)._

**2026-11-12 (A1420 PR 6):** the stop, the confirmation that lifted it and the list of wrongly dated
sales are removed.

This records a question; no enquiry has been sent.

### Q52. Sales recorded under a restart whose clock later proved wrong (added 2026-10-21)

**Why it matters.** After payments restart on a confirmation of the clock, as Q51 describes, the box keeps checking its
clock: against AEAT's time on the next send and, while the clock still reads more than a minute
behind the latest record, once a minute from AEAT's QR validation site; and for a jump forward of
more than a minute beyond the time that has passed (compared only while the server keeps running).
Any of these can prove that the clock the restart accepted was wrong. The records generated in between then carry a wrong generation time,
and their invoices a wrong issue date, because one clock reading dates both
([design §2.5](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md#25-the-clock)). The
design's default changes nothing: the managers get an alert, "Sales recorded between {from} and {to}
were dated by a clock that proved wrong. They stay as recorded; ask your tax adviser.", and the
records, the chain and the box's clock stay as they are
([design §4.8 b](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md#b-who-can-fix-it-and-how),
`clock.behind_chain_disproved`). Whether anything more is required is what this asks.

> Tras una reanudación como la de la pregunta anterior (Q51), el sistema sigue comprobando la hora:
> con la hora de la AEAT en el siguiente envío y, mientras la hora del equipo siga siendo más de un
> minuto anterior a la del último registro, cada minuto con la del sitio de cotejo de códigos QR de
> la AEAT; y vigilando si el reloj del equipo salta hacia delante más de un minuto respecto al
> tiempo realmente transcurrido. Si así se demuestra que la hora aceptada al reanudar era
> incorrecta, los registros generados desde la reanudación hasta ese momento llevan una fecha y hora
> de generación errónea y, en sus facturas, una fecha de expedición errónea, porque ambas salen de
> la misma lectura del reloj. Hoy el sistema no modifica nada: avisa a los responsables («Las ventas
> registradas entre {desde} y {hasta} se fecharon con un reloj que resultó estar mal. Quedan como se
> registraron; consúltalo con tu asesor.») y los registros, la cadena y la hora del equipo quedan
> como están. Queda constancia de qué confirmó la hora (y, si fue un administrador, quién), cuándo,
> con qué prueba y entre qué horas.
>
> **(a)** ¿Debe hacerse algo con esos registros o facturas (subsanación, anulación y nueva
> expedición, factura rectificativa, comunicación a la AEAT), o basta con conservar la constancia de
> lo ocurrido?
>
> **(b)** Si basta con conservarla, ¿qué datos debemos guardar y durante cuánto tiempo?
>
> **(c)** ¿Cambia la respuesta si esos registros ya se remitieron a la AEAT y fueron aceptados, o si
> la AEAT los aceptó con errores por la hora (código 2004)?

**Proposed interim treatment (design default, A798 revision 5 decision 13):** raise the alert and
change nothing else; the restart and its proof stay in the append-only table Q51 describes.

**2026-10-24:** A confirmation whose clock later proves wrong still raises the alert above,
`clock.behind_chain_disproved`, for the sales written under it, and the proof is kept in
`clock_confirmations`. The sales a clock running ahead dated before the stop are
[Q60](#q60-sales-dated-later-than-the-real-time-by-a-clock-that-ran-ahead-added-2026-10-24).

**2026-11-12 (A1420 PR 6):** the stop, the confirmation that lifted it and the
`clock.behind_chain_disproved` alert are removed.

This records a question; no enquiry has been sent.

### Q60. Sales dated later than the real time by a clock that ran ahead (added 2026-10-24)

**Why it matters.** When the box's clock runs ahead and is then put right, the sales recorded in
between carry a `FechaHoraHusoGenRegistro` later than the real time, and their invoices an issue
date that can be later too, because one clock reading dates both
([design §2.5](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md#25-the-clock)). Once
the clock is put right more than a minute behind the latest record, payments stop (Q51). When that
stop's check closes on a confirmation of the clock, the box works out the real time at the start of
the stop — the time at the confirmation less the time elapsed since the stop began, by a clock that
counts from the machine's start — and lists every record written before the stop and stamped more than a minute
after that time: invoice number and recorded time, on the Box status page. The managers get an
alert, by the bell and by email, which stays open until someone marks it handled: "{count} sales
were recorded with a time later than the real time (from {from} to {to}). They stay as recorded. Go
through them with your tax adviser; the list is on the Box status page." If the machine restarted
during the stop, the list may be short, and the alert says so. If the stop ended by itself and the
next witness disagreed with the box, nothing is listed and the alert says the box cannot tell which
sales were dated wrongly
([design §4.9 f](../superpowers/specs/2026-10-19-a798-degraded-trading-design.md#f-wrongly-dated-records-go-to-the-owner)).
Nothing is rewritten: `verifactu_records` is append-only, and records already sent to AEAT stay
as sent. Today only records dated later than the real time are listed; the design plans (slice 9c,
not built) to list records after a change of the clock in either direction. Whether anything more is
required is what this asks.

> Cuando el reloj del equipo se adelanta y después se corrige, las ventas registradas entretanto
> llevan una fecha y hora de generación (`FechaHoraHusoGenRegistro`) posterior a la real y, en sus
> facturas, una fecha de expedición que también puede ser posterior, porque ambas salen de la misma
> lectura del reloj. Si al corregirse la hora el equipo queda más de un minuto por detrás del último
> registro, deja de cobrar (pregunta Q51). Cuando se confirma la hora, el sistema calcula la hora real
> al comienzo de la parada (la hora de la confirmación menos el tiempo transcurrido desde que empezó,
> medido por un reloj que cuenta desde el arranque del equipo) y lista los registros generados antes
> de la parada con una hora más de un minuto posterior a esa hora real: número de factura y hora
> registrada. La lista se muestra en la página «Estado del equipo» del panel de gestión, y el sistema
> avisa a los responsables en el panel y por correo electrónico; el aviso queda abierto hasta que
> alguien lo marca como resuelto. Si el
> equipo se reinició durante la parada, la lista puede estar incompleta, y el aviso lo dice; si la
> parada terminó sola y la siguiente comprobación contradijo la hora del equipo, no se lista nada y el
> aviso dice que no se puede saber qué ventas se fecharon mal. No se modifica ningún registro: ni su
> contenido, ni su huella, ni su encadenamiento, y los ya remitidos a la AEAT quedan como se
> remitieron. Hoy solo se listan registros con hora posterior a la real; más adelante el sistema podrá
> listar también los de hora anterior, tras un cambio de hora.
>
> **(a)** ¿Qué debe hacer el obligado tributario con esos registros y facturas: basta con conservar la
> lista y la constancia de lo ocurrido; debe comunicarse a la AEAT (¿por qué vía?); deben emitirse
> facturas rectificativas; o deben anularse y expedirse de nuevo?
>
> **(b)** ¿Cambia la respuesta si la hora errónea cambia también la fecha de expedición (por ejemplo,
> ventas de las 23:30 registradas como del día siguiente) y, con ella, el periodo de IVA?
>
> **(c)** ¿Cambia la respuesta si la hora de generación es anterior a la real en lugar de posterior?
>
> **(d)** ¿Cambia la respuesta si los registros ya se remitieron a la AEAT y fueron aceptados,
> aceptados con errores por la hora (código 2004) o rechazados?

**Proposed interim treatment (owner, 2026-10-24, 04:00):** list the records and raise the alert;
change nothing else. Built by A798-B slice 9 (#2025), revised 2026-10-24; parked for the owner.

**2026-10-25 (A1088):** the list now stays on the Box status page after the alert is handled, with
who handled it and an optional note, and each list downloads as a CSV for the adviser (series and
number, invoice date, time recorded, real time unknown, amount, and whether the invoice date may
differ from the day the sale was made).

**2026-11-12 (A1420 PR 6):** the stop, the confirmation that lifted it, the list of wrongly dated
sales, its notes and its download are removed.

This records a question; no enquiry has been sent.

### Q61. A system that corrects its own clock from a till's clock when it has no internet (added 2026-11-01)

**Why it matters.** Every record is dated by the box's own clock, and while that clock reads more
than a minute earlier than the latest record, or a date before 28-10-2024, the box takes no payment
(Q51). A box that starts with no internet cannot ask AEAT the time. So the box now corrects its own
clock (the system clock and the battery-backed clock) during such a stop, from one of three sources:
AEAT's time, by itself, with nobody asked; just after a start, when AEAT has not answered or cannot
be asked, the clock of one of its own tills, once any staff member signed in on that till confirms
the time it shows; and, at any time, an administrator's own phone or computer, when they confirm
it. Nobody types a time: the till or the device sends its own clock. Two tills on their own no
longer confirm the time just after a start. Each correction is kept in a table whose rows cannot be
changed or deleted — who confirmed, which till, the box's time before and after, and the size of
the step — and the managers are alerted on the dashboard and by email. A verified correction whose row
cannot be written at once (a full disk) is kept in memory and written later; a restart before then
loses the row and its alert; the step then shows only in the box's logs (the host's system
journal, which records the id of the person and till that asked, or that AEAT's time was the
source, and Waitron's own log). If a later correction marks the alert
handled before its email is sent, a restart in between loses that email. A correction the box cannot
confirm took effect is alerted the same way but writes no row. Records written before the
correction keep the time they were given; the box already lists those dated later than the real
time (Q60). The risk: during a stop found at start-up, any staff member signed in on a till joined
to the box could send a crafted request setting any time between 28-10-2024 and the year 2100, and
would be named in the row and the alert. A later version (slice 9c, not built) plans this check at
every start without internet, which would carry the same risk to every such start.

> Cuando el equipo arranca sin conexión a internet no puede consultar la hora de la AEAT. Si en ese
> momento su reloj va más de un minuto por detrás del último registro, o marca una fecha anterior al
> 28-10-2024, el sistema deja de cobrar (pregunta Q51). Para salir de esa situación, el sistema
> corrige ahora su propio reloj (el del sistema operativo y el reloj interno con batería) a partir
> de una de tres fuentes: la hora de la AEAT, por sí solo y sin preguntar a nadie; justo después del
> arranque, si la AEAT no ha respondido o no se le puede preguntar, el reloj de una de sus propias
> cajas, cuando cualquier empleado con sesión iniciada en esa caja confirma la hora que
> muestra; y, en cualquier momento, el teléfono u ordenador de un administrador, cuando este lo
> confirma. Nadie escribe una hora: la caja o el dispositivo envía su propio reloj. Dos cajas por sí
> solas ya no confirman la hora justo después del arranque. Cada corrección queda en una tabla cuyas
> filas no pueden modificarse ni borrarse (quién confirmó, desde qué caja, la hora del equipo antes
> y después, y el tamaño del salto), y se avisa a los responsables en el panel de gestión y por
> correo electrónico. Si la fila de una corrección comprobada no puede escribirse en ese momento (un
> disco lleno), se guarda en memoria y se escribe después; un reinicio antes de eso pierde la fila y su
> aviso; el salto solo queda entonces en los registros del equipo (el diario del sistema, que anota
> el identificador de la persona y la caja que lo pidieron, o que la hora vino de Hacienda, y el
> registro propio de Waitron). Si una corrección posterior da el aviso por
> atendido antes de enviarse su correo, un reinicio entre medias pierde ese correo. Si el sistema no puede comprobar que la corrección se aplicó, avisa igual pero
> no escribe la fila. Los registros generados antes de la corrección conservan la hora con la que se
> generaron; el sistema ya lista los que tienen una hora posterior a la real (pregunta Q60). El
> riesgo: durante una parada detectada al arrancar, cualquier empleado con sesión
> iniciada en una caja dada de alta en el equipo podría enviar una petición manipulada que fije
> cualquier hora entre el 28-10-2024 y el año 2100, y su nombre quedaría en la fila y en el aviso.
> Una versión posterior, aún no desarrollada, prevé esta comprobación en cada arranque sin internet,
> lo que extendería el mismo riesgo a todos esos arranques.
>
> **(a)** ¿Puede un SIF corregir su propio reloj, cuando no puede consultar la hora de la AEAT, a
> partir del reloj de una de sus cajas una vez que una persona presente confirma esa hora en la caja,
> o a partir del dispositivo de un administrador, teniendo en cuenta el riesgo descrito?
>
> **(b)** ¿Qué debe registrar de cada corrección? ¿Basta con lo descrito, debe constar algo más, o
> debe comunicarse a la AEAT?
>
> **(c)** ¿Necesitan los registros fechados con el reloj anterior a la corrección algún tratamiento
> además de la lista que el sistema ya entrega al titular?

**Proposed interim treatment (owner, 2026-10-31):** the box sets its clock from the three sources
above, records and alerts every correction, and changes no record. Built by A798-B slice 9b
(#2331); parked for the owner.

This records a question; no enquiry has been sent.

---

### Q62. The box's continuous copy of the database is not encrypted before it leaves (added 2026-11-06)

**2026-11-09, Amazon acceptance:** the trial passed key rotation, a production recovery PDF and a fresh-target restore with row and sealed-secret checks. Owned-resource cleanup left no bucket or uploads. [Receipt](../receipts/a1404/README.md#amazon-rotation-and-production-pdf-9-november-2026).

**2026-11-09, A1404 encryption slice:** the implementation now sends Litestream a customer encryption key derived from the backup key. The storage provider still receives the database and that key; this is encryption at the provider, not encryption before upload. The original question below records the earlier design. The final Amazon recovery-pack qualification remains open under [A1404](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-08-a1404-bucket-encryption.md).

For the privacy specialist. The box copies its whole database, with customer and staff data, to storage
the restaurant chooses, and does not encrypt it first: it relies on the provider's encryption, which
does not protect against someone holding valid credentials. The owner kept this on 2026-11-06 (A1324),
because the key would have to sit on the same box as those credentials. Is that adequate under GDPR
article 32? If the copy leaked, would the people affected have to be told, since the article 34(3)(a)
exception for unintelligible data would not apply? Removed as a paid question by the
[curated list](2026-11-06-adviser-questions.md): a venue cannot change this design, so it is the owner's decision.

### Q64. A date fix for a receipt that already has a refund on it (added 2026-11-27)

_2026-11-28: moved, reworded, into question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) (its last point); send that, not the text below. Under the owner's decisions of that day ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D1 and D2), still to be built, the 5.00 refund that leaves 45.00 is itself a corrective by substitution (R5, type S), not by differences, and the date fix still names the refused receipt (question 15). So (a) becomes whether a substitution may follow a substitution; (b) follows from the decisions as we read them (the date fix restates the receipt in full, 50.00, stating 0.00 as replaced, and the refund is not issued again), and question 15 asks what it states as replaced; (c) is asked as before._

_2026-11-28, A1619 part 2: built without waiting for the answer, under today's corrections by differences. Send the replacement now replaces a receipt that already has a 5.00 refund by difference: it restates the receipt in full, 50.00, naming it and stating 0.00 as replaced, as in question 15's example; the refund is not issued again and keeps counting, so 45.00 is left to give back. AEAT's test service accepted that order (verifactu run 46070947073). A refund that is itself refused has no fix yet; question 15 says so._

**Why we ask.** A table's 50.00 receipt prints at 23:58 on 31 March while the box's clock runs a day
ahead, so it is dated 1 April. Before AEAT's refusal (dated in the future, error 1112) comes back, the
guest is given 5.00 back: Waitron issues a corrective by difference (R5, type I) naming the receipt.
The refusal then arrives. To put the date right Waitron issues a replacement (R5, type S, Q37's
treatment) naming the refused receipt, and any refund taken after it names the replacement. The two
correctives may reach AEAT in one request or in separate ones, in whatever order the timing gives.
Today Waitron refuses the replacement once the receipt has any corrective
(`sale.replacement_not_first`, `packages/core/src/record-replacement.ts`); the owner has asked for it
to be allowed (27 Nov 2026, A1619): "the important thing is that a correction points to the previous
invoice/receipt, even if that document has been refused by AEAT".

> Un ticket de 50,00 € se emite a las 23:58 del 31 de marzo con el reloj del servidor adelantado un día,
> así que lleva fecha de 1 de abril. Antes de que llegue el rechazo de la AEAT (fecha posterior a la
> actual, error 1112), se devuelven 5,00 € al cliente: el sistema emite una rectificativa por
> diferencias (R5, tipo I) que identifica el ticket. Después llega el rechazo. Para corregir la fecha
> el sistema emite una rectificativa por sustitución (R5, tipo S, como en la pregunta Q37) que
> identifica el ticket rechazado, y cualquier devolución posterior identifica esa sustitución. Ambas
> rectificativas pueden llegar a la AEAT en el mismo envío o en envíos distintos, en el orden que
> resulte.
>
> **(a)** ¿Puede emitirse una rectificativa por sustitución de un ticket que ya tiene una
> rectificativa por diferencias?
>
> **(b)** ¿La sustitución debe recoger el importe ya devuelto (45,00 €) o el importe original
> (50,00 €), y debe emitirse de nuevo la rectificativa por diferencias de 5,00 € identificando la
> sustitución?
>
> **(c)** ¿Puede una rectificativa identificar un registro que la AEAT ha rechazado o que todavía no ha
> recibido, aunque ambos se envíen en el mismo envío?

**Proposed interim treatment (owner, 2026-11-27):** "we shouldn't wait for confirmation on anything";
the date fix stays possible after an earlier refund, and each correction names the previous
document. Built by A1619 without waiting for this answer.

This records a question; no enquiry has been sent.

### Q65. A correction filed whatever AEAT has said about the original (added 2026-11-27)

**Why we ask.** Since A1619 part 1 (#4527, 27 Nov 2026), Waitron files a correction (Correct
invoice), a refund (Give money back) or a credit (Cancel and credit, Pay for items) as soon as staff
make it, whatever AEAT has said about the original: not yet sent, sent with no answer yet, or
refused, on this box's chain or a previous main box's. Before, it waited for AEAT's answer. This
includes a receipt AEAT refused because its date was in the future (error 1112). The owner (27 Nov
2026): "we don't need to wait for a reply on the old invoice. We can even issue a correction to an
invoice that the aeat will never accept". *(2026-12-16, A1986: Cancel and credit is gone; a bill is
cancelled through **Close without paying**.)*

Until A1619 part 2 lands, a refund on a receipt refused for its date is filed at once as a
corrective by difference, and the date fix (Q64) is then refused (`sale.replacement_not_first`);
the guide tells an administrator to send the date fix first. Part 2 allows the date fix after a
refund.

_2026-11-28: under the owner's decisions of that day ([design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md), D1 and D3), still to be built, a refund that leaves the receipt above zero, like Q64's 5.00, is a corrective by substitution, not by difference; one that gives everything back stays by difference. (b)'s interim state is otherwise unchanged, and Q64's reworded form is in question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md)._

_2026-12-05: receipts are now corrected by substitution when something is left to pay, except in the cases question 15 of the [meeting sheet](2026-11-19-adviser-meeting.md) lists under "Added on 5 December" (A1642 PR 3), and full invoices too, as an R1, since A1642 PR 4._

_2026-11-28, A1619 part 2: the date fix now goes through after a refund, and the guide no longer says to send it first, so (b)'s interim state has ended._

> Desde el 27 de noviembre de 2026, el sistema emite una rectificativa (una corrección, una
> devolución o un abono) en cuanto el personal la hace, sea cual sea la respuesta de la AEAT sobre la
> factura original: todavía no enviada, enviada y aún sin respuesta, o rechazada, tanto en la cadena
> de este servidor como en la de un servidor principal anterior. Antes esperaba la respuesta. Esto
> incluye un ticket rechazado por tener una fecha posterior a la actual (error 1112).
>
> **(a)** ¿Puede emitirse una rectificativa que identifica una factura que la AEAT todavía no ha
> recibido, aún no ha contestado o ha rechazado?
>
> **(b)** Hasta que el sistema permita sustituir un ticket que ya tiene una devolución (pregunta
> Q64), la devolución se emite de inmediato y después no se permite la sustitución que corrige la
> fecha; la guía indica al administrador que envíe primero la corrección de fecha. ¿Es aceptable
> mientras tanto?

**Proposed interim treatment (owner, 2026-11-27):** file every correction at once, without waiting
for this answer ("Land it and add a confirmation request for the adviser").

This records a question; no enquiry has been sent.

### Q66. The type of an AEAT certificate, read from the certificate itself (added 2026-11-27)

**Why we ask.** Since A1571 part 3 (#4524, 27 Nov 2026), the box no longer asks whether a
certificate is a company seal (sello de entidad) or a representative's: it reads the certificate's
policy list. It treats it as a company seal only when it carries QCP-l (`0.4.0.194112.1.1`) or
QCP-l-qscd (`0.4.0.194112.1.3`), from ETSI EN 319 411-2 V2.6.1 §5.3, or FNMT's Sello de Entidad
policies (`1.3.6.1.4.1.5734.3.11.4` and its G2 `1.3.6.1.4.1.5734.3.22.1.0`). Anything else,
FNMT's representative certificates (QCP-n) included, is treated as a representative's, and its
records go to the address AEAT gives for that kind (a company seal's go to AEAT's `www10` host).
Sources: [the A1571 plan, Task 8](../superpowers/plans/2026-11-26-a1571-aeat-certificate-answers.md).

> El sistema ya no pregunta si un certificado es de sello de entidad o de representante: lo deduce
> de sus políticas. Lo trata como sello de entidad solo si lleva QCP-l (`0.4.0.194112.1.1`) o
> QCP-l-qscd (`0.4.0.194112.1.3`), de la norma ETSI EN 319 411-2 V2.6.1 §5.3, o las políticas de
> Sello de Entidad de la FNMT (`1.3.6.1.4.1.5734.3.11.4` y su versión G2
> `1.3.6.1.4.1.5734.3.22.1.0`). Cualquier otro, incluidos los certificados de representante de la
> FNMT (QCP-n), lo trata como certificado de representante y envía los registros a la dirección de
> la AEAT para ese tipo de certificado.
>
> ¿Es correcta esta clasificación? ¿Hay certificados de sello o de representante que la AEAT admita
> y que quedarían mal clasificados?

**Proposed interim treatment (owner, 2026-11-27, "A853 yes and the two adviser points"):** as
built, without waiting for this answer.

This records a question; no enquiry has been sent.

### Q67. A company seal that is not qualified (added 2026-11-27)

**Why we ask.** Some providers sell a company seal that is not qualified (Camerfirma sells one). It
carries none of Q66's seal policies, so the box treats it as a representative's certificate and
sends its records to the representatives' address. Is that acceptable to AEAT, or must the box
refuse such a certificate?

> Algunos proveedores venden un sello de entidad no cualificado (Camerfirma, por ejemplo). No lleva
> ninguna de las políticas de sello de la pregunta Q66, así que el sistema lo trata como certificado
> de representante y envía sus registros a la dirección de la AEAT para representantes. ¿Lo acepta
> la AEAT, o el sistema debe rechazar ese certificado?

**Proposed interim treatment (owner, 2026-11-27):** as built, without waiting for this answer.

This records a question; no enquiry has been sent.

### Q68. The duplicate mark on a Basque invoice (added 2026-11-30)

A venue in Spain’s common tax territory prints a duplicate of an invoice in Basque. Waitron’s
current Basque receipt wording marks the copy `BIKOIZKARIA`. The Basque text of Bizkaia’s own
invoicing rules uses `kopia` for the mark. For a venue under the national invoicing rules, can
the copy say `KOPIA` or `BIKOIZKARIA` on its own, or does it also need to say `DUPLICADO`?

> Un local en territorio común imprime un duplicado de una factura en euskera. Waitron lo marca
> actualmente como `BIKOIZKARIA`. La versión en euskera del reglamento de facturación de Bizkaia
> usa `kopia`. En territorio común, ¿puede figurar solo `KOPIA` o `BIKOIZKARIA`, o debe figurar
> también `DUPLICADO`?

| Source | Wording |
| --- | --- |
| [National invoicing regulation, art. 14.4](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a14) | deberá hacerse constar la expresión «duplicado» |
| [Bizkaia Foral Decree 4/2013, art. 14.4, Basque edition](https://www.bizkaia.eus/documents/880307/15187815/eu_4_2013.pdf/63485974-fc70-e212-b775-f3982a3d751b?t=1759216320069#page=14) | «kopia» direla adierazi beharko da |
| [Waitron’s regional receipt evidence](../superpowers/specs/2026-11-30-c125-regional-languages.md#basque--18-historical-c113-labels) | `BIKOIZKARIA` is the current label. |

### Q69. A ticket's credit and its full invoice both refused for a future date (added 2026-11-30)

**Why we ask.** When a ticket is made a full invoice (question 15 of the
[meeting sheet](2026-11-19-adviser-meeting.md)), the credit (a negative F2) and the full invoice
(F1) carry the same issue date and usually go to AEAT in the same request. If the box's clock had run
into the next day, AEAT refuses both (error 1112) and holds only the ticket. On 30 November 2026 its
test service accepted a negative R5 "S" naming a refused credit, with the credit's figures and
rectified amounts of 0.00 (verifactu run 46505646480), and on 1 December 2026 it accepted the order
proposed here, both records `Correcto` (verifactu run 46607297856): first an R4 "S" replacing the
full invoice, same customer, then the negative R5 "S" replacing the credit, both carrying the
ticket's date of operation. Between the two AEAT counts the sale twice; in the other order it would
hold the ticket and its cancellation, counting it zero.
[Plan, PR 6b](../superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md).

> Al pasar un tique a factura completa, el abono (un F2 negativo) y la factura completa (F1) llevan la
> misma fecha de expedición y normalmente se envían a la AEAT juntos. Si el reloj del servidor se
> había adelantado al día siguiente, la AEAT rechaza los dos (error 1112) y solo tiene el tique. El
> 30 de noviembre de 2026 su entorno de pruebas aceptó una R5 "S" negativa que identificaba un abono
> rechazado, con los importes del abono y los importes rectificados a 0,00, y el 1 de diciembre de
> 2026 aceptó también el orden que proponemos, los dos registros «Correcto»: primero una R4 "S" que
> sustituye la factura completa, al mismo cliente, y después la R5 "S" negativa que sustituye el
> abono, ambas con la fecha de operación del tique. Entre una y otra, la AEAT cuenta la venta dos
> veces; en el orden inverso tendría el tique y su anulación, y la contaría como cero.
>
> **(a)** ¿Es correcto sustituir el abono rechazado por una R5 "S" negativa con sus mismos importes y
> los importes rectificados a 0,00, o debe emitirse otra cosa, o nada, puesto que la AEAT conserva el
> tique?
>
> **(b)** ¿Es aceptable ese orden?

**Proposed interim treatment:** build it after AEAT's test service has accepted that order (accepted 2026-12-01; the
owner, 2026-11-30, "Land + try the fix"), without waiting for this answer (the watcher, 2026-11-30
21:35).

This records a question; no enquiry has been sent.
_2026-12-01: AEAT's test service accepted that order, the R4 "S" and then the credit's R5 "S" (verifactu run
46607297856, A1715). Waitron now files the R4 "S" (A1407); it does not yet file the credit's R5 "S".
Question 17 of the [19 November sheet](2026-11-19-adviser-meeting.md) carries this question._
_2026-12-01 (PR 6b, #4869): Waitron now files the credit's R5 "S" too, once AEAT holds the ticket and
the full invoice, or the replacement of either._

---

### Q70. One correction of a full invoice that both moves dishes to another bill and lowers an amount (added 2026-12-08)

**Why we ask.** Under the [one refund window design](../superpowers/specs/2026-12-08-one-refund-window-design.md)
(section 2.3), staff reopen a closed bill, make every change, and close it, and Waitron files one
correction for the whole reopening. For a full invoice (F1) the 28 November decisions already cover
two cases: amounts changed with no dish moved → an R1 by substitution; dishes moved to another bill (a
split) → an R4 by differences to zero, then a new F1 for the same customer on each bill. A reopening
can do both at once: move the guest's dishes to a second bill and discount a dish that was not right.
Our best guess was an R1 by differences to zero, then a new F1 on each bill. **Revised 2026-12-08
(owner, spec O18): a full invoice now splits as a receipt does**, so a split alone corrects bill 1's
invoice down with an **R4 by substitution** and issues a new document for bill 2, and a split with a
lowered amount is **one R1 by substitution** for what stays on bill 1, then a new document for bill
2. Emptying bill 1 still takes it to zero. The 5 December email draft carries this as question 3 (d)
and (e).

> Al reabrir una cuenta cerrada, el personal hace todos los cambios y la cierra, y Waitron emite una
> sola rectificación para todos ellos. Para una factura completa (F1) ya tenemos dos casos: si solo
> cambian importes, una R1 por sustitución; si solo se pasan platos a otra cuenta (una división), una
> R4 por diferencias a cero y después una F1 nueva al mismo cliente en cada cuenta. Una misma
> reapertura puede hacer las dos cosas: pasar los platos de un comensal a otra cuenta y descontar un
> plato que no estaba bien. Proponemos que una división rectifique la factura de la primera cuenta
> por sustitución, por lo que queda en ella (una **R4 por sustitución**, o una **R1 por sustitución**
> si además cambió un importe), y que la segunda cuenta reciba un documento nuevo. Si todos los
> platos salen de la primera cuenta, esta se deja a cero.
>
> **(a)** ¿Es correcta una sola R1 por sustitución cuando una misma rectificación divide la cuenta y
> rebaja un importe, o deben ser dos rectificaciones (una por el descuento y otra por la división)?
> ¿Y una R4 por sustitución para una división sola?
>
> **(b)** ¿Deben las F1 nuevas llevar la fecha de operación de la factura original?

**Proposed interim treatment:** build the revised treatment above (plan
`docs/superpowers/plans/2026-12-08-one-refund-window.md`, Task 2b.5).

This records a question; no enquiry has been sent.

---

### Q71. A deposit paid on the last day of a quarter and found the next day (added 2026-12-28)

**Why we ask.** A guest pays a €10.00 deposit by card on 31 December, and the box learns of it only on 1 January. Waitron
invoices it at the VAT rate of 31 December, from articles 75.Dos and 90.Dos of the VAT law (tax is due when
the money is collected, at the rate then in force). The invoice is dated 1 January, gives no operation date, and its VAT is in the
first quarter's return.

> Un cliente paga con tarjeta un anticipo de 10,00 € el 31 de diciembre, y el sistema no lo sabe hasta el 1 de enero.
> Emitimos la factura el 1 de enero, al tipo de IVA vigente el 31 de diciembre. ¿Debe llevar el 31 de diciembre como
> fecha de operación, y declararse su IVA en el cuarto trimestre?

**Proposed interim treatment:** the rate of the day of payment; the dates as they are today.

This records a question; no enquiry has been sent.

---

### Q73. A full invoice refused because the customer's tax number was wrong (added 2026-12-28)

**Why we ask.** A full invoice of 42.00 is refused because the customer's tax number is wrong (error
1239), so AEAT holds nothing. When AEAT has answered every document of the invoice, refused at least
one and holds 0.00 in all, **Change customer** on the till issues one R4 "S" for the whole amount to the
right customer, stating that it replaces 0.00. On 28 December 2026 AEAT's test service accepted that
form ("Correcto") in all three cases tried (verifactu run 52266120072): an invoice paid as a full
invoice; one made from a ticket, whose ticket and credit it had accepted; and a second wrong number,
then the right one, the last R4 naming the first R4. That shows the service takes the form, not that it
is the right document.

- **For:** AEAT's answer for its sister system SII
  ([2.11, 30-12-2025](https://sede.agenciatributaria.gob.es/static_files/Sede/Procedimiento_ayuda/G417/FicherosSuministros/V_1_1/FaqGral/FAQs_SII_30_12_2025.pdf))
  has the issuer file a corrective "S" «consignando cero en los campos adicionales "base rectificada" y
  "cuota rectificada"» when the wrong invoice was never accepted. The Veri*Factu developer FAQ (§17) says
  SII answers «pueden ser aplicadas en general».
- **Against:** AEAT's own Veri*Factu FAQ has the same question with that 0.00 paragraph left out, and the
  SII question is about a wrong issuer, number or date, not a wrong customer.
- **A changed number:** RD 1619/2012 art. 15.1 requires a corrective, and that FAQ gives type R4 «cuando
  se haya consignado erróneamente algún dato no monetario de la factura».
- **The amount changes too:** an invoice of 30.00 is refused, a dish of 9.50 comes off the reopened bill and
  another customer, or the name put right, waits on it. One R4 "S" of 20.50 replacing 0.00 carries both. The
  [19 November sheet](2026-11-19-adviser-meeting.md) proposes an R1 "S" when the details and the amounts both
  change. AEAT's test service was not asked about this case.
- **An invoice AEAT accepted** is still put right by a credit to zero and a new invoice (T18 of the
  [6 November questions](2026-11-06-adviser-questions.md), and point (c) of question 15 in the
  [19 November sheet](2026-11-19-adviser-meeting.md)).

> Se rechazó una factura completa porque el NIF del cliente era incorrecto (error 1239), así que la AEAT
> no tiene nada.
>
> **(a)** ¿Puede ser la factura al cliente correcto una sola rectificativa por sustitución (R4, "S") por
> todo el importe, indicando que sustituye 0,00, cuando lo que cambia es el **NIF**?
>
> **(b)** Tras un segundo NIF incorrecto, ¿puede identificar la primera rectificativa en lugar de la
> primera factura?
>
> **(c)** Si además cambia el importe (se rechazó por 30,00 y se quita un plato de 9,50), ¿puede una sola
> R4 "S" de 20,50, que sustituye 0,00, recoger los dos cambios, o debe ser una R1?

**Proposed interim treatment:** build it as tested (A2559), and (c) as an R4.

This records a question; no enquiry has been sent.

---

### Q74. The accountant's list after such a change of customer (added 2026-12-28)

**Why we ask.** After Q73's R4 "S", the list for the accountant keeps 42.00 beside the wrong number and
0.00 beside the right one. The total is right.

> Tras la rectificativa de la pregunta Q73, el listado para la asesoría conserva 42,00 junto al NIF
> incorrecto y 0,00 junto al correcto. El total es correcto. ¿Puede quedarse así?

**Proposed interim treatment:** leave the list as it is.

This records a question; no enquiry has been sent.

### Q75. A cent between base and VAT in the accountant's list, at 4% (added 2027-01-01)

**Why we ask.** The accountant's workbook lists refunds that have no corrective invoice, and splits each
into base and VAT. It rounds the VAT and takes the base as what is left. Invoices do the opposite: they
round the base and take the VAT as what is left. At 4% the two can differ by a cent. Run on
2027-01-01 with the product's own functions: 10.53 at 4% gives 10.12 + 0.41 in the workbook and
10.13 + 0.40 on an invoice. It happened for 200 of the amounts from 0.01 to 52.00, and for none at 10% or
21%. The total is always right.

> El libro para la asesoría recoge las devoluciones sin factura rectificativa y separa cada una en base y
> cuota. Redondea la cuota y obtiene la base por diferencia; en las facturas se redondea la base y la
> cuota se obtiene por diferencia. Al 4 % puede haber un céntimo de diferencia: 10,53 € son
> 10,12 + 0,41 en el libro y 10,13 + 0,40 en una factura. El total siempre coincide. ¿Es aceptable, o
> debe el libro redondear igual que las facturas?

**Proposed interim treatment:** leave the workbook as it is.

This records a question; no enquiry has been sent.

---

### Sources checked for the 2026-10-04 revision

The recovery-pack and allocation procedures are product proposals. The following external
claims were checked in primary sources; live-service acceptance remains a separate experiment.

| Source | Source wording | What it establishes here |
| --- | --- | --- |
| [AEAT service specification v1.0.3, §9.2.3, p. 71](https://sede.agenciatributaria.gob.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Veri-Factu_Descripcion_SWeb.pdf#page=71) | “por haber sido rechazado el registro de alta” | Q40(c): cancellation without a prior registered original is documented, provided cancellation is appropriate; original rejection alone does not decide the remedy. |
| [AEAT developer FAQ v1.3, §17, pp. 35–37](https://sede.agenciatributaria.gob.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/FAQs-Desarrolladores.pdf#page=35) | “La operativa descrita debería ofrecerla el SIF” | Q37: the product design needs a corrective workflow. Which remedy fits each scenario remains the question. |
| [W41s-1 saved protocol evidence](../superpowers/specs/2026-10-05-aeat-protocol-evidence.json), checked 2026-10-05; [dated receipt, §7.1](../superpowers/specs/2026-10-04-fiscal-prevention-and-offline-recovery-design.md#71-protocol-receipt-2026-10-05-w41s-1) | `EstadoRegistro: "Correcto"`, `EstadoRegistro: "Incorrecto"`, codes `1161` and `3000` | Synthetic AEAT preproduction observations beside Q33–Q41. Parsed projections, not raw SOAP bytes; no stored duplicate fingerprint, targeted `SistemaInformatico` lookup, old-chain continuation or fencing. Legal answers remain open. |

---

## Notes for the conversation

- **W41s revision, 2026-10-04:** send the current Q5(f), Q33–Q41 with their shared offline-recovery
  context. Q38 assumes independent evidence of one sale; Q40(c) no longer asks the adviser to
  determine whether the API can cancel an absent original. Test-service results can establish
  protocol behaviour, not the legal remedy. Refresh the standalone copies before sending.
- **Scope of the historical “nothing blocks the build” note below:** it is not approval to treat
  these new remedies as settled. The revised W41s design is owner-approved; its implementation
  plan awaits review. D2 and D5 retain their stated verification conditions.

- **Send first, 2026-09-30: Q27, Q28 and Q29** (the backlog's "send now"). They are about table
  service, which is being built now. A table that leaves without paying (service plan Task 17) is
  built on the owner's decision without the asesor (2026-10-01: issue the full simplified invoice
  when the table leaves; see Q28). Q29 and most of Q27 describe features that are already built,
  so an answer against them may mean changing shipped behaviour. **Q31** should be answered before the correction screen is designed.
- **Nothing here blocks the build any more.** As of 2026-07-27 this document is a list of things
  worth confirming, not things worth waiting for. If an asesor engagement slips, build anyway.
  *(2026-09-30: one exception above. Task 17 waits on Q28 by the owner's choice. 2026-10-01: no
  longer — the owner decided Q28 without the asesor, and Task 17 is built on that decision.)*
- **Q1 and Q2 are now moot / non-load-bearing** under server-as-SIF (#33) — the server is the SIF,
  so a till need not be one (Q1) and the SIF files its own records (Q2). They were demoted on
  inference before; the architecture change retires them outright. Don't lead with them any more.
- **Q3, Q4, Q8, Q9(b), Q10, Q13 and Q15 are answered** — do not ask them. *(2026-10-18: except
  Q13(d), added open; ask it.)* Q4 is settled on AEAT's own text; Q13 (propinas) and Q15's core
  (short payment) are closed on primary source and moved to
  [verifactu-findings.md](verifactu-findings.md) §§11–12. Asking any of these invites a confident
  wrong answer to a question we no longer have.
- **Q9(a) is the standing consulta candidate**, and it is a lawyer's question. RD-ley 15/2025 moved
  the obligation to January 2027, so a 3–6 month consulta fits comfortably — file it rather than
  building on an opinion.
- *(2026-11-25: reopened, see its banner; send it. 2026-09-30: out of date, Q16 having been closed on
  2026-09-05 by an owner decision that cloud instances are hosted in Spain.)* **Q16 is the live
  architecture question**, and only if a cloud-primary or standalone topology is on
  the table. It absorbs the retired **Q11/Q12** (certificate custody in a hosted deployment): under
  the default architecture (client's own local server is the SIF) that custody question does not
  arise; it re-emerges only when the SIF runs in a cloud we operate, which is what Q16 asks. **The
  2026-08-26 banner sharpens this:** the distribution design (#86) made cloud-primary a *planned*
  mode, so Q16 now gates the roadmap — though the preproduction cloud *trial* on-ramp does not need
  it.
- **Q17 and Q18 are the two fiscal-filing confirmations** (F3 *canje*; *modelo 303* IVA soportado) —
  both built, neither blocking, but each has one point to settle **before the first live filing**: the
  foreign-recipient `IDType` shape (Q17a) and the prorrata base treatment (Q18a). These are ordinary
  asesor-fiscal territory, unlike the SIF-architecture questions — a filer will answer them readily.
- **Q20 asks about the product label No tax (0%).** The implementation deliberately reuses the
  existing zero-rate `S1` treatment. Confirm which real venue products, if any, fit that treatment and
  whether the operator-facing label risks being confused with a non-subject `N1`/`N2` operation.
- **Do not open with "can I use multiple series".** It is settled, it is boring, and it
  invites a confident answer to a question we did not need to ask. The series is not the
  mechanism — the SIF is.
- **Push for the reasoning, not just the verdict.** Where the answer rests on FAQ
  interpretation rather than regulation, we need to know that, because it changes how much
  weight the design can put on it.
- **Ask what they would put in writing.** A view they will not commit to in an email is a
  view we should not build an architecture on.
