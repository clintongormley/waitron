# C125 · Cloud email for invoices in Spain

## Reuse search

- `rg 'cloudEmailLocale|composeInvoiceEmail|staffNotice' apps/server/src` traced the request from `invoice-email.ts:105` through `cloud-email.ts:340` to `mail-sender.ts:498`. The shared helper selects English unless the code starts with `es`. Keep it and its other callers unchanged. The guest’s invoice language is independent of staff preferences in `mailPreference`.
- `packages/country-es/src/spain.ts:426–429` lists Spain’s invoice languages and Spanish default. Use the four regional codes from that list. Catalonia already fixes the receipt default to Catalan at `spain.ts:160`.

## One Waitron pull request

The watcher assigned this check in `~/waitron-campaign-k/questions.md:597` on 22 December at 10:52.

- **Current design** stays the same. No screen, layout or wording changes.
- **Pieces used** are the existing Cloud invoice template and the box’s original PDF.

- [ ] **Red.** Extend the relay test at `apps/server/src/invoice-email.test.ts:193` as “requests %s from Cloud for a %s invoice”. Vary `document.invoiceLocale` on the Madrid example. Expect `staffNotice.locale` to be `es-ES` for Catalan `ca-ES`, Valencian `ca-ES-valencia`, Galician `gl-ES` and Basque `eu-ES`. Spanish `es-ES` and English `en-GB` should each keep their own code.
- [ ] Keep every existing assertion, including the identical PDF bytes, filename, expiry, duplicate and privacy checks. Leave the existing PDF language tests and reader unchanged.
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/invoice-email.test.ts`. Expect four failures showing `en-GB` instead of `es-ES` and both controls passing. If the mismatch does not reproduce, report the results and leave product code alone.
- [ ] **Green.** In `apps/server/src/invoice-email.ts`, change only how `composeInvoiceEmail` chooses `staffNotice.locale`. Request `es-ES` for exactly the four regional codes above. Otherwise keep `cloudEmailLocale(locale)` so unrelated languages retain their fallback. Leave local email, PDF rendering, fiscal records and delivery untouched. Rerun the same command and check the passing count.
- [ ] Record the Spanish fallback and unchanged PDF language next to the staff fallback at lines 72–75 in `docs/backlog/languages.md`. Leave provider delivery unverified. The watcher or owner lands this fiscal file change.

## Separate Cloud follow-up

After reproducing the mismatch, Lane K will check for an existing entry and update Waitron Cloud’s `docs/backlog.md` and `docs/backlog/venue-email.md`. Cloud accepts only English and Spanish for these emails (`packages/registration/src/relay-payload.ts:323`). It still needs to accept the four regional codes and translate the subject, message, duplicate mark and privacy notice (`packages/registration/src/relay-paid-templates.ts:53–64`). Record in both repositories that the box must send the original regional code once Cloud accepts it and has the matching template.

Estimate four files, none generated. Product +1–4/−1, tests +10–30/−3–20, docs +30–40.

```
Land-check:
product: 1-4
tests: 10-30
files:
- apps/server/src/invoice-email.ts
- apps/server/src/invoice-email.test.ts
- docs/backlog/languages.md
- docs/superpowers/plans/2026-12-22-k-c125-invoice-mail.md
```
