# A2063 · Keep the device profile refusal readable

_15 December 2026 (A2037 part 1): `footer-message-as-line` and `foot-refusal.test.ts` are gone; `wt-dialog`'s footer always draws its message as the red line, and `profile-dialog.test.ts` keeps this plan's placement checks._

## Reuse search

- `rg -n 'profile-dialog|order_open' apps/till/src` led from `screens/till-device-settings.ts` to `widgets/profile-dialog.ts`. Keep its open-order check, translated message, chosen profile and actions. Its footer already passes the message to `wt-form-actions`.
- `rg -n 'footer-message-as-line|formMessageOf' apps/till/src packages/ui/src` found the Hardware window's `footer-message-as-line` in `widgets/equipment-dialog.ts`. Use that same `wt-dialog` option. Its footer renders the shared `formMessage`. Reuse `formMessageOf`, the profile fixture and the containment checks in `widgets/foot-refusal.test.ts`. The browser suite already loads the real floating drawing via `test/fresh-tab-setup.ts`.
- [A2037 part 1](https://github.com/clintongormley/waitron/pull/6054) also moves windows onto the shared line by removing the global floating override. The branch diff changes the shared dialog and deletes `foot-refusal.test.ts`. Check main again before writing the fix. If the shared change has landed, run the profile checks against it and keep only work still needed for A2063.

## Current design and pieces

- The device profile window has no separate approved drawing. Keep its layout from main and apply [Refusal line](../../../DESIGN.md#refusal-line) from [A2037, The rule](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule), frames `t-r4-pay-window-refused-line-*`, approved 13 December 2026. The earlier floating window frames are superseded. Until #6054 lands, use the same smaller red line as Hardware. Lane P checks this cut for readability and placement, and #6054 supplies the approved bold line and warning sign.
- Keep `packages/ui/src/components/wt-dialog.ts` for the title and window, `packages/ui/src/components/wt-combobox.ts` for the profile picker and its field errors, `packages/ui-core/src/components/wt-form-actions.ts` for the refusal and the button row, `packages/ui-core/src/components/wt-button.ts` for Cancel and Switch. Use the existing translations and theme tokens.

## Build and check

- [ ] In `apps/till/src/widgets/profile-dialog.test.ts`, use `formMessageOf` for `order_open` in English and Spanish at 390 × 844, 1024 × 768 and 1440 × 900. Assert the complete translated alert fits inside the dialog below the picker and above the actions, the picker can be pressed, and no floating refusal is visible. The placement check must fail on the old layout. Replace the two window-specific card-recovery box cases in `widgets/foot-refusal.test.ts` with a profile-suite check at their existing sizes (390 × 844, 844 × 390, 740 × 360 and 1024 × 768). Check the recovery refusal’s text and placement below the picker and above the actions. On the rebased branch, keep the current refusal without a recovery link and press Cancel in the placement cases.
- [ ] In `apps/till/src/widgets/profile-dialog.ts`, use `footer-message-as-line` on the existing dialog until #6054 removes the override. Handle the retired option and the deleted box test file if the branches meet at rebase. Staff who try to change a profile with an open order can read why and still use the picker and actions. Profile-specific field errors stay under the picker. Changes to switching rules, wording and other windows are outside this slice.
- [ ] Run `pnpm --filter @waitron/till exec vitest run src/widgets/profile-dialog src/widgets/foot-refusal.test.ts`. Capture and look at the open-order refusal in English and Spanish, light and dark, at both widths. Send the eight pictures to Lane P. Record the device profile window’s temporary opt-in in the PR description for lane N to remove in #6054. Finish and land after Lane P's pass and CI.

Expected size is one added product line and about 50–85 added test lines, with the old profile-specific floating cases removed.
