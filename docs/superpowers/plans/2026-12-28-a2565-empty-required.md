# A2565 · Empty required fields

## Reuse search

`rg "fieldFeedbackStyles|groupError|focusFirstInvalid|FormFeedback|wt-select"` in `apps` and `packages` found shared validation, custom renderers and box HTML. Only tests mentioned `wt-select`. Use `wt-combobox` for the picker.

**Owner, 28 Dec 2026 09:54** (desk `done/20261228-0954-empty-required-fields.md`), “Yes, everywhere (Recommended)”. On the till, Dashboard, setup and the box’s own pages, a failed press or Enter turns every empty required field red, focuses the first and then greys the button until valid. Nothing is written under an empty field. Screen readers still announce required and invalid. Keep “Enter an email address.” for `ana@`. Leave dish options, guest pages and the offline custodian tool alone.

**Long forms only** ([DESIGN.md:557](../../../DESIGN.md#inputs--fields)). Count empty fields in the line above the buttons. As each form changes, remove “1 field is not valid.” and its plural from short forms. Lane P names them under DESIGN-A2561-2.

Reuse Find a bill’s `invalid` state and the error maps that drive counts and button state. Define one non-empty string constant `EMPTY_REQUIRED` in `packages/ui-core/src/field-styles.ts` so `!== ""` and `Boolean(message)` still detect failure. Validators decide what is missing. Never infer it from a blank control after a refusal. Trace every consumer before switching a validator. Render the marker as `invalid` only. Drop it from `bottomMessage` and direct text output.

## Current design

Use [Required](../../../DESIGN.md#inputs--fields), the [current drawings](../../../DESIGN.md#current-drawings) and lane P’s table below. Lane P supplies the exact `DESIGN.md` edits with each screen. Whichever of PR 1 and lane G’s A2402 (#7612) lands first adds wordless `invalid` to `wt-segmented-control` and `wayLines()`. The other reuses it.

## Pieces used

Start with `wt-input`, `wt-textarea`, `wt-combobox` (the picker), `wt-switch`, `fieldFeedbackStyles` and `groupError`. Reuse `FormFeedback`, `focusFirstInvalid`, `wt-form-actions`, `tickListRows`, the pick-one bar and stacked choices (`wayLines()`, `wt-choice-tile`). Keep the box’s HTML forms.

## Build and check

**Provisional at `6595fb8e26`** · 144 submissions, shared steps counted once, 425 existing test lines. The original counts below include PR 8’s share. Estimate 600–1,160 product and 700–1,255 test lines added. **Re-estimate all remaining parts after PR 1.** Keep each PR under 1,000 changed lines.

| PR | Forms | Test lines | Work and DESIGN.md rows |
| --- | ---: | ---: | --- |
| 1 Shared | 6 | 43 | Controls, hours and payments. Lane P texts 1–3 only, plus Cash from if changed here. |
| 2 Till | 26 | 44 | Cash, people, discounts and hours. Pay and Refund email rows. |
| 3 Dashboard | 50 | 134 | Sign-in, accounts, equipment and backups. Table QR codes row. |
| 4 Catalogue and purchases | 16 | 73 | Repeated fields, lists and menu rows. |
| 5 Dashboard modules | 23 | 22 | Readers, staff, hours and bookings. Start booking work after #7612 lands. |
| 6 Setup | 14 | 68 | Conditional fields, keys, files and ticks. Restore and old-box Focus rows. |
| 7 Box | 9 | 41 | Carry on, shutdown, old-box download, recovery and print agent. |
| 8 Fiscal · owner | included | included | Move fiscal files and their tests here, including identity conflict and the receipt printer row. |

<details>
<summary>Lane P’s red cues and rulebook wording</summary>

Use `~/waitron-campaign-p/designs/a2565/red-cue-and-rule-words.md` (28 Dec, 10:21) unchanged. The owner chose the behaviour. Lane P chose what turns red.

| Control | Red | Not red |
|---|---|---|
| Field, list, file box, number box | its label and bottom line, as today | |
| Pick-one bar (`wt-segmented-control`) | its name and every border (`~/waitron-campaign-p/designs/a2402/round-3/pictures/5-record-nothing-chosen-en-light-390.png`) | the words on the buttons |
| Choices one above the other (`wayLines()`, `wt-choice-tile`) | every choice's border, and the group's name where one shows (`…/17-cancel-refund-nothing-chosen-pressed-en-light-390.png`) | the words in the choices |
| One required tick (`tickListRows`) | its label | the box; the grey line under the label |
| Switch (`wt-switch`) | its label | the track |
| A list of ticks where at least one is needed | the list's own name | the ticks and their labels |

Use `--wt-color-danger`. Keep the star, label weight, hints and linked grey tick description. Focus the first choice or tick in a group. Clear each mark as soon as that field is filled. Preserve words on buttons, unchanged saves, Reset and the scriptless exception to greying the button.

Apply Lane P’s “Words for `DESIGN.md`” verbatim. PR 1 takes Error, Required (including the scriptless edit and Find a bill deletion) and Tick lists. Take each section 4 row only when its screen changes, moving Cash from with its screen if needed. Leave “Choose the kind of payment.” and “Choose where the money comes from.” and their rulebook edits to #7612.

Owner 29 Nov 2026 for [field look §2](../specs/2026-11-29-field-look-design.md) (`1-underlines.png` b and `2-fill-variants.png` 3) and 2 Dec 2026 for [round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817) (`pB-recovery-{390,1280}.png`).

</details>

<details>
<summary>Checks and named cases</summary>

- [ ] Watch each new check fail on the old behaviour first. In PR 1 test the shared controls once for red, focus, required and invalid on the control or group, no error paragraph or dangling description link, button state, correction and reopening. Use Find a bill (`apps/till/src/widgets/find-bill-dialog.ts:369–382`) as the example.
- [ ] Per form test only what counts as empty, a wrong value retaining its sentence and custom rendering. Keep wrong-password, unavailable-printer and unreadable-file refusals. Remove unused sentences in every language after checking all uses. Update affected staff guides in every language.
- [ ] PR 1 checks `wt-invoice-email-dialog`, `cash-from`, `terminal-step` and callers, plus blank and malformed hours in `attendance-correction-dialog` and `fix-my-hours-fields` (two forms, eight test references). Update both shared guides, including `design-system.md:2733`.
- [ ] PR 2 separates missing cash and people from invalid values in `bill-pay-field-errors` and `till-amount-entry`. Check blank versus zero in `discount-sheet`, then `cash-pay`, `finish-table-dialog` and `till-schedule-screen`.
- [ ] PR 3 checks an empty Dashboard refund Amount against zero and an excessive amount in `order-money.test.ts`. PRs 3–4 stop the marker reaching text in `printers-screen.ts:4329`, `option-list-form.ts:670` and leftover messages in `login-screen.ts:553` and `profile-screen.ts:437`. Cover hidden steps in `fresh-sign-in`, repeated forms in `payments-screen.bill-recovery`, `devices-screen`, `backup-screen.archive-destination` and rows using `widgets/form-fields.ts`.
- [ ] PR 5 checks `booking-form`, `stripe-connect-form`, `sumup-add-reader`, `staff-role-dialog` and `special-day-painter.save`. PR 6 checks `handover-screen.activate`, `restore-bucket-screen`, `restore-check` and `old-box-question`.
- [ ] PR 7 follows `login-screen.ts:701`. On the first code prompt in Carry on, the restricted page (`restricted-page.ts:293`) and the old-box page, reveal and focus the empty authenticator field without red or a sentence. Drop “An authenticator code or recovery code is required.” A blank turns red only on submission. Keep a wrong code’s sentence. When either code will do, mark both if both are empty. Check actual controls in `guide-pages`, `waiting-start`, `boot.stop-mark`, `restricted-page` and `old-box-data-page`, independent of CSS and error IDs. Keep Stop, autofocus and retry without scripts. Check Start again, four password prompts and the print agent URL.
- [ ] PR 8 keeps `wt-invoice-recipient-fields`, its labels, translations and caller tests together (watcher, 28 Dec 10:57). In `booking-payment-dialog.delivery`, remove “No printer is selected.” for an empty list and keep “That printer is unavailable.” PR 8 marks both identity conflict switches as required and removes “Both confirmations are required.” as their spoken description (`conflict-recovery.ts:463–483`). Check `invoice-details-screen.save-state` and the actual field in `start-clock-waiting-page`. Leave filing and payment behaviour unchanged.
- [ ] Run named and changed suites singly with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2 <file>` and check counts. For lane P show every table row after an empty press at 390 px in English and Galician, light and dark, plus a two-line tick and switch. Check a tick and bar in contrast mode. Check custom layouts at 390 and 1280 px in both themes, English and Spanish, plus Galician where text wraps.
- [ ] Include `Design rule change:` in each PR, including any missed example. After lane P passes it, request landing from the watcher naming the section. The watcher routes PR 8 to the owner.

The watcher cleared this plan with eight corrections on 28 Dec at 10:24.

</details>

<details>
<summary>Provisional Land-check blocks by PR</summary>

These are estimates of additions. PR 8’s share is deducted below from the original ranges (product / tests) for PR 2 (90–180 / 85–165), PR 5 (85–170 / 80–165) and PR 7 (55–115 / 70–135). Keep every file matched by the watcher’s fiscal list in PR 8, including tests and guides. Check the actual files after PR 1 and narrow each list to the work left.

### 1 · Shared fields and payments

```
Land-check:
product: 90-180
tests: 120-210
files:
- docs/superpowers/plans/2026-12-28-a2565-empty-required.md
- DESIGN.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- packages/ui-core/src/field-styles*.ts
- packages/ui-core/src/components/wt-input*.ts
- packages/ui-core/src/components/wt-textarea*.ts
- packages/ui/src/index.ts
- packages/ui/src/form-feedback*.ts
- packages/ui/src/tick-list*.ts
- packages/ui/src/components/wt-combobox*.ts
- packages/ui/src/components/wt-switch*.ts
- packages/ui/src/components/wt-segmented-control*.ts
- packages/ui/src/components/wt-file-input*.ts
- packages/ui/src/components/wt-number-stepper*.ts
- packages/ui/src/components/wt-invoice-email-dialog*.ts
- packages/ui/src/bill-money/cash-from*.ts
- packages/ui/src/bill-money/terminal-step*.ts
- packages/ui/src/bill-money/way-lines*.ts
- packages/ui/src/i18n/bill-money-strings*.ts
- packages/workforce/src/hours-ui/attendance-correction-dialog*.ts
- packages/workforce/src/hours-ui/correction-draft.ts
- packages/workforce/src/hours-ui/correction-dialog-styles.ts
- apps/till/src/till-app.hours-approval.test.ts
- packages/workforce/src/hours-ui/fix-my-hours-fields.ts
- packages/workforce/src/hours-ui/strings.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-dialog.a11y.test.ts
- apps/till/src/i18n/strings.test.ts
- apps/till/src/i18n/strings/corrections.ts
- apps/till/src/widgets/give-back-under-way.test.ts
- apps/till/src/widgets/bill-refund-dialog.test.ts
- apps/till/src/widgets/booking-difference-refund.test.ts
- apps/dashboard/src/widgets/order-detail-dialog*.test.ts
```

### 2 · Till

```
Land-check:
product: 80-160
tests: 70-135
files:
- DESIGN.md
- apps/till/src/widgets/bill-pay-field-errors.ts
- apps/till/src/widgets/bill-pay-input.ts
- apps/till/src/widgets/bill-pay-dialog.test.ts
- apps/till/src/widgets/bill-pay-dialog.cash.test.ts
- apps/till/src/widgets/bill-pay-dialog.split-equally.test.ts
- apps/till/src/widgets/till-amount-entry*.ts
- apps/till/src/widgets/amount-pay*.ts
- apps/till/src/widgets/discount-sheet*.ts
- apps/till/src/widgets/cash-pay*.ts
- apps/till/src/widgets/finish-table-dialog*.ts
- apps/till/src/widgets/pay-delivery*.ts
- apps/till/src/widgets/bill-refund-delivery*.ts
- apps/till/src/widgets/bill-refund-dialog*.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/custom-item-dialog*.ts
- apps/till/src/widgets/deferred-close-dialog*.ts
- apps/till/src/widgets/department-transfers*.ts
- apps/till/src/screens/till-enrol-screen*.ts
- apps/till/src/screens/till-schedule-screen*.ts
- apps/till/src/screens/till-drawer-cash*.ts
- apps/till/src/screens/till-drawer-close*.ts
- apps/till/src/screens/till-waiter-float*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/pay*.ts
- apps/till/src/i18n/strings/discounts.ts
- apps/till/src/i18n/strings/hours-and-drawer.ts
- apps/till/src/i18n/strings/schedule-and-transfers.ts
- apps/server/src/guide/*/sales.md
```

### 2b · Remaining till forms

The watcher split this work from part 2 on 28 December at 13:27 and added five windows at 14:40. The watcher cleared up to 980 changed lines on 28 December at 19:51, including Check before sending and the Takeaway VAT button. Against `b91edc897c` the till and shared control add 275 lines and remove 118. Tests add 419 and remove 79. Test support is unchanged.

Cover seats, allergies, weighed amounts, device zones, full-screen Pay, Add a few words, Name this order, Takeaway VAT, Close a station for today and Dishes with no station. A partly entered time-off date keeps its sentence. Check switching Pay steps after a refused tip, the zone circles in high contrast and a new question when dishes arrive during station closing.

Use the same first press, focus and correction checks as part 2. Use the list name for allergens, borders for missing kinds of gluten or nuts, and the visible instruction above the dishes in full-screen Pay. Choose dishes works until the first failed press. Keep required dish options unchanged.

```
Land-check:
product: 275-275
tests: 419-419
files:
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/floor-eu.ts
- apps/till/src/i18n/strings/floor.ts
- apps/till/src/i18n/strings/schedule-and-transfers.ts
- apps/till/src/i18n/strings/shifts-eu.ts
- apps/till/src/i18n/strings/table-allergies.ts
- apps/till/src/screens/till-counter-screen.menu.test.ts
- apps/till/src/screens/till-schedule-screen.test.ts
- apps/till/src/screens/till-schedule-screen.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-current-bill-pay.test.ts
- apps/till/src/till-app.test.ts
- apps/till/src/widgets/bill-pay-charge.ts
- apps/till/src/widgets/bill-pay-dialog.ts
- apps/till/src/widgets/cancel-sheet.test.ts
- apps/till/src/widgets/cancel-sheet.ts
- apps/till/src/widgets/dead-ends-section.ts
- apps/till/src/widgets/edit-dead-ends-dialog.ts
- apps/till/src/screens/station-choices.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/till-app-drafts.test.ts
- apps/till/src/widgets/discount-sheet.test.ts
- apps/till/src/widgets/discount-sheet.ts
- apps/till/src/widgets/extra-cancel-sheet.test.ts
- apps/till/src/widgets/extra-cancel-sheet.ts
- apps/till/src/widgets/floor-question.ts
- apps/till/src/widgets/guest-allergen-grid.ts
- apps/till/src/widgets/party-allergy-steps.ts
- apps/till/src/widgets/presented-pay-dialog.test.ts
- apps/till/src/widgets/presented-pay-dialog.ts
- docs/superpowers/plans/2026-12-28-a2565-empty-required.md
- apps/till/src/widgets/reason-steps*.ts
- apps/till/src/widgets/bill-name-dialog*.ts
- apps/till/src/widgets/custom-item-rates-dialog*.ts
- apps/till/src/widgets/station-today-dialog*.ts
- apps/till/src/widgets/station-today.test.ts
- apps/till/src/widgets/dead-ends-dialog*.ts
- apps/till/src/widgets/today-seats-dialog*.ts
- apps/till/src/widgets/split-joined-dialog*.ts
- apps/till/src/widgets/party-allergy-dialog*.ts
- apps/till/src/widgets/tender-pay-weighed-dish*.ts
- apps/till/src/widgets/device-zones-dialog*.ts
- apps/till/src/widgets/bill-pay-entry.ts
- apps/till/src/widgets/bill-pay-dialog*.test.ts
- apps/till/src/widgets/other-card-pay.ts
- apps/till/src/widgets/items-pay.ts
- apps/till/src/till-app-pay-for-items*.test.ts
- packages/ui/src/components/wt-count-row*.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```

### 3 · Dashboard accounts, settings and equipment

```
Land-check:
product: 145-240
tests: 155-245
files:
- DESIGN.md
- apps/dashboard/src/widgets/order-money*.ts
- apps/dashboard/src/screens/login-screen*.ts
- apps/dashboard/src/screens/profile-screen*.ts
- apps/dashboard/src/screens/payments-screen*.ts
- apps/dashboard/src/screens/printers-screen*.ts
- apps/dashboard/src/screens/devices-screen*.ts
- apps/dashboard/src/screens/device-profiles-screen*.ts
- apps/dashboard/src/screens/backup-screen*.ts
- apps/dashboard/src/screens/backup-bucket-fields*.ts
- apps/dashboard/src/screens/bank-account-dialog*.ts
- apps/dashboard/src/screens/box-wifi-dialog*.ts
- apps/dashboard/src/screens/staff-screen*.ts
- apps/dashboard/src/screens/access-roles-screen*.ts
- apps/dashboard/src/screens/servers-screen*.ts
- apps/dashboard/src/screens/table-codes-zone-dialog*.ts
- apps/dashboard/src/screens/table-codes-page*.test.ts
- apps/dashboard/src/widgets/fresh-sign-in*.ts
- apps/dashboard/src/widgets/person-form*.ts
- apps/dashboard/src/widgets/person-edit*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/table-codes*.ts
- apps/dashboard/src/i18n/strings/printers*.ts
- apps/dashboard/src/i18n/strings/devices*.ts
- apps/dashboard/src/i18n/strings/backups*.ts
- apps/dashboard/src/i18n/strings/profile*.ts
- apps/dashboard/src/i18n/strings/users-and-access-roles*.ts
- apps/server/src/guide/*/staff.md
```

### 3b · Dashboard buttons and settings

The watcher split this work from part 3 on 28 Dec 2026 at 15:28 and kept Hand over unchanged at 15:48. Check that Remove and Will not return send nothing when a confirmation is missing. Check the first press in printer setup and Wi-Fi, and distinguish cleared settings from malformed values. Name the Scheduled backup weekday group Days.

On 28 Dec 2026 at 18:43 the watcher cleared up to 1,250 changed lines for #7694 (Lane D, questions.md). Lane P passed the screens at 9e8157f41b. Since then only this plan and two tests changed. Against 52ea0619e4 the branch adds 247 product lines, 469 test lines and 34 documentation lines and removes 159 product and 102 test lines. That totals 1,011 changed lines.

```
Land-check:
product: 247-247
tests: 469-469
files:
- docs/superpowers/plans/2026-12-28-a2565-empty-required.md
- packages/db/src/english-only.ts
- apps/dashboard/src/screens/backup-screen*.ts
- apps/dashboard/src/screens/box-wifi-dialog*.ts
- apps/dashboard/src/screens/business-day-start-editor*.ts
- apps/dashboard/src/screens/email-settings-panel*.ts
- apps/dashboard/src/screens/legal-name-dialog*.ts
- apps/dashboard/src/screens/other-card-machines-panel*.ts
- apps/dashboard/src/screens/printers-screen*.ts
- apps/dashboard/src/screens/registered-address-dialog*.ts
- apps/dashboard/src/screens/servers-screen*.ts
- apps/dashboard/src/screens/upgrade-settings-dialog*.ts
- apps/dashboard/src/screens/venue-details-panel*.ts
- apps/dashboard/src/screens/venue-payments-panel*.ts
- apps/dashboard/src/widgets/attendance-export-dialog*.ts
- apps/dashboard/src/widgets/email-settings-form*.ts
- apps/dashboard/src/widgets/printer-add-purpose*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/box-status*.ts
- apps/dashboard/src/i18n/strings/card-readers*.ts
- apps/dashboard/src/i18n/strings/venue-settings*.ts
```

### 4 · Dashboard products, menus and purchases

```
Land-check:
product: 65-130
tests: 90-150
files:
- apps/dashboard/src/widgets/form-fields*.ts
- apps/dashboard/src/widgets/product-editor*.ts
- apps/dashboard/src/widgets/option-list-form*.ts
- apps/dashboard/src/widgets/option-label-form*.ts
- apps/dashboard/src/widgets/extra-list-form*.ts
- apps/dashboard/src/widgets/variant-form*.ts
- apps/dashboard/src/widgets/unit-form*.ts
- apps/dashboard/src/widgets/section-details-form*.ts
- apps/dashboard/src/widgets/set-menu-terms-form*.ts
- apps/dashboard/src/widgets/purchase-form*.ts
- apps/dashboard/src/screens/menus-screen*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/product-dialogs*.ts
- apps/dashboard/src/i18n/strings/products*.ts
- apps/dashboard/src/i18n/strings/menu-editor*.ts
- apps/dashboard/src/i18n/strings/receipts-and-purchases.ts
- apps/server/src/guide/*/products.md
- apps/server/src/guide/*/purchases.md
```

### 5 · Dashboard modules

```
Land-check:
product: 60-125
tests: 60-130
files:
- DESIGN.md
- packages/bookings/src/dashboard/booking-form*.ts
- packages/bookings/src/dashboard/strings.ts
- packages/payments-stripe/src/dashboard/stripe-connect-form*.ts
- packages/payments-stripe/src/dashboard/stripe-add-reader*.ts
- packages/payments-stripe/src/dashboard/strings.ts
- packages/payments-sumup/src/dashboard/sumup-add-reader*.ts
- packages/payments-sumup/src/dashboard/sumup-connect-form*.ts
- packages/payments-sumup/src/dashboard/strings.ts
- packages/staffing/src/dashboard/staff-role-dialog*.ts
- packages/staffing/src/dashboard/strings.ts
- packages/venue-service/src/dashboard/special-day-painter*.ts
- packages/venue-service/src/dashboard/special-day-details*.ts
- packages/venue-service/src/dashboard/period-dialog*.ts
- packages/venue-service/src/dashboard/station-editor*.ts
- packages/venue-service/src/dashboard/zone-edit-dialog*.ts
- packages/venue-service/src/dashboard/strings.ts
- apps/server/src/guide/*/opening-hours.md
```

### 6 · Setup

```
Land-check:
product: 70-145
tests: 100-185
files:
- DESIGN.md
- apps/setup/src/screens/admin-screen*.ts
- apps/setup/src/screens/venue-screen*.ts
- apps/setup/src/screens/email-screen*.ts
- apps/setup/src/screens/cert-screen*.ts
- apps/setup/src/screens/connect-screen*.ts
- apps/setup/src/screens/handover-screen*.ts
- apps/setup/src/screens/emergency-start-screen*.ts
- apps/setup/src/screens/live-source-screen*.ts
- apps/setup/src/screens/restore-bucket-screen*.ts
- apps/setup/src/screens/restore-check*.ts
- apps/setup/src/screens/restore-screen*.ts
- apps/setup/src/screens/cloud-restore-screen*.ts
- apps/setup/src/screens/old-box-question*.ts
- apps/setup/src/widgets/drive-backups*.ts
- apps/setup/src/i18n/initial-owner-strings.ts
- apps/setup/src/i18n/initial-setup-strings.ts
- apps/setup/src/i18n/master-key-words.ts
- apps/setup/src/i18n/strings.ts
- apps/setup/src/i18n/strings/restore*.ts
- apps/setup/src/i18n/strings/start*.ts
- apps/setup/src/i18n/strings/venue*.ts
- apps/setup/src/i18n/strings/handover*.ts
- apps/server/src/guide/*/backup-recovery.md
```

### 7 · Box pages

```
Land-check:
product: 55-110
tests: 65-125
files:
- apps/server/src/guide-pages*.ts
- apps/server/src/carry-on*.ts
- apps/server/src/restricted-page*.ts
- apps/server/src/old-box-data-page*.ts
- apps/server/src/old-box-data-passkey.browser.test.ts
- apps/server/src/recovery-start-again*.ts
- apps/server/src/recovery-administrator*.ts
- apps/server/src/recovery-bookings*.ts
- apps/server/src/recovery-restore*.ts
- apps/server/src/i18n/waiting-page.ts
- apps/server/src/i18n/restricted-page.ts
- apps/server/src/i18n/start-again-page.ts
- apps/server/src/i18n/recovery-actions.ts
- apps/server/src/waiting-page*.ts
- apps/server/src/waiting-start*.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/print-agent/src/setup-page*.ts
- apps/print-agent/src/i18n/setup-page.ts
- apps/server/src/guide/*/servers.md
```

### 8 · Fiscal files for the owner

```
Land-check:
product: 50-100
tests: 65-125
files:
- DESIGN.md
- packages/ui/src/components/wt-invoice-recipient-fields*.ts
- packages/ui/src/components/invoice-recipient-labels*.ts
- apps/till/src/widgets/customer-change-screen*.test.ts
- apps/till/src/widgets/invoice-recipient-labels.test.ts
- packages/bookings/src/dashboard/booking-payment-actions*.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog*.ts
- packages/bookings/src/dashboard/strings.ts
- packages/fiscal-verifactu/src/dashboard/conflict-recovery.ts
- packages/fiscal-verifactu/src/dashboard/conflict-recovery*.test.ts
- packages/fiscal-verifactu/src/dashboard/conflict-recovery-strings.ts
- packages/fiscal-verifactu/src/dashboard/certificate-dialog*.ts
- packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen*.ts
- packages/fiscal-verifactu/src/dashboard/put-right-words.ts
- packages/fiscal-verifactu/src/dashboard/strings*.ts
- apps/till/src/widgets/invoice-details-screen*.ts
- apps/till/src/widgets/invoice-email-dialog*.ts
- apps/till/src/widgets/bill-pay-dialog.invoice.test.ts
- apps/till/src/till-app-pay-invoice.test.ts
- apps/server/src/start-clock-waiting-page.test.ts
- apps/server/src/guide/*/invoices.md
- apps/server/src/recovery-go-live.ts
```

</details>
