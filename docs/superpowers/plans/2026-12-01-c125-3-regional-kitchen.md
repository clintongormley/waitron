# Kitchen tickets in the regional languages (C125-3)

[Spec, stage 3](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan)

Cooks can read station paper in the venue’s main content language, including allergy and late-send warnings. Managers can see the same language before saving it in **Languages**. This slice covers kitchen paper and collection-number slips. Staff interface rollout and fiscal receipts are separate stages.

The watcher’s 30 November relays in Lane K `questions.md` record the owner’s “Suggest Spanish (Recommended)”, “Catalan+Valencian first (Recommended)” (19:28, `desk/done/20261130-1922-K-c125-rollout.md`) and “Ship on sourced wording” (22:29, `desk/done/20261130-2115-K-c125-language-reader.md`).

## 1. Resolve the kitchen language once

- Start with `apps/server/src/kitchen-language.test.ts` and `venue-languages-api.test.ts`. Make saved `ca`, `ca-ES-valencia`, `gl` and `eu` resolve to `ca-ES`, `ca-ES-valencia`, `gl-ES` and `eu-ES` for printing, and return the corresponding wording keys to the dashboard. Keep the missing-setting, unsupported-language, EN/ES and unchanged-saved-value cases.
- In `apps/server/src/kitchen-language.ts` and `venue-settings-api.ts`, use the kitchen catalogue keys with the existing `wordingLanguage` selector. For formatting, match the wording key against the installed country pack’s official locales, preserving the exact Valencian tag. Keep the English and Spanish formatting defaults. Feed the same keys to the draft preview in `apps/dashboard/src/screens/venue-languages-panel.ts`. Extend `venue-languages-panel.test.ts` to distinguish a Valencian draft from a Catalan draft and keep the unsupported-language fallback case. Check the existing print, reprint, change, move and collection-slip callers of the resolver.

## 2. Print and reprint the regional words

- In `apps/server/src/kitchen-language.boundaries.test.ts` extend the real send-and-reprint fixture for all four choices. Read the actual 58 mm printer bytes and check the regional headings, the recorded prep-station name, and a recorded allergy. Give staff, diner and prep-station names different values. In `kitchen-ticket.allergy.test.ts` check a regional clash, an older EN/ES-only block and different labels on otherwise identical lines. In `kitchen-ticket.paper.test.ts` check the agreed and unasked late-send marks with a real period name. Keep the complete EN/ES frames in `kitchen-ticket.language.test.ts`.
- Complete the typed catalogues in `apps/server/src/i18n/kitchen-{ticket,allergy,late-send}.ts`. Share Catalan for Valencian and override where the words differ. Check the allergen and ingredient subtypes against authoritative language sources and read the complete paper in context. Keep the current allergen words checked by the root English/Spanish parity guard.
- Extend `packages/shared/src/kitchen-notice-types.ts` with optional regional label entries and retain required EN/ES entries for the existing till display. In `apps/server/src/kitchen-allergy.ts` capture regional labels on new blocks and keep recorded avoidance labels when updating clashes. In `kitchen-ticket.ts` use captured labels and fill missing regional labels from the block’s recorded allergen codes. Include the displayed labels in paper grouping so a merge cannot drop a warning. Keep the current storage shape and leave past rows intact. Run the existing station and pass display tests with the expanded contract.

## Evidence and size

Run the named tests red first and green after each change. Save Lane P’s pictures of the actual ticket raster outside the checkout, including the 58 mm reprint and all four regional samples. Update the English and Spanish `kitchen-service.md` and `content-and-images.md` guides under `apps/server/src/guide/` and retire the kitchen entry in `docs/backlog/languages.md` while keeping C125’s remaining work in `docs/backlog.md`. Run `scripts/guide-links.test.ts`, `scripts/kitchen-allergy-words.test.ts` and the existing dashboard and till checks. Estimate 365 added product lines, mostly catalogues, and 165 added test lines. Use the normal branch review and CI before Lane K lands it.
