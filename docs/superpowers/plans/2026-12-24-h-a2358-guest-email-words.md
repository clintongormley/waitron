# A2358 · Let a restaurant write its two collection emails

## Reuse search

- `rg 'headerSubtitle|footerMessage|optionalTextFields' apps/dashboard/src packages/shared/src` found department receipt subtitles and footers. Reuse `resolveReceiptText(map, tag, tag)` (`receipt-text.ts:49–60`) for exact-language blanks and `widgets/form-fields.ts:187` for editing. Leave printed wording alone.
- `rg 'collection_ready|orderUrl|renderEmail' apps/server/src packages/ui-core/src` traced confirmation to a receipt with a private link (`invoice-mail.ts:87–119,145–166`) and Ready to `collection-ready-mail.ts:125–168`. Keep both jobs. `mail-sender.ts:498–532` sends rendered mail locally or structured data to Cloud.
- Cloud `60d7124f0` rebuilds both (`relay-paid-templates.ts:53,96`). Extend the allowed fields in `relay-payload.ts:250,315,374`. Keep host and link checks (`relay-messages.ts:113`, `relay-smtp.ts:21–33`, `relay-ses-smtp.ts:28`).

## Proposed drawing · H queue 42–45, 24 Dec 09:53

- **Current design** · [Guest drawings](../../../DESIGN.md#guest-box-and-form-pages) `receipt-light/dark`, `copy-light/dark` and [Emails](../../../DESIGN.md#emails) including Ready, approved 24 Dec 2026. [Field spec §§2–4](../specs/2026-11-29-field-look-design.md#2-decisions-owner-2026-11-29), `1-underlines` b and `2-fill-variants` 3, approved 29 Nov. Start from System → Email as built.
- **Pieces used** · `email-settings-panel.ts`, `daily-report-mail-form.ts` for loading, retry and save. `ui/src/{components/wt-combobox,leave-controller}.ts` for choice and drafts. `ui-core/src/components/wt-{input,textarea,button,form-actions}.ts` for fields, errors and actions.

In System → Email, choose Order ready or Collection receipt. Use `optionalTextFields` with a single line and Waitron’s localised hint for Ready, an empty textarea without a hint for receipts. Use shared buttons to insert details at the cursor. See Lane H’s `receipts/a2358/drawings-2/index.html`.

Watcher revisions, 24 Dec 21:59 and 22:02. Wait for Lane P and the owner’s picture choice before building. Run named checks failing first, then passing. Allow three hours per PR. Show Lane P both themes at phone and desktop widths.

## Cloud · Accept finished text first

Expect 60 product and 65 test lines. Use the renderer release Lane E adopts for A2357. No new release or grant.

- [ ] Accept one optional finished string for the two collection emails. Check length, control characters and web addresses. Leave substitution and language selection to the box. Use Ready text as subject, heading and first plain line, receipt text as `body`. Keep existing defaults when absent.
- [ ] **Two guest emails** checks signed requests through delivery to Mailpit, both formats, one verified receipt button and unchanged PDF. **Invalid text** checks refusals at the payload boundary. No live mail.

```
Land-check:
product: 40-80
tests: 45-85
files:
- packages/registration/src/relay-payload.ts
- packages/registration/src/relay-paid-templates.ts
- packages/registration/test/billing-allowance-relay.test.ts
- packages/registration/test/relay-staff-notices.test.ts
- packages/account-http/test/relay-paid-capture.test.ts
- docs/transactional-email-relay-contract.md
- docs/backlog.md
```

## Box · Edit and send through your mail server

Expect 500 product and 270 test lines. This can proceed while Cloud lands. If it grows, split Ready from receipts.

- [ ] Follow `email-settings-api.ts:115–155` for revision-checked GET/PUT `/management-api/email/settings/guest` (`system.manage`, outside Demo). Keep `guest_mail` separate from the server settings reset at line 225. Save one email across languages. Limit each message to 300 characters and each detail to one use. Reject web addresses, broken or unknown fields and Ready line breaks. Substitute once. Leave HTML escaping to `renderEmail`.
- [ ] Offer `{venue}` on both. Ready requires `{number}` for the order. Blank uses Waitron’s wording. Submit `menu.language` at `guest-basket.ts:888`. Use `contentLanguageCode` and fall back to the venue’s default content language for unsupported languages.
- [ ] For collection confirmation only, offer receipt `{number}` and formatted `{amount}`. Use receipt languages (`venue-locale.ts:102`). Blank sends no message. Keep subjects, titles, numbers, copy marks, totals, PDF, notices and contacts fixed. Waitron owns other receipts, invoices, corrections, codes, invitations, alerts and reports.
- [ ] **Edit and reopen** checks insertion, clearing and drafts. **Save two languages** checks permissions, stale saves and independent blanks. **Valencian 42** checks Catalan and Valencian selection and a French menu at a Spanish-default venue. **Receipt retry** checks recipient, escaping, PDF and the fixed action in both formats.

Design rule change: Ready uses the venue’s sentence as subject, heading and first plain line.
Design rule change: Collection receipts may include a message between the total and the fixed View order button.

<details><summary>Box files and size</summary>

```
Land-check:
product: 400-600
tests: 220-320
files:
- docs/superpowers/plans/2026-12-24-h-a2358-guest-email-words.md
- apps/dashboard/src/widgets/form-fields.ts
- apps/dashboard/src/screens/email-settings-panel.ts
- apps/dashboard/src/screens/email-settings-panel.test.ts
- apps/dashboard/src/widgets/guest-email-form.ts
- apps/dashboard/src/widgets/guest-email-form.test.ts
- apps/dashboard/src/widgets/guest-email-form.unsaved.test.ts
- apps/dashboard/src/api/email-theme-api.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/cloud-and-email.ts
- apps/dashboard/src/i18n/strings/email-gl.ts
- apps/customer-menu/src/guest-basket.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/server/src/email-settings-api.ts
- apps/server/src/email-settings-api.test.ts
- apps/server/src/guest-mail-settings.ts
- apps/server/src/collection-ready-mail.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/collection-send.test.ts
- apps/server/src/invoice-mail.ts
- apps/server/src/invoice-email.ts
- apps/server/src/invoice-email.test.ts
- apps/server/src/guide/*/email.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

</details>

## Box follow-up · Send the same text through Cloud

Expect 25 product and 40 test lines. Wait for both preceding changes.

- [ ] Send the finished string with paid collection requests. **Maximum message** sends a 300-character receipt through the real request builder (`cloud-email.ts:633–677`). Keep the oversized refusal. Check Ready and omitted blank text too.

```
Land-check:
product: 10-40
tests: 25-55
files:
- apps/server/src/cloud-email.ts
- apps/server/src/cloud-email.test.ts
- apps/server/src/mail-sender.ts
- apps/server/src/collection-ready-mail.ts
- apps/server/src/invoice-email.ts
- apps/server/src/invoice-mail.ts
```
