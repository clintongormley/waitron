# A2565 · Empty required fields

## Reuse search

`rg 'fieldFeedbackStyles|groupError|focusFirstInvalid|FormFeedback|wt-select\b'` in `apps` and `packages`, then `required|_missing|\.trim\(\)|aria-invalid|<form`, found three paths. Keep the single error maps that drive counts and button state. Let shared validators return one explicit missing-value marker in place of a sentence. Shared controls turn it into Find a bill’s `invalid` flag (`apps/till/src/widgets/find-bill-dialog.ts:369–382`). Trace each consumer first, including summaries and attributes. Change individual forms only for custom rendering, local validation or mixed messages. Never infer missing from an empty control after a refusal. Keep the box’s HTML forms. Only tests mention `wt-select`. The picker is `wt-combobox`.

## Current design

[Current drawings](../../../DESIGN.md#current-drawings) · Form fields, `1-underlines.png` b and `2-fill-variants.png` 3, [field look §2](../specs/2026-11-29-field-look-design.md), owner 29 Nov 2026. Box pages, `pB-recovery-{390,1280}.png`, [one-of-each round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817), owner 2 Dec. The [Required](../../../DESIGN.md#inputs--fields) decision of 13 Dec changes only for empty fields (owner 28 Dec 09:54, desk `done/20261228-0954-empty-required-fields.md`). In PR 1 Lane P reconciles the rule and examples at DESIGN.md:554,577–601,1329,2245–46,4612 and supplies the red cue for ticks, switches, choice bars and groups before building. Keep their descriptions and mark the focus target invalid without linking a missing paragraph. Keep dish options, unchanged saves, Reset and scriptless button exceptions.

## Pieces used

Under `packages/`, reuse `ui-core/src/{interactive,components/wt-{input,textarea,form-actions}}.ts` for focus, text and buttons, and `ui/src/form-feedback.ts` for attempts and counts. Extend `ui-core/src/field-styles.ts` (`fieldFeedbackStyles`, `groupError`), `ui/src/tick-list.ts` and `ui/src/components/wt-{combobox,switch,segmented-control,file-input,number-stepper,price-input,master-key-input}.ts` where needed. Keep stars, hints and tick descriptions.

## Build and check

At `6595fb8e26` I counted **144 forms** by submission, shared steps once, and **425 existing test lines** that refer to missing values, messages or placement. Planning estimates include two shared hours forms and eight test references (attendance-correction-dialog*.test.ts). Count affected submissions, not hand edits. Exclude guest pages and the offline custodian tool outside the four named surfaces. Preserve their messages. Split by app to stay under 1,000 changed lines per PR. The landing blocks estimate additions.

| PR | Forms | Test lines | Work and named tests (omit `.test.ts`) |
| --- | ---: | ---: | --- |
| 1 Shared | 6 | 43 | Start with `wt-input`, `wt-textarea`, `wt-combobox`, `wt-switch` and `field-styles`. Test `wt-invoice-recipient-fields`, `wt-invoice-email-dialog`, `cash-from`, `terminal-step` and callers. Test blank and malformed hours in workforce’s `attendance-correction-dialog` and `fix-my-hours-fields`. Update both guides including design-system.md:2733. |
| 2 Till | 26 | 44 | Split missing cash and people from invalid values in `bill-pay-field-errors.ts` and check `widgets/till-amount-entry.ts`. Check blank versus zero in `discount-sheet`, then `cash-pay`, `finish-table-dialog` and `till-schedule-screen`. |
| 3 Dashboard | 50 | 134 | Check hidden sign-in steps and repeated forms in `login-screen`, `fresh-sign-in`, `profile-screen`, `payments-screen.bill-recovery`, `printers-screen`, `devices-screen` and `backup-screen.archive-destination`. |
| 4 Catalogue and purchases | 16 | 73 | Use `widgets/form-fields.ts`. Check rows and lists in `product-editor`, `option-list-form`, `menus-screen`, `purchase-form`. |
| 5 Dashboard modules | 23 | 22 | Check `booking-form`, `booking-payment-dialog`, `stripe-connect-form`, `sumup-add-reader`, `staff-role-dialog`, `special-day-painter.save` and `conflict-recovery`. Keep filing and payments unchanged. |
| 6 Setup | 14 | 68 | Check conditional fields, files, keys and ticks in `admin-screen`, `venue-screen`, `email-screen`, `cert-screen`, `handover-screen.activate`, `restore-bucket-screen`, `restore-check`. |
| 7 Box | 9 | 41 | In `guide-pages.ts` style marked labels and controls independently of error IDs. Check actual controls in `guide-pages`, `old-box-data-page` and `start-clock-waiting-page` tests so CSS cannot count as a mark. Keep Carry on’s first code prompt, then distinguish a submitted blank. Test Carry on, shutdown, either code, download, Start again and four password prompts in `waiting-start`, `boot.stop-mark`, `restricted-page`, `recovery-start-again`, `recovery-administrator`. Check the print agent’s URL in `setup-page`. |

- [ ] First watch the new checks fail on the old sentence. Press or Enter marks every blank red, focuses the first and greys the action until valid. Check screen readers still announce required and invalid, no error paragraph or broken description link, correction and reopening. Preserve Stop, autofocus and retry without scripts.
- [ ] Let each validator decide what counts as empty. Test blank and malformed separately in every slice. Keep long-form counts, “Enter an email address.” for `ana@`, wrong-password and unreadable-file messages. Check other uses before deleting unused words in every locale. Update affected staff guides in every language.
- [ ] Run named and changed suites singly with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2 <file>`. Check counts and headless Chromium pictures for each control type and custom layout at 390 and 1280 px in both themes, English and Spanish, plus Galician where text wraps. Include `Design rule change:` in each PR. After lane P passes it, file a request naming its section. The watcher handles landing and routes fiscal paths to the owner.

<details>
<summary>Land-check blocks by PR</summary>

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
- packages/ui-core/src/*.ts
- packages/workforce/src/hours-ui/*.ts
- packages/ui/src/*.ts
- apps/till/src/*.test.ts
- apps/dashboard/src/widgets/order-detail-dialog*.test.ts
- packages/bookings/src/dashboard/booking-payment-actions*.test.ts
- apps/server/src/guide/*/invoices.md
```

### 2 · Till

```
Land-check:
product: 90-180
tests: 85-165
files:
- apps/till/src/*.ts
- apps/server/src/guide/*/sales.md
```

### 3 · Dashboard accounts, settings and equipment

```
Land-check:
product: 145-240
tests: 155-245
files:
- apps/dashboard/src/screens/*.ts
- apps/dashboard/src/widgets/*.ts
- apps/dashboard/src/i18n/*.ts
- apps/server/src/guide/*/staff.md
```

### 4 · Dashboard products, menus and purchases

```
Land-check:
product: 65-130
tests: 90-150
files:
- apps/dashboard/src/widgets/*.ts
- apps/dashboard/src/screens/menus-screen*.ts
- apps/dashboard/src/i18n/*.ts
- apps/server/src/guide/*/products.md
- apps/server/src/guide/*/purchases.md
```

### 5 · Dashboard modules

```
Land-check:
product: 85-170
tests: 80-165
files:
- packages/*/src/dashboard/*.ts
- apps/server/src/guide/*/opening-hours.md
```

### 6 · Setup

```
Land-check:
product: 70-145
tests: 100-185
files:
- apps/setup/src/screens/*.ts
- apps/setup/src/widgets/drive-backups*.ts
- apps/setup/src/i18n/*.ts
- apps/server/src/guide/*/backup-recovery.md
```

### 7 · Box pages

```
Land-check:
product: 55-115
tests: 70-135
files:
- apps/server/src/guide-pages*.ts
- apps/server/src/carry-on*.ts
- apps/server/src/restricted-page*.ts
- apps/server/src/recovery-*.ts
- apps/server/src/i18n/*page*.ts
- apps/server/src/waiting-start*.test.ts
- apps/server/src/start-clock-waiting-page*.test.ts
- apps/server/src/boot.stop-mark.test.ts
- apps/server/src/old-box-data*.test.ts
- apps/print-agent/src/setup-page*.ts
- apps/server/src/guide/*/servers.md
```

</details>
