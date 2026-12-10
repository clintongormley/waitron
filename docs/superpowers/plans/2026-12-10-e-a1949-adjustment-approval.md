# A1949 Approval control implementation plan

Move Approval in the dashboard’s Adjustment reasons editor to the shared pick-one bar. This is Lane E’s single next cut within A1949. The other A1949 screens have their own cuts.

- **Owner, 8 Dec 14:37.** Chose “Adopt; leave out unusable (Recommended)” for the choosing-one rule. The background names Adjustment reasons in `~/waitron-campaign-shared/desk/done/20261208-1425-p-choosing-one-rule.md`. [DESIGN.md, Choosing one](../../../DESIGN.md#choosing-one)
- **Lane E watcher, 10 Dec 00:42, `questions.md`.** “Approval (Adjustment reasons): moves to the bar, as the owner's question named it, with each choice's hint and fields under the bar (as the kitchen-screen choice already does).” The watcher asked Lane P to judge any wrap in the Spanish picture at 390 px.
- **Current drawings.** Use `c4.png` and `c5.png` in `mockups/2026-11-29-cancellations-and-comps/` for the add and edit forms the owner approved on 29 Nov. The Approval part of those drawings moves to `option-pickone-A.png` in `mockups/2026-12-02-tabs-and-switches/`, the bar the owner chose on 2 Dec. [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) · [Cancellations and discounts, section 3](../specs/2026-11-29-cancellations-and-discounts-design.md) · [One-of-each, Round 10](../specs/2026-12-02-one-of-each-ui-design.md#round-10--tabs-switches-and-top-bars-a1811)

- **Pieces used.** The existing Kind choice shows how to use `packages/ui/src/components/wt-segmented-control.ts`. The limit fields and their help use `packages/ui/src/components/wt-price-input.ts` and `packages/ui/src/components/wt-help-tooltip.ts`. The editor and its buttons use `packages/ui/src/components/wt-modal.ts` and `packages/ui/src/components/wt-form-actions.ts`.

## Files and size

- `packages/adjustments/src/dashboard/reasons-screen.ts` (about 25–45 lines changed, around 237–249 and 1224–1297). Use the existing Kind bar and `apps/dashboard/src/widgets/device-profile-kitchen.ts` as examples.
- Tests (about 30–55 lines changed total). `packages/adjustments/src/dashboard/reasons-screen.test.ts` (helper at 223–229 and editor cases at 1157–1199 and 1472–1499), `packages/adjustments/src/dashboard/reasons-screen.a11y.test.ts` (227–234), and `packages/adjustments/src/dashboard/reasons-screen.unsaved.test.ts` (318–340).
- `apps/server/src/guide/en/table-service.md` and `apps/server/src/guide/es/table-service.md` (one or two lines per guide in the Approval paragraph).

## Build and check

Start after the Lane E watcher clears this plan.
- [ ] Capture the current editor for the picture review. Use the same desktop width and 390 px, light and dark, English and Spanish, and Always and Limits before and after the change.
- [ ] Extend “starts a discount on Always” in `reasons-screen.test.ts`. Check the bar’s accessible group label and Always hint. Choose Limits through `chooseOption` and check its hint and both fields. Choose Always again and keep the original save payload assertion.
- [ ] Run `pnpm --filter @waitron/adjustments exec vitest run src/dashboard/reasons-screen.test.ts -t 'starts a discount on Always'`. Expect failure at the missing shared Approval bar on the old editor.
- [ ] Replace the Approval radios in `reasons-screen.ts` with `wt-segmented-control`, using `name="approval"`, the existing label and choices, `.value` from the draft, `.disabled` from `this.busy`, and `.hint` from the selected choice. Stop `wt-change` propagation and pass `always` or `limits` to the existing `#edit` with the current editor. Keep the existing choice labels for measurement.
- [ ] Replace the Approval legend and separate hint markup with the bar’s label and active hint. Remove the radio-specific hint style and the limits indent. Show both existing `wt-price-input` fields with their `wt-help-tooltip`s under Limits. Keep the screen within its 1,500-line cap. Keep `wt-modal`, `wt-form-actions`, offer checkboxes, and the discount-only gate. Preserve loading, saving, validation, draft values and dirty checks, request payloads and permissions. Always still sends a null percentage and `"0"` amount.
- [ ] Repoint the three suites to the shared choice, including the direct `always`/`limits` selectors and `#approval-hint`. Keep the existing default, validation and payload assertions, the accessibility scan with Limits selected, and the unsaved checks for both directions and hidden values. Use the existing `chooseOption` helper to drive the bar.
- [ ] Rerun the focused command. Expect the named bar, visible fields, current hint and save payload to pass. Then run `pnpm --filter @waitron/adjustments exec vitest run src/dashboard/reasons-screen.test.ts src/dashboard/reasons-screen.a11y.test.ts src/dashboard/reasons-screen.unsaved.test.ts src/dashboard/reasons-screen.save-state.test.ts` and confirm all four suites pass.
- [ ] In both guides, show where the reader can set either or both limits after choosing the existing Limits label. Read the rendered English and Spanish sections and run the content and link checks.

  `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`

  `pnpm exec vitest run scripts/guide-links.test.ts`

- [ ] Compare the before and after pictures across the same widths, modes, languages and choices. Send the set to Lane P, highlighting the Spanish 390 px picture and any wrapping label. After Lane P’s review, show `c4` and `c5` beside the new pictures for the owner’s decision before landing. Keep pictures out of the commit.
- **PR design rule change.** In Cancellations and discounts, “When it needs approval” uses the shared pick-one bar with the selected hint and then its fields below. This is a named exception to DESIGN.md’s Choosing one rule for options that carry their own field. Lane P decides whether it becomes general. The change replaces the bold Approval legend, radios, indented fields and hint below the limits in `c4` and `c5`.
