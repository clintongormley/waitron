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
`venue.detail_changed` for stale drafts and keep the current receipt refusal codes. Remove receipt
fields from the Defaults read and write. Retire `GET /management-api/receipt-language`, its client,
`api/live-queries.ts` subscription, the old Content languages warning and route inventory entries.

**Show the choice.** Extend `screens/venue-languages-panel.ts` using `wt-combobox`,
`widgets/receipt-language.ts` and the existing draft and Save rules. Keep the stored language in the
picker even if the pack does not offer it. The card shows the stored language, the existing mismatch
notice and the till's copy choices. Hide Defaults when takeaway VAT does not apply. Where the area
fixes the language, show the fixed choice and its reason read-only. On a saved mismatch, stage the
correction on opening as today, with Save active, a preview and the existing discard prompt. Recommend
an Undo beside the staged correction, with a way to stage it again. That lets a manager save content
choices while an open order blocks the correction. Get the watcher's clearance for that control.
Put the live content warning and receipt-field refusal beside the field. Move the pure selection
rule to `@waitron/shared` for the till and draft; with no saved or staged content use the till's
receipt-language fallback. Leave the primary language out of the copies line. Translations, filing
and printing stay outside this slice.

**Prove the move.** Write failing cases first. In `venue-languages-api.test.ts`, check one revision for
both changes, a stale receipt value, and the existing permissions. Retarget the open-order suite's
route helper and cover both a content-only Save that works and a refused combined Save that keeps both
settings. Retarget the existing malformed and fixed-choice cases. Keep the selector tests for exact
locale matching. In `venue-languages-panel.test.ts` and its unsaved sibling, check one request, staged
effects and copies, the mismatch note, Undo, inline refusal and discard. Use a VAT draft for the
receipt-editor boundary tests. Run changed files and route and guide checks. Update EN/ES guides, the
design system, products and A1654 backlog. Compare frames 1–5 and 8 in both themes at 390 px. Two
Claude run-it reviews, Lane P's screen read and recorded owner screen approval precede landing.
Estimate 300–450 product and 200–300 test lines added or rewritten, plus the superseded controls.
