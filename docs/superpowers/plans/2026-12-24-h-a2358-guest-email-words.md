# A2358 · Let a restaurant write its two collection emails

## Reuse search

- `rg 'headerSubtitle|footerMessage|optionalTextFields' apps/dashboard/src packages/shared/src` found department receipt subtitles and footers. Reuse `resolveReceiptText(map, tag, tag)` (`receipt-text.ts:49–60`) for exact-language blanks and `widgets/form-fields.ts:187` for editing. Leave printed wording alone.
- `rg 'collection_ready|orderUrl|renderEmail' apps/server/src packages/ui-core/src` traced confirmation to a receipt with a private link (`invoice-mail.ts:87–119,145–166`) and Ready to `collection-ready-mail.ts:125–168`. Keep both jobs. `mail-sender.ts:498–532` sends rendered mail locally or structured data to Cloud.
- Cloud `60d7124f0` rebuilds both (`relay-paid-templates.ts:53,96`). Extend the allowed fields in `relay-payload.ts:250,315,374`. Keep host and link checks (`relay-messages.ts:113`, `relay-smtp.ts:21–33`, `relay-ses-smtp.ts:28`).

## Proposed drawing · H queue 42–45, 24 Dec 09:53

- **Current design** · [Guest drawings](../../../DESIGN.md#guest-box-and-form-pages) `receipt-light/dark`, `copy-light/dark` and [Emails](../../../DESIGN.md#emails) including Ready, approved 24 Dec 2026. [Field spec §§2–4](../specs/2026-11-29-field-look-design.md#2-decisions-owner-2026-11-29), `1-underlines` b and `2-fill-variants` 3, approved 29 Nov. Start from System → Email as built.
- **Pieces used** · `email-settings-panel.ts`, `daily-report-mail-form.ts` for loading, retry and save. `ui/src/{components/wt-combobox,leave-controller}.ts` for choice and drafts. `ui-core/src/components/wt-{input,textarea,button,form-actions}.ts` for fields, errors and actions.

Use `optionalTextFields` in the form, with its textarea option for the receipt and a function giving each language its own Waitron hint. Never save hints. Use the shared buttons for insertion here because the receipt fields lack an insert action.

In System → Email, choose Order ready or Collection receipt. Insert the order number or venue name beside each language. On receipts, Number means the receipt number and you can also insert Total and Order link. The blank receipt field shows `{link}`, the only variable part of the default message. The review gallery is in Lane H’s local `receipts/a2358/drawings/index.html`.

**Wait for the owner’s drawing choice and watcher clearance after plan review.** Each slice targets one PR within three hours. Run named checks failing first, then passing. Show lane P both themes at 390 px and desktop.

## Box · Edit and send through your mail server

Expect 750 product lines and 365 test lines. If it grows, ask to split by email. Ship editing and sending Order ready first, then add Collection receipt with its movable link and unchanged PDF.

- [ ] Follow `email-settings-api.ts:115–155` for revision-checked GET/PUT `/management-api/email/settings/guest` (`system.manage`, outside Demo). Keep `guest_mail` separate because removing the server resets `mail` (line 225). Insert at cursor. Save one email across languages. Show Waitron’s wording in blank fields and use it on send.
- [ ] Ready’s single line becomes subject, heading and first plain line. Require `{number}` once. Offer all content languages. Submit `menu.language` at `guest-basket.ts:888` to retain the choice before `guestMenuWords` fallback (`customer-menu-page.ts:719`).
- [ ] Only the collection confirmation gets a message below the total. Show its own receipt languages (`venue-locale.ts:102`). Offer document `{number}`, formatted `{amount}` and, on both emails, sender `{venue}`. Require one standalone `{link}` for the collection button. Only render that line with verified access. Keep the remaining words if the link expires. Keep document subjects, titles, numbers, copy marks, totals, PDF, notices and contacts fixed. Waitron owns ordinary receipts, invoices, corrections, codes, invitations, alerts and reports.
- [ ] Share validation and rendering via `ui-core/email`. Reject unknown or broken placeholders, URLs, markup and subject line breaks. Substitute once, escape HTML and preserve plain text order. Normalise Ready selection with `contentLanguageCode`. Test Catalan and Valencian separately and together in each direction. Select receipt words before Cloud’s locale fallback (`invoice-email.ts:142`). Mark the custom text with its language even when fixed labels fall back.
- [ ] For paid Cloud show “Cloud uses Waitron’s wording” while the grant lacks `guestWords`. Send `facts.words` (template and language) under that grant. Before enabling edits prove the largest supported signed request fits 4,096 bytes including JSON escaping (`cloud-email.ts:633–677`). Cap saved text to that headroom, at most 512 UTF-8 bytes. If no useful space remains, return to the watcher. Test the boundary and keep the existing oversized refusal. Never retry by stripping words.
- [ ] **Edit and reopen** (browser) checks insertion, clearing and unsaved edits. **Save two languages** (API) checks permissions, stale saves and independent blanks. **Valencian 42** checks checkout language, receipt selection (`collection-order.ts:22`) and Ready delivery. **Receipt retry** checks recipient and expiry. **Copy** compares PDF bytes and notice. **Old grant** checks unchanged requests. **Move button** checks escaping and both formats in the renderer.

<details><summary>Box files and size</summary>

```
Land-check:
product: 600-900
tests: 280-450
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
- apps/server/src/cloud-email.ts
- apps/server/src/cloud-email.test.ts
- apps/server/src/guide/*/email.md
- packages/ui-core/src/email.ts
- packages/ui-core/src/email.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

</details>

## Cloud · Receive the same words through paid email

Expect 120 product lines and 65 test lines. If it grows, split acceptance and delivery from enabling the grant. Keep Waitron’s wording until both emails work.

- [ ] After A2357 and the box slice, pin the published renderer in all three consumers. Advertise `guestWords` with paid collection mail (`relay-grants.ts:72`). Accept optional words only for collection confirmation and Ready. Fill from checked facts. Test that removing an unverified link removes only its line.
- [ ] **Paid grant only** checks discovery. **Reject forged link** checks validation. **Two guest emails** follows signed requests through the worker to Mailpit. Check the venue’s words in both formats, subject, one verified link and unchanged PDF. Blank cases retain each sender’s A2357 defaults. No live mail.

<details><summary>Cloud files and size</summary>

```
Land-check:
product: 80-160
tests: 90-180
files:
- packages/registration/src/relay-grants.ts
- packages/registration/src/relay-payload.ts
- packages/registration/src/relay-paid-templates.ts
- packages/registration/test/installations.test.ts
- packages/registration/test/billing-allowance-relay.test.ts
- packages/registration/test/relay-staff-notices.test.ts
- packages/account-http/test/relay-paid-capture.test.ts
- packages/registration/package.json
- packages/ui-smoke/package.json
- packages/ui-smoke/test.mjs
- apps/portal/package.json
- pnpm-lock.yaml
- docs/shared-ui-release.md
- docs/transactional-email-relay-contract.md
- docs/backlog.md
```

</details>
