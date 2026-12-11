# A1948: say when R/2 was not emailed because the address was refused or the Cloud allowance is used up

Status: landed (#5658, `9ecf9610ae`), with the review's fixes (2026-12-09) beyond §5: no automatic retry and no Send the email again after either cause, and the end line follows a queued email to its result. Follow-up to #5477 (landed `4cc6197fd4`). Fiscal lane: the owner lands it.
It changes the database's starting setup, so every venue is reset when it lands.
Since 2026-12-10 Send the email again is offered after a used-up allowance:
[plan](2026-12-09-a1948-send-again.md).
Since 2026-12-11 an ordinary send through Waitron Cloud records a refused address
(`recipient_refused`, Cloud D708) as `mail.address_refused`; a typed retry still records
`mail.relay_refused` (branch `fix/a1948-recipient-refused`).

## 1. Outcome

After **Change customer** files a corrective invoice (or a move's new invoice) whose email did not
go, the end line says the document was issued and one red line under it says why. #5477 gave most
causes their own sentence. Two causes still hide inside broader ones, and this change gives each its
own:

- **The mail server refused the address.** Today the line reads "The email could not be sent: the
  mail server refused it." and offers **Send R/2 again**, which can only fail the same way. After:

  > R/2 has been issued.
  > _(red)_ The email could not be sent: the mail server refused the address ana@exmple.com.

  Only **Print R/2** stays under it. There is no Send again.

- **The venue has used its Waitron Cloud email allowance.** Today it reads "Waitron Cloud did not
  accept it." with Send again. After:

  > _(red)_ The email could not be sent: this venue has used its email allowance in Waitron Cloud.

  Only **Print R/2** stays (decision 2): a resend meets the same refusal until the allowance is
  renewed, as the dashboard's own email screen already does
  (`apps/dashboard/src/screens/email-screen.ts:368` turns off its retry for a used-up allowance).

**What this covers, plainly.** The box can tell an address refusal apart only when it sends through
the venue's **own mail server** and that server refuses the address while the box is talking to it.
It cannot tell one apart when it sends through **Waitron Cloud**: Cloud answers a refused or blocked
address with the same "refused" it gives every other failure. That half needs a change in the Cloud
repository first: D708 in lane G (decision 1); lane L maps its reason later. An address the mail server accepts and bounces later is never seen by
the box, by either route.

## 2. Today, and how each cause can be detected

How #5477 records and words causes (read):

- The mail queue stores one code per email in `outgoing_mail.failure_code`, limited by the check
  `outgoing_mail_failure_ck` (`packages/db/src/schema/outgoing-mail.ts:88`, list at `:39-54`). The
  queue item cited `:96`; that line is a different check (`outgoing_mail_finished_ck`).
- `withEmailFailure` reads that code into the answer's `emailFailure` (`apps/server/src/unsent-email-cause.ts:26-35`).
- The till words each code through `EMAIL_FAILURES` (`apps/till/src/state/customer-change-words.ts:53-66`)
  and drops Send again for the codes in `SETTINGS_FAULTS` (`apps/till/src/customer-change-flow.ts:71-82`, `:167-170`).
- The mail queue does not retry an invoice email (`retryDelaysMs: []` in
  `apps/server/src/invoice-mail.ts`), but the invoice delivery does: `settleInvoiceEmail` queues a
  new attempt after each failed one, up to four (`RETRY_DELAYS_MS` in
  `apps/server/src/invoice-delivery.ts`). After review it skips that for the two new causes, which
  an unchanged resend meets again.

**A refused address, own mail server: detectable today, discarded.** `classifySmtpFailure` turns every
refusal it does not name into `email.test_refused` (`apps/server/src/smtp-failure.ts:53`). Run: a
fake mail server in a scratch folder answering `RCPT TO` (the step that names the recipient) five ways,
sent through `sendSmtpMessage` from `apps/server/src/smtp-send.ts` with `tsx`. Every case came back
`{"status":"rejected","reason":"email.test_refused","serverRefused":true}`, while nodemailer's error
carried `code: "EENVELOPE"`, `command: "RCPT TO"`, the reply number and the full reply text:

| Reply to `RCPT TO` | Means | New code |
| --- | --- | --- |
| `550 5.1.1 … User unknown` | no such mailbox | `mail.address_refused` |
| `553 5.1.3 Bad recipient address syntax` | address not allowed | `mail.address_refused` |
| `550 No such user here` (no extended code) | mailbox unavailable | `mail.address_refused` |
| `550 5.7.1 Relaying denied` | the server's policy, a settings fault | stays `email.test_refused` |
| `450 4.2.1 Mailbox busy` | temporary | stays `email.test_refused` |

The rule: a 5xx reply to `RCPT TO` whose extended code is `5.1.x`, or one with no extended code that
is 550 or 553 and whose reply text does not mention relaying (so `550 relay not permitted` stays
`email.test_refused` and never blames, or prints, the guest's address). A server that answers some
other policy refusal with a bare 550 would still be worded as a refused address; that is the price of
reading servers that send no extended code. The till already refuses a
badly formed address before sending (`apps/till/src/widgets/corrective-choice.ts:427`), so a refused
address here is a well-formed one the server rejected.

**A used-up allowance, Cloud: detectable today, discarded.** Cloud refuses the message when it is
submitted, with HTTP 429 and `{"error":"allowance_exhausted"}` (read, Cloud repository at `419cabfb3`:
`packages/registration/src/relay-grants.ts:377`, `packages/account-http/src/relay-messages.ts:40`,
body shape `packages/account-http/src/app.ts:177`). The box's ordinary send folds every listed refusal
into "refused" (`apps/server/src/cloud-email.ts:651-657`), which becomes `mail.relay_refused`
(`:452-456`, `:567`). Only the dashboard's typed retry keeps the code apart (`:537`).

**A refused address, Cloud: not detectable without a Cloud change.** Cloud's relay worker ends a
message for a blocked recipient, or one the mail provider refused, as `failed` with reason `refused`,
the same reason it uses for running out of attempts (read: `packages/registration/src/relay-worker.ts:206`,
`:209`, `:242`, `:260`). The box ignores the reason anyway (`apps/server/src/cloud-email.ts:665-666`).

## 3. Current design and pieces used

**Current design:** DESIGN.md's "Current drawings" has no frame for Change customer or its end line;
#5477 said the same, the nearest being `till/bf` 1, Find a bill's receipt (approved 26 Nov). So the
current design is **the screen as built on `main`** (`4cc6197fd4`). This change alters only the
words in the existing red line and which existing button shows, not how anything looks, so it needs
no new drawing.

**Pieces used:** the red line is `formMessage` (`packages/ui-core/src/components/wt-form-actions.ts:38`),
drawn at `apps/till/src/screens/till-receipt-screen.ts:189`, DESIGN.md's "Refusal line" pattern.
Send again and Print are `endLineResendControls` (`apps/till/src/widgets/end-line-resend.ts:32`). No
new piece.

## 4. The words

Each follows #5477's form, "The email could not be sent: …", says what failed and stops (lane rule 4).

| Code | English | Spanish |
| --- | --- | --- |
| `mail.address_refused` | The email could not be sent: the mail server refused the address {email}. | No se ha podido enviar el correo: el servidor de correo ha rechazado la dirección {email}. |
| same, when the box sends no address | The email could not be sent: the mail server refused the address. | No se ha podido enviar el correo: el servidor de correo ha rechazado la dirección. |
| `mail.relay_allowance_exhausted` | The email could not be sent: this venue has used its email allowance in Waitron Cloud. | No se ha podido enviar el correo: este local ha agotado su cupo de correos de Waitron Cloud. |

The allowance words reuse the dashboard's own sentence (`apps/dashboard/src/i18n/strings.ts:1755`,
`:7126`). `{email}` is the attempt's `invoiceRecipientEmail`, optional on the answer
(`apps/till/src/api/invoice-delivery-api.ts:85`).

## 5. Tasks

One PR, one implementer. Test first in each step: write the case, watch it fail, then change the code.

1. **Schema.** Add `mail.address_refused` and `mail.relay_allowance_exhausted` to
   `outgoingMailFailureCodes`, then run `pnpm --filter @waitron/server migration-baseline rebuild --set core`
   (`docs/developers/conventions-data.md`, "A schema change rebuilds the set's one starting
   migration"). It regenerates `packages/db/drizzle/0000_baseline.sql`, its snapshot and
   `scripts/migration-baseline-epoch.json`. Never hand-edit them.
2. **Own mail server.** In `apps/server/src/smtp-send.ts`, a rejected outcome gains
   `addressRefused: true` under §2's rule; `smtpMailOutcome` (`apps/server/src/mail-sender.ts:85-93`)
   stores `mail.address_refused` for it. `classifySmtpFailure` is left alone, so the setup and dashboard
   test emails keep their words; the `email.*` codes must stay equal to it
   (`apps/server/src/mail-sender.ts:121-127`), which is why the new code is `mail.*`. Cases: the
   five replies in §2's table plus `550 relay not permitted`, through a fake server, once, in
   `smtp-send`'s tests; `mail-sender` gets one case, an address refusal stored as
   `mail.address_refused` (which also proves the database check accepts the code).
3. **Cloud.** In `sendCloudMail`'s ordinary path, a 429 with `allowance_exhausted` returns
   `allowance_exhausted`; `sendCloudEmail` maps it to a rejection with `mail.relay_allowance_exhausted`.
   The dashboard's typed retry (`apps/server/src/paid-mail-retry.ts:120-124`) is left alone: a
   retried email's stored code is never read by Change customer (`customer-change.ts:284`, `:300`).
   Cases, once, at `cloud-email`: a 429 `allowance_exhausted` and a 429 `rate_limited` (the control,
   which stays `mail.relay_refused`).
4. **Answer.** Nothing to build: a stored code already passes through to the till's answer
   (`customer-change.test.ts:559`, `:569`).
5. **Till.** Add both codes to `EMAIL_FAILURES` with the §4 words, and both to the set that drops Send
   again, renamed for what it now holds (causes an unchanged resend meets again). Cases in
   `customer-change-words.test.ts` and `customer-change-flow.test.ts`, each code once unless R/2 and
   a move's new invoice answer differently; a deletion control removing each code from the set must fail its case.
6. **Pictures** of both red lines, English and Spanish, at 390 px, light, plus one dark, for lane P, in
   `~/waitron-campaign-l/receipts/a1948/` (never committed).

**Guards to run** after step 1: `scripts/starting-migrations.test.ts`, `scripts/schema-constraints.test.ts`,
`scripts/append-only-triggers.test.ts`, `scripts/behavioural-triggers.test.ts`,
`scripts/classification-complete.test.ts`, `scripts/two-file-foreign-keys.test.ts` and
`packages/fiscal-verifactu/src/inmutabilidad.test.ts`. `scripts/alert-codes.test.ts` does not apply (no
incident code) and nor does `scripts/errors-reachable.test.ts` (no error registry changes).

**Size:** small. About 6 product files, roughly 80 lines, and 5 test files, roughly 150 lines; the
regenerated starting-setup files (baseline SQL, snapshot, epoch) count as generated. The PR's first line says every venue is reset. Risk trigger: a
migration, so the full review applies. **Lands:** the owner.

Came in at about 860 added lines (about 200 product, about 600 tests), because of the review's fixes the watcher kept on 2026-12-09 14:35: the red line follows the email to its result, no automatic resend and no Send the email again after either cause.

## 6. Decisions

The watcher cleared the plan on 2026-12-09 at 11:21 with these answers:

1. **A refused address through Waitron Cloud:** build the own-mail-server half now. The Cloud half
   (the relay reporting a refused recipient with its own reason) is D708 in lane G; lane L maps that
   reason to `mail.address_refused` later. Nothing is built for it here.
2. **Send again after a used-up allowance:** none; Print stays, as the dashboard's own email screen
   does (`apps/dashboard/src/screens/email-screen.ts:368`).
3. **The address in the sentence:** named.
