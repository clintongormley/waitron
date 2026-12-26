# D784 — Cloud emails in English, Spanish, Catalan, Valencian and Galician

## Reuse search

`rg 'renderEmail|cloudEmailLocale|mailPreference'` in Waitron and `rg 'relayTemplate|relayBody|relayStaffNotice'` in Cloud, including D779 at `20d8401d7`. Reuse Waitron’s composers and translations through the existing private `@waitron-io/ui-core` package. Replace Cloud’s duplicate wording. Reuse any guest templates already extracted when the build starts. Leave D779’s permissions and delivery alone.

**Current design** — [DESIGN.md, Emails](../../../DESIGN.md#emails), approved 24 December 2026. A2357 receipt, copy, invitation and report drawings, plus the approved Ready, warning and staff notice examples. No new design.

**Pieces used** — `packages/ui-core/src/email.ts` draws the sender, heading, figure, rows, action and privacy notice. Reuse `packages/shared/src/{date-time,money-format}.ts`, `mail-time.ts`, receipt labels and guest-menu wording.

## PR 1 — Waitron, one source of words

After D779 lands, extract the pure message composers and catalogues into a server-usable `ui-core/email` export. Both senders use them. Keep database reads and PDF creation on the box. Complete missing Galician warnings, hours, attendance and privacy wording, and Valencian Ready. Test the packed export against existing box examples in all five languages.

Add one line to `docs/developers/shared-pieces.md` — “Navigation — Dashboard and Cloud each draw their own frame. A1795’s exception is permanent because a shared frame would be larger (D781, measured 26 December 2026).”

```text
Land-check:
product: 1500-2200
tests: 140-240
files:
- packages/ui-core/**
- packages/shared/src/**
- packages/country-es/src/receipt-labels.ts
- packages/fiscal-verifactu/src/certificate-reminders*
- apps/server/src/*mail*
- apps/server/src/monthly-hours-reminder*
- apps/server/src/i18n/*
- docs/developers/*.md
```

## PR 2 — Cloud, render the 13 relay kinds

`invitation`, `password_reset` (including PIN recovery), `email_change`, `email_changed`, `security_change`, `role_membership_changed`, `box_alert` (all codes), `certificate_reminder`, `attendance_question`, `monthly_hours_reminder`, `daily_report`, `invoice` (receipts, corrections and copies), `collection_ready`.

Extend `relay-payload.ts`’s language list. Have `relay-smtp.ts` compose from revalidated facts, Cloud’s sender and verified links. Preserve PDF checks. Refuse supplied subjects, bodies, HTML and arbitrary links. Omit unavailable logos, invitation roles and account privacy links. Exclude Cloud’s own account mail and the box’s mail-server test.

Test `relay-staff-notices`, `relay-paid-capture` and `relay-worker` against Mailpit for five-language parity, rejected inputs and unchanged attachments.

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

Once Cloud accepts all five, send the local language for each message (including managers’ `localLanguage`). Remove the English/Spanish reductions, including invoices and monthly hours. Preserve Valencian before Ready’s four-language lookup. Test `cloud-email`, invoice, account, alert, report and reminder suites against the actual outgoing requests.

```text
Land-check:
product: 45-100
tests: 90-170
files:
- apps/server/src/*mail*
- apps/server/src/monthly-hours-reminder*
- apps/server/src/manager-email-recipients*
- apps/server/src/i18n/*
```

**Checks** — Failing tests first. Lane P compares local captures at 390 and 1280 pixels, light and dark, images blocked. Use a locally packed dependency for verification. Cloud needs the normal private package release before its dependency update can land. No publication, deployment or real email.