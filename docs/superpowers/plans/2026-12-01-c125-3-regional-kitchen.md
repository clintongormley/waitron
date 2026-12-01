# Kitchen tickets in the regional languages (C125-3)

[Spec, stage 3](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan)

Cooks can read station paper in the venue’s main content language, including allergy and late-send warnings. Managers can see the same language before saving it in **Languages**. This slice covers kitchen paper and collection-number slips. Staff interface rollout and fiscal receipts are separate stages.

The watcher’s 30 November relays in Lane K `questions.md` record the owner’s “Suggest Spanish (Recommended)”, “Catalan+Valencian first (Recommended)” (19:28, `desk/done/20261130-1922-K-c125-rollout.md`) and “Ship on sourced wording” (22:29, `desk/done/20261130-2115-K-c125-language-reader.md`). Claude reviewed the plan at `52f6ba7266`. The watcher cleared it on 1 December at 03:05 in Lane K `questions.md`.

## 1. Agree on the kitchen language

- Start with `apps/server/src/kitchen-language.test.ts` and `venue-languages-api.test.ts`. Make saved `ca`, `ca-ES-valencia`, `gl` and `eu` resolve to `ca-ES`, `ca-ES-valencia`, `gl-ES` and `eu-ES` in Spain. Cover regional aliases in the resolver. Keep the missing-setting, unsupported-language, EN/ES and unchanged-saved-value cases.
- In `apps/server/src/kitchen-language.ts` select wording with `wordingLanguage` and choose the matching official locale from the installed country pack. Keep exact Valencian and the `en-GB` and `es-ES` defaults. With regional wording and no pack match, format with that wording’s own tag. Trace send, reprint, change, move and collection-slip callers. Keep the current formatter checks in `kitchen-print.language.test.ts`.
- Return the wording key and available keys from `venue-settings-api.ts`. In `apps/dashboard/src/screens/venue-languages-panel.ts` compare the draft main language’s content code with the selected wording key. Extend `venue-languages-panel.test.ts` for Catalan and exact Valencian drafts and keep its unsupported-language case. Normal saves already use `ca`, `gl` and `eu` as main codes.

## 2. Print and reprint the regional words

- Extend the real send-and-reprint fixture in `apps/server/src/kitchen-language.boundaries.test.ts` for all four choices. Read the actual 58 mm printer bytes. Check regional headings, the recorded prep-station name and a recorded allergy. Give staff, diner and prep-station names different values. In `kitchen-ticket.allergy.test.ts` check the translated clash and preserve grouping when the printed warnings differ. In `kitchen-ticket.paper.test.ts` check both late-send marks with a real period name. Keep the EN/ES frames in `kitchen-ticket.language.test.ts`.
- Complete `apps/server/src/i18n/kitchen-{ticket,allergy,late-send}.ts`. Share Catalan for Valencian and override where the words differ. Replace the temporary Catalan entry in `i18n/kitchen-ticket.test.ts` with checks of the real catalogue and exact Valencian. Keep the EN/ES allergen table for the existing parity guard and use separate language tables for the regional names. Check allergen terms against ACSA, Generalitat Valenciana, Xunta and Basque Government or ELIKA sources. Check operational and allergy phrases against the EN/ES meaning, regional terminology and the full rendered tickets.
- In `apps/server/src/kitchen-ticket.ts` use the recorded allergen and clash codes to select regional names at print time. Preserve captured EN/ES labels and include the displayed warning in grouping. **Watcher, 1 December 03:05:** “Kitchen notice contract: put it off to stage 4.” The watcher specified that “the contract changes with the first screen that reads regional labels (apps/till/src/widgets/kitchen-allergy-block.ts)”.

## Evidence and size

See the new cases fail before editing product code. Extend `apps/server/src/kitchen-language.look.test.ts` and use `A964_LOOK_DIR` for Lane P’s pictures. Check the actual raster for clipped words or replacement glyphs on 58 mm paper, including the allergy heading, and save all four regional samples outside the checkout. Update both language copies of the `kitchen-service.md` and `content-and-images.md` guides and the regional languages backlog. Run the focused suites, `scripts/guide-links.test.ts` and `scripts/kitchen-allergy-words.test.ts`. Estimate 390 added product lines, mostly catalogues, and 180 added test lines. Use normal branch review and CI before Lane K lands it.
