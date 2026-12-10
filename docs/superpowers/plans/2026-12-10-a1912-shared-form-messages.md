# A1912 shared form messages

Staff see the same red feedback for the same kind of error across screens. Keep the existing words, field associations, drafts, controls and clearing rules. Start the build after the owner lands A1879 (#5705) and the watcher clears this plan. Appearance and Periods saved addresses follow [their own plan](2026-12-10-a1912-remaining-saved-links.md).

At `50dbb00ed0` the existing guard counted 85 files with local selectors across Dashboard (56), Till (10), Setup (2) and staff packages (17). Its 86th allowance was Find a bill, which still has slotted `class="error"` markup but no counted rule of its own. Recheck after #5705. Use the allowance list and search literal and conditional error classes, including `.field-error`, alert markup and local danger text. Trace where each message comes from before changing its renderer.

## Current design

- The [Refusal line](../../../DESIGN.md#refusal-line) and Forms rules record the 5 and 6 December decisions. Appearance uses frames `f1`–`f10` and [the theme editor spec](../specs/2026-11-29-appearance-design.md), approved 29 November. Customer menu uses `guest-menu-mock-19.png` and [Styles §4](../specs/2026-11-24-customer-menu-design.md#4-styles), approved 28 November.
- The [floating refusal design](2026-12-08-a1912-floating-refusals.md#current-design) covers Dashboard list actions and saved addresses. Open the Till board and app-banner placement question through the watcher before that cut, proposing the existing banner and showing both current and proposed treatment. Screens with no approved drawing use [the 7 December fallback](../../../DESIGN.md#screens-with-no-approved-drawing) and need an approved drawing for a look change. Record the current frames, spec sections and shared pieces by file before each later cut.

## Pieces used

| What failed | Shared piece |
| --- | --- |
| Form submission | `wt-form-actions.error` or `formMessage` with `formMessageStyles` from `packages/ui-core/src/components/wt-form-actions.ts` |
| A specific field or group | The existing field's error beside the control, using `packages/ui-core/src/field-styles.ts` where the field draws it |
| Dashboard list action or saved address | `packages/ui/src/list-refusal-actions.ts` with the floating `wt-banner` and existing `wt-data-table` placement |
| Failed read | The A1915 pattern using `packages/ui/src/first-read-notice.ts`, the table's `readError` or the Dashboard's `dashboard-read-notice.ts` |

Keep advisories, including Printers' Bluetooth deletion warning. Give a retained advisory its own descriptive class if it shares an error rule, with identical appearance. List these uses and the reads that A1915 owns in the PR.

## Cuts and checks

1. **Dashboard forms.** Expect 45–100 product lines and 35–80 test lines in the first PR. Start with `apps/dashboard/src/widgets/theme-logo-field.ts` and `menu-customer-style-dialog.ts`. Put each refused logo's existing error on its `image-upload.ts` control and use shared field feedback there. In `theme-logo-field.a11y.test.ts` and `menu-customer-style-dialog.test.ts` check one message beside the affected logo, its accessible description and focus on the refused field. Keep the named-copy dialog's footer refusal. Run `image-upload.test.ts` for the shared picker. Extend through Dashboard form refusals using the table above. Devices, Device profiles and Courses list reads stay with A1915. In Products and Printers, trace list, form, read and saved-address paths separately before removing a shared local rule.
2. **Till, Setup and staff packages.** Till keeps the existing Find a bill slots and uses the board drawing once cleared. Setup starts with `apps/setup/src/form-styles.ts` and its users. In `widgets/drive-backups.test.ts` keep Look again on the host refusal and the field message's `aria-describedby` link. Keep VeriFactu changes in rendering only. Allow roughly 5–8 PRs (Dashboard 2–3, Till 1–2, Setup 1, package screens 1–2), 500–1,500 changed product lines and 300–900 test lines overall. Re-estimate after the first cut. Split by app or screen family before roughly 1,000 changed lines or three hours to open a PR.
3. **Prove the checks.** Run each new placement assertion against the old renderer first and run the focused suites after. In `scripts/shared-refusal-lines.test.ts` require exact counts for the existing simple selectors and remove the stale Find a bill allowance. In a disposable worktree under `mktemp -d`, restore that allowance to prove the old maximum passed and the new check fails. Delete a file’s allowance while its old selector is present and expect a failure naming its path and line. The converted file must pass with the allowance gone. Run the clean guard with `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. An existing rule reused in new markup or a complex selector can still escape this check.

Send Lane P two before-and-after screens per PR at phone and desktop widths in English and Spanish, dark and light. Update the backlog with the remaining cuts. Use `Design rule change: none` for an existing pattern and name any approved rule change in the PR.
