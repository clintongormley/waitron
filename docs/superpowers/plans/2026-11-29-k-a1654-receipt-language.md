# A1654 slice 1b · Receipt language in Venue settings

A manager can review and save the default receipt language with the main and offered languages in
one Languages window. Defaults keeps the takeaway VAT rate. This completes the card in
[design §§4.1–4.3](../specs/2026-11-28-languages-and-translations-design.md) and the
[cleared slice 1 split](2026-11-28-k-a1654-languages-and-translations.md#slice-1a-and-1b).

**Save once.** Extend `apps/server/src/venue-settings-api.ts` and the dashboard's `api/venue-api.ts`.
`GET /management-api/venue-languages` adds the stored receipt language, pack choices and fixed
rule from the existing receipt read. PUT accepts either or both `content` and `receiptLanguage`,
each with `expected` and `value`. Compare the changed fields with the stored settings inside the
existing `gated` transaction. Reuse `checkedContentLanguages`, receipt choice and fixed-language
checks, and the open-order count. Persist valid changes with one `saveVenueFields` call. Use
`venue.detail_changed` for stale drafts and keep the current receipt refusal codes. Remove the
receipt write from `/venue-defaults` and update its client. Move the legacy `/receipt-language`
read and the warning on the old Content languages page into Venue settings. Update
`api/live-queries.ts` and route callers and inventories. Keep the VAT save independent.

**Show what staff will get.** Extend `screens/venue-languages-panel.ts` and reuse `wt-combobox`,
`widgets/receipt-language.ts` and the existing draft and Save rules. The card names the stored
language. The window shows the area's fixed choice read-only with its chip. If it differs from the
stored choice, opening the window stages the correction, as Defaults does today. A manager can
inspect the change and cancel or save it. Put the live missing-content warning and any receipt-field
refusal by the field. Share the existing pure `offeredReceiptLanguages` calculation with the till's
server read in `venue-locale.ts` for the card and draft copy lists. Compare frames 1–5 and 8 in
both themes, including 390 px. Leave the Translations redesign and filing and printing paths for
their own work.

**Prove the move.** Write the failing cases first. In `venue-languages-api.test.ts`, check one revision
for a combined save, a stale receipt value and both settings left intact on refusal. Carry the
malformed, fixed and open-order cases over from the old route suites. Keep the existing content and
permission cases. The selector tests keep the till's exact locale matching. In
`venue-languages-panel.test.ts` and its unsaved sibling, cover one request, staged effects and copies,
inline refusal, and Cancel on a receipt-only or fixed-area correction. Retain the settings and
receipt editor boundary checks using their new owning card or a VAT draft. Run the changed files
and the route and guide checks. Update EN/ES guides, the design system, products and A1654 backlog.
Use two Claude run-it reviews for the shared write contract, then Lane P's screen read and the
owner's recorded screen approval. Estimate 300–450 added or rewritten product lines and 200–300
test lines, plus removal of the superseded Defaults controls and tests unique to them.
