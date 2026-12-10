# A1949 Approval control implementation plan

Move Approval in the dashboard’s Adjustment reasons editor to the shared pick-one bar. This is Lane E’s single next cut within A1949. The other A1949 screens have their own cuts.

- **Owner, 8 Dec 14:37.** Chose “Adopt; leave out unusable (Recommended)” for the choosing-one rule. [DESIGN.md, Choosing one](../../../DESIGN.md#choosing-one)
- **Lane E watcher, 10 Dec 00:42.** Applied the bar to Approval, with the selected choice’s hint and fields underneath as in the kitchen-screen picker. Asked Lane P to see the Spanish label at 390 px and judge any wrap. At 07:47 the watcher requested one next cut.
- **Drawing.** Use `mockups/2026-12-02-tabs-and-switches/option-pickone-A.png`, the pick-one bar the owner chose on 2 Dec. [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) · [One-of-each, Round 10](../specs/2026-12-02-one-of-each-ui-design.md#round-10--tabs-switches-and-top-bars-a1811)

## Files and size

- `packages/adjustments/src/dashboard/reasons-screen.ts` (about 25–45 lines changed, around 237–249 and 1224–1297). Use the existing Kind bar and `apps/dashboard/src/widgets/device-profile-kitchen.ts` as examples.
- Tests (about 30–55 lines changed total). `packages/adjustments/src/dashboard/reasons-screen.test.ts` (helper at 223–229 and editor cases at 1157–1199 and 1472–1499), `packages/adjustments/src/dashboard/reasons-screen.a11y.test.ts` (227–234), and `packages/adjustments/src/dashboard/reasons-screen.unsaved.test.ts` (318–340).
- `apps/server/src/guide/en/table-service.md` and `apps/server/src/guide/es/table-service.md` (one or two lines per guide in the Approval paragraph).

## Build and check

Start after the Lane E watcher clears this plan.
- [ ] Capture the current editor for the picture review. Use the same desktop width and 390 px, light and dark, English and Spanish, and Always and Limits before and after the change.
- [ ] Add “switches Approval to Limits by keyboard without saving” in `reasons-screen.test.ts`. Open Add discount with the existing harness and fill Name, and check Save is enabled before testing Enter. Find `wt-segmented-control[name="approval"]` and its group named “When it needs approval.” Focus Always, press Right Arrow then Enter with `userEvent`, and check that Limits is selected, `maxPercent` and `maxAmount` appear, the group describes the existing Limits hint, and no create request is sent.
- [ ] Run `pnpm --filter @waitron/adjustments exec vitest run src/dashboard/reasons-screen.test.ts -t 'switches Approval to Limits by keyboard without saving'`. Expect failure at the missing shared Approval bar on the old editor.
- [ ] Replace the Approval radios in `reasons-screen.ts` with `wt-segmented-control`, using `name="approval"`, the existing label and choices, `.value` from the draft, `.disabled` from `this.busy`, and `.hint` from the selected choice. Stop `wt-change` propagation and pass `always` or `limits` to the existing `#edit` with the current editor. Keep the existing choice labels for measurement.
- [ ] Let the shared bar render the active hint. Show both existing `wt-price-input` fields with their `wt-help-tooltip`s under Limits. Keep the screen within its 1,500-line cap. Keep `wt-modal`, `wt-form-actions`, offer checkboxes, and the discount-only gate. Preserve loading, saving, validation, draft values and dirty checks, request payloads and permissions. Always still sends a null percentage and `"0"` amount.
- [ ] Repoint the three suites to the shared choice, including the direct `always`/`limits` selectors and `#approval-hint`. Keep the existing default, validation and payload assertions, the accessibility scan with Limits selected, and the unsaved checks for both directions and hidden values. Use the existing `chooseOption` helper to drive the bar.
- [ ] Rerun the focused command. Expect the named bar, keyboard switch, visible fields, current hint and no create request to pass. Then run `pnpm --filter @waitron/adjustments exec vitest run src/dashboard/reasons-screen.test.ts src/dashboard/reasons-screen.a11y.test.ts src/dashboard/reasons-screen.unsaved.test.ts src/dashboard/reasons-screen.save-state.test.ts` and confirm all four suites pass.
- [ ] In both guides, show where the reader can set either or both limits after choosing the existing Limits label. Read the rendered English and Spanish sections and run the content and link checks.

  `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`

  `pnpm exec vitest run scripts/guide-links.test.ts`

- [ ] Compare the before and after pictures across the same widths, modes, languages and choices. Send the Spanish 390 px picture and any wrapping label to Lane P for judgement. Record the `Design rule change:` in the PR and get Lane P picture review, then owner picture review, before landing. Keep pictures out of the commit.
