# C125 · Cloud email for invoices in Spain

## Reuse search

- `rg 'cloudEmailLocale|composeInvoiceEmail|staffNotice' apps/server/src` traced the request from `invoice-email.ts:105` through `cloud-email.ts:340` to `mail-sender.ts:498`. The shared helper selects English unless the code starts with `es`. Keep it and its other callers unchanged. The guest’s invoice language is independent of staff preferences in `mailPreference`.
- `packages/country-es/src/spain.ts:426–429` lists Spain’s invoice languages and Spanish default. Reuse them through `getCountryPack` in `packages/country-packs/src/registry.ts`. Catalonia already fixes the receipt default to Catalan at `spain.ts:160`.

## One Waitron pull request

The watcher assigned this check in `~/waitron-campaign-k/questions.md:597` on 22 December at 10:52.

- **Current design** stays the same. No screen, layout or wording changes.
- **Pieces used** are the existing Cloud invoice template and the box’s original PDF.

- [ ] **Red.** Extend the relay test at `apps/server/src/invoice-email.test.ts:193` as “requests %s from Cloud for a %s invoice”. Vary `document.invoiceLocale` on the Madrid example. Expect `staffNotice.locale` to be `es-ES` for Catalan `ca-ES`, Valencian `ca-ES-valencia`, Galician `gl-ES` and Basque `eu-ES`. Spanish `es-ES` and English `en-GB` should each keep their own code.
- [ ] Keep every existing assertion, including the identical PDF bytes, filename, expiry, duplicate and privacy checks. Share the PDF reader inside `attachmentText` to check the attachment’s date and duplicate labels against `receiptLabelsFor(invoiceLocale)`. Several languages share the same title.
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/invoice-email.test.ts`. Expect four failures showing `en-GB` instead of `es-ES` and both controls passing. If the mismatch does not reproduce, report the results and leave product code alone.
- [ ] **Green.** In `apps/server/src/invoice-email.ts`, change only how `composeInvoiceEmail` chooses `staffNotice.locale`. For a language in Spain’s `invoiceLocales`, pass the pack’s `defaultLocale` to `cloudEmailLocale`. Otherwise pass the original locale. Leave local email, PDF rendering, fiscal records and delivery untouched. Rerun the same command and check the passing count.
- [ ] Record the Spanish fallback and unchanged PDF language under C125 in `docs/backlog/languages.md`. Leave provider delivery unverified. The watcher or owner lands this fiscal file change.

## Separate Cloud follow-up

Separately, update Waitron Cloud’s `docs/backlog.md` and `docs/backlog/venue-email.md`. Cloud accepts only English and Spanish for these emails (`packages/registration/src/relay-payload.ts:323`). It still needs to accept the four regional codes and translate the subject, message, duplicate mark and privacy notice (`packages/registration/src/relay-paid-templates.ts:53–64`).

Estimate four files, none generated. Product +3–6/−1, tests +15–35/−3–20, docs +30–40.

```
Land-check:
product: 3-6
tests: 15-35
files:
- apps/server/src/invoice-email.ts
- apps/server/src/invoice-email.test.ts
- docs/backlog/languages.md
- docs/superpowers/plans/2026-12-22-k-c125-invoice-mail.md
```
