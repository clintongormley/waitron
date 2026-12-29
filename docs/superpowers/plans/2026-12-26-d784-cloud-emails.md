# D784 — Cloud emails in English, Spanish, Catalan, Valencian and Galician

## Reuse search

`rg 'renderEmail|cloudEmailLocale|mailPreference'` in Waitron and `rg 'relayTemplate|relayBody|relayStaffNotice'` in Cloud, including D779 at `20d8401d7`. Reuse Waitron’s composers and translations through the existing private `@waitron-io/ui-core` package. Replace Cloud’s duplicate wording. Reuse any guest templates already extracted when the build starts. Leave D779’s permissions and delivery alone.

**Current design** — [DESIGN.md, Emails](../../../DESIGN.md#emails), approved 24 December 2026. A2357 receipt, copy, invitation and report drawings, plus the approved Ready, warning and staff notice examples. No new design.

**Pieces used** — `packages/ui-core/src/email.ts` draws the sender, heading, figure, rows, action and privacy notice. Reuse `packages/shared/src/{date-time,money-format}.ts`, `mail-time.ts`, receipt labels and guest-menu wording.

## PR 1 — Waitron, one source of words

After D779 lands, move only the text, formatting and layout for the kinds below into `ui-core/email` (estimate 1,250–1,800 lines moved, 250–400 new). Keep it browser-buildable. Both senders import it. Move only needed labels, never import country, fiscal or Node modules there. Keep database reads and PDF creation on the box. Complete missing Galician warnings, hours, attendance and privacy wording, and Valencian Ready for both senders. Lane P reviews the Galician and Valencian wording. Test the packed export against existing box examples in all five languages.

Include lane J’s English and Spanish sentence about bills missing from the daily report (D787). Take lane P’s Catalan, Valencian and Galician translations from the A2425 wording review.

Claude reviewed the draft. The watcher cleared the scope on 26 December 2026 at 01:52 CET (lane E, D784), added the daily report sentence at 04:41 and replaced only the PR 2 logo decision at 19:05.

Add one line to `docs/developers/shared-pieces.md` — “Navigation — Dashboard and Cloud each draw their own frame. A1795’s exception is permanent because a shared frame would be larger (D781, measured 26 December 2026).”

```text
Land-check:
product: 1500-2200
tests: 140-240
files:
- packages/ui-core/src/email*
- packages/ui-core/test/*email*
- scripts/release/prepare-ui.mjs
- packages/shared/src/i18n/guest-menu*
- packages/country-es/src/receipt-labels.ts
- packages/fiscal-verifactu/src/certificate-reminders*
- apps/server/src/*mail*
- apps/server/src/monthly-hours-reminder*
- apps/server/src/i18n/*
- docs/developers/*.md
```

## PR 2 — Cloud, render the 13 relay kinds

`invitation`, `password_reset` (including PIN recovery), `email_change`, `email_changed`, `security_change`, `role_membership_changed`, `box_alert` (all codes), `certificate_reminder`, `attendance_question`, `monthly_hours_reminder`, `daily_report`, `invoice` (receipts, corrections and copies), `collection_ready`.

Keep existing inputs (including Ready’s ca and gl). Accept en-GB, es-ES, ca-ES, ca-ES-valencia and gl-ES and use the selected tag for HTML lang. Accept a short plain-text greeting name and escape it when rendering. Accept invitation roles from a closed list. Have `relay-smtp.ts` compose from revalidated facts, Cloud’s sender and verified links. Preserve PDF checks. Keep D786’s checked logo and issuer on receipts, invoices, corrections and copies. Reject logo input for every other email. Refuse free text, subjects, bodies, HTML and arbitrary links from the box for all emails. Exclude Cloud’s own account mail and the box’s mail-server test.

**Limits agreed with the watcher on 27 December 2026** (lane E, 13:39, 13:55 and 14:32 CET). Use the plain built-in role name even when a custom role shares it. For password resets accept only the box’s verified Dashboard address, keeping the old wording when an older box sends no address. PIN recovery has no Dashboard link. Cloud code emails omit the venue’s privacy link because Cloud has no verified address for that page. The venue’s own mail keeps it.

For a cancelled collection order, accept one optional value with the invoice email containing the order number and refund amount (watcher, 27 December 2026 at 07:59 CET). Reuse #7464’s title and sentence above the corrective receipt. One Cloud test checks the wording and placement in all five languages.

**One line for the owner alongside the pictures** — “Cloud keeps the checked restaurant logo and issuer on receipts, invoices, corrections and copies. It accepts no logo from the box for other emails and no free text for any email.”

Test `relay-staff-notices`, `relay-paid-capture` and `relay-worker` against Mailpit for five-language parity, rejected inputs and unchanged attachments. Check the missing bills sentence in all five languages. Check that receipts, invoices, corrections and copies retain D786’s checked logo and issuer, that every other email rejects logo input and that all emails reject free text from the box.

```text
Land-check:
product: 130-260
tests: 200-350
files:
- packages/registration/src/relay-*
- packages/registration/test/relay-*
- packages/account-http/test/relay-*
- packages/registration/package.json
- packages/ui-smoke/*
- apps/portal/package.json
- pnpm-lock.yaml
- scripts/disposable-tests/private-packages.py
- deploy/disposable-tests/*
- docs/**/*.md
```

## PR 3 — Waitron, preserve the chosen language

**29 December 2026, 16:29 CET.** The watcher lifted the merge hold below. Before the Madrid Cloud takes emails from boxes it must be updated to c38938115 or later, email worker first.

Lane P passed the clock wording at `30f5b6cbda`. The rebase preserved that patch and kept the separate sign-in requirements and hours link from main.

The watcher added clock corrections with no person named on 27 December at 16:43 CET. Keep the till name when known. Cloud takes this wording with the next shared package release. At 18:53 the watcher cleared work on this branch while deployment waits. Keep it unmerged until Cloud runs 0ac849b05 and the new requests have been verified.

Only after the Cloud version that accepts cancellation details is deployed, send the order number and refund amount together with the invoice email. One box test checks that the outgoing request includes the value only for a cancelled collection order.

Release Cloud first. Verify that the deployed version accepts all five languages and the new facts before releasing the box change. Neither side exchanges a list of supported features. Send the greeting name and built-in roles for invitations and the box’s own Dashboard address for password resets. Send the local language for each message (including managers’ `localLanguage`). Remove the English/Spanish reductions, including invoices and monthly hours. Preserve Valencian before Ready’s four-language lookup. Test `cloud-email`, invoice, account, alert, report and reminder suites against the actual outgoing requests.

```text
Land-check:
product: 45-100
tests: 90-170
files:
- apps/server/src/*mail*
- apps/server/src/monthly-hours-reminder*
- apps/server/src/manager-email-recipients*
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/guide/*/email.md
- packages/ui-core/src/email/box-alert.ts
- packages/ui-core/src/email/i18n/box-emails*.ts
- docs/backlog.md
- docs/backlog/languages.md
- docs/superpowers/plans/2026-12-26-d784-cloud-emails.md
- apps/server/src/i18n/*
```

**Checks** — Failing tests first. Lane P compares local captures at 390 and 1280 pixels, light and dark, images blocked. Use a locally packed dependency for verification. Cloud needs the normal private package release before its dependency update can land. For each wording change compare the pinned package version and rendered examples against the box before release. Update the package description. Lane P updates DESIGN.md § Emails when Cloud matches. No publication, deployment or real email.
