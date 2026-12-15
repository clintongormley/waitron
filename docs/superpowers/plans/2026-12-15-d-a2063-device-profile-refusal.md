# A2063 · Keep the device profile refusal readable

## Reuse search

- `rg -n 'profile-dialog|order_open' apps/till/src` led from `screens/till-device-settings.ts` to `widgets/profile-dialog.ts`. Keep its open-order check, translated message, chosen profile and actions. Its footer already passes the message to `wt-form-actions`.
- `rg -n 'footer-message-as-line|formMessageOf' apps/till/src packages/ui/src` found the Hardware window's `footer-message-as-line` in `widgets/equipment-dialog.ts`. Use that same `wt-dialog` option. Its footer renders the shared `formMessage`. Reuse `formMessageOf`, the profile tests' fixture and the geometry checks in `widgets/foot-refusal.test.ts`.
- [A2037 part 1](https://github.com/clintongormley/waitron/pull/6054) also moves windows onto the shared line by removing the global floating override. The branch diff changes the shared dialog and deletes `foot-refusal.test.ts`. Check main again before writing the fix. If the shared change has landed, run the profile checks against it and keep only work still needed for A2063.

## Current design and pieces

- The device profile window has no separate approved drawing. Keep its layout from main and apply [Refusal line](../../../DESIGN.md#refusal-line) from [A2037, The rule](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule), frames `t-r4-pay-window-refused-line-*`, approved 13 December 2026. The earlier floating window frames are superseded in DESIGN.md's Current drawings.
- Keep `packages/ui/src/components/wt-dialog.ts` for the title and window, `packages/ui/src/components/wt-combobox.ts` for the profile picker and its field errors, `packages/ui-core/src/components/wt-form-actions.ts` for the refusal and the button row, `packages/ui-core/src/components/wt-button.ts` for Cancel and Switch, and `apps/till/src/widgets/recovery-refusal.ts` for the existing card recovery link. Use the existing translations and theme tokens.

## Build and check

- [ ] In `apps/till/src/widgets/profile-dialog.test.ts`, mount with the till's real floating-refusal drawing loaded. For `order_open`, check the whole translated alert sits inside the native dialog between the visible picker and the action row. Exercise 390 × 844 and 1440 × 900. With the old layout, the alert-placement check must fail. Move the two profile card-recovery layout cases out of `widgets/foot-refusal.test.ts` into the profile suite, keeping its link, title and containment assertions on the footer line.
- [ ] In `apps/till/src/widgets/profile-dialog.ts`, use `footer-message-as-line` on the existing dialog. Staff who try to change a profile with an open order can read why and still use the picker and actions. Profile-specific field errors and the card recovery link stay in their existing slots. Changes to switching rules, wording and other windows are outside this slice.
- [ ] Run `pnpm --filter @waitron/till exec vitest run src/widgets/profile-dialog src/widgets/foot-refusal.test.ts`. Capture and look at the open-order refusal in English and Spanish, light and dark, at both widths. Send the eight pictures to Lane P. Record the device profile window's change under A2037 in `docs/backlog.md`, then finish and land after Lane P's pass and CI.

Expected size is one added product line and about 40–75 added test lines, with the old profile-specific floating cases removed. Design rule change is none. This window adopts the existing rule.
