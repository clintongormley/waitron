# A1654 slice 1b · Receipt language in Venue settings

A manager can review and save the default receipt language with the main and offered languages in
one Languages window. Defaults keeps the takeaway VAT rate where it applies. This completes the card
in [design §§4.1–4.3](../specs/2026-11-28-languages-and-translations-design.md) and the
[cleared slice 1 split](2026-11-28-k-a1654-languages-and-translations.md#slice-1a-and-1b).

**Save once.** Extend `apps/server/src/venue-settings-api.ts` and dashboard `api/venue-api.ts`.
`GET /management-api/venue-languages` adds the stored language, pack choices, fixed rule and copies
offered by `readOfferedReceiptLanguages`. PUT accepts a non-empty subset of `content` and
`receiptLanguage`, each with `expected` and `value`. Compare the supplied fields inside the existing
`gated` transaction. Reuse `checkedContentLanguages`, the receipt choice and fixed-language checks,
and the open-order count. Persist valid changes with one `saveVenueFields` call. Use
`venue.detail_changed` with field `receiptLanguage` for a stale receipt draft and keep the current
receipt refusal codes. An omitted part leaves that setting alone. Remove receipt
fields from the Defaults read and write. Retire `GET /management-api/receipt-language`, its client,
`api/live-queries.ts` subscription, the old Content languages warning and route inventory entries.

**Show the choice.** Extend `screens/venue-languages-panel.ts` using `wt-combobox`,
`widgets/receipt-language.ts` and the existing draft and Save rules. Keep the stored language in the
picker even if the pack does not offer it. Move the existing `receipts.language_stored` note to the
card, including for people with view-only access, and show the till's copy choices. Hide Defaults when takeaway VAT does not apply. Where the area
fixes the language, show the fixed choice and its reason read-only. On a saved mismatch, stage the
correction on opening as today, with Save active, a preview and the existing discard prompt. Reuse the
removed-row Undo button for the correction. After Undo, show the stored language read-only and offer
“Use {fixed language}” in English and Spanish to stage it again. The watcher cleared this on 29 November
at 11:10. A manager can save content choices while an open order blocks the correction.
Put the live content warning and receipt-field refusal beside the field. Move the pure selection
rule to `@waitron/shared` for the till and draft; with no saved or staged content use the till's
receipt-language fallback. Leave the primary language out of the copies line. Translations, filing
and printing stay outside this slice.

**Prove the move.** Write failing cases first. In `venue-languages-api.test.ts`, check one revision for
both changes, a stale receipt value, and the existing permissions. Retarget the open-order suite's
route helper and cover both a content-only Save that works and a refused combined Save that keeps both
settings. Move receipt cases from the Defaults route tests, including malformed and fixed choices,
and remove the old copies. Test exact copy-language matching once in the shared selector. Move the
Defaults panel receipt cases, including both stored-language note cases, to `venue-languages-panel`
tests. The panel tests cover one request, staged effects, the copy line changing with the draft, Undo,
inline refusal and discard. Use a VAT draft for the Defaults editor boundary. Run changed files and
route and guide checks. Update EN/ES guides, the design system, products and A1654 backlog. Compare
frames 1–5 and 8 and capture the opened mismatch, undone correction and open-orders refusal in
light and dark at 390 px. Two
Claude run-it reviews, Lane P's screen read and recorded owner screen approval precede landing.
Estimate 300–450 product and 200–300 test lines added or rewritten, plus the superseded controls.
