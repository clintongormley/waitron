# C125-1 · Regional receipts

A venue can choose Valencian receipts in setup or Venue settings. Staff can choose Valencian for a
sale or a copy when the venue offers it. Follow the [C125 receipt evidence and stage 1](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan).

The owner chose “Suggest Spanish (Recommended)” and “Catalan+Valencian first (Recommended)” in the
30 November 19:28 picker, relayed verbatim in Lane K `questions.md` at 19:28 and recorded in the
watcher's completed decision `20261130-1922-K-c125-rollout.md`. Keep Spanish suggested in 03, 12 and
46, any saved Spanish setting and Catalonia’s fixed Catalan. The second answer governs the later
staff release.

1. **Receipt resources and choice.** In `packages/country-es/src/{receipt-labels,spain}.ts`, add
   exact `ca-ES-valencia` to the Spain choices after `ca-ES`, compose the Catalan labels with the
   three Valencian overrides and the Catalan samples with the two Valencian samples from the spec.
   Verify country and recipient labels through the existing `country-packs` readers. Apply the
   Basque cash-change word `Atzerakoak` from the Academy evidence in the spec. Keep `BIKOIZKARIA`
   while the adviser considers [Q68](../../compliance/asesor-questions.md#q68-the-duplicate-mark-on-a-basque-invoice-added-2026-11-30).
   As the watcher directed at 21:15, build with sourced wording. Collect Valencian samples and words,
   the email opening and the Basque 58 mm practice banner, with a checklist for the reader. Both
   readings can follow landing.
2. **Setup, settings and till.** Add the English and Spanish label to
   `apps/setup/src/receipt-languages.ts` and `i18n/strings/venue.ts`. Setup and review use that map.
   Dashboard and till use the installed pack’s display name. Reuse `receiptLanguageRules`, the
   setup-input and CLI validators, the Venue settings write and `offeredReceiptLanguages`. In
   `spain.test.ts` and `country-packs/src/registry.test.ts`, pin the province defaults, exact
   resources and unknown-locale Spanish fallback. Exercise the setup choice and recap in
   `venue-screen.test.ts` and `review-screen.test.ts`, the CLI selection in
   `provisioning/src/cli.test.ts`, the save and fixed-choice refusal in
   `server/src/venue-languages-api.test.ts`, and the Valencian label and exact selected value in the
   till’s `reprint-language-dialog.test.ts`. Update the existing exact-list assertions, including
   the department’s editable and retained languages in `department-receipt-languages.test.ts`. Add
   one action sentence to the EN/ES `content-and-images.md` guides.
3. **Sale, copies and documents.** In `server/src/receipt-language.test.ts`, a Catalan-default venue
   with Spanish and Catalan content omits Valencian. Enable Valencian, sell in Valencian and assert
   the stored wording tag, Catalan item name and ordered locale list. Reprint after removing
   Valencian and changing the live name. Compare the printed amounts and QR block on the same
   sale’s Catalan and Valencian copies, and assert the frozen name. Also sell at a Valencian-default
   venue with distinct Catalan and
   Valencian item names and assert the Valencian name prints. Reuse the existing preview, ticket,
   `invoice-layout.widths`, `payment-slip` and `tender-refund-receipt` tests for Valencian samples,
   simplified and full invoices, and both slips. Check the Basque change label with cash change at
   58 mm and review dates, widths and warnings in the renders. Share the Catalan opening in
   `i18n/invoice-email-message.ts`. Check a full Valencian invoice’s subject, opening, attached
   invoice and existing Spanish privacy paragraph in `invoice-email.test.ts`.

Observe each new check fail before changing behavior, then run the changed files and the existing
golden huella and `inmutabilidad` suites. Existing strings, locale settings and readers carry the
new choice, including the sale’s exact stored tag. There is no schema change, staff or kitchen
rollout, change to invoice data or QR wording, or rewrite of saved sales. Update `docs/backlog.md`
and `docs/backlog/languages.md` with what ships, including the default locale for item names and
the deferred email privacy translation. Estimate 55 added / 10
removed production lines and 240 added / 35 removed test lines. Use the full `finish-branch` review
and record the results for the owner's landing decision.
