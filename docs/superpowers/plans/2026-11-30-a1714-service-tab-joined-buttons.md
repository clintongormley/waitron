# A1714 Service tab joined buttons

2026-11-30. Build option B. The owner said “yes” at 19:10:18 UTC and chose “b” at 19:22:53 UTC in session `3c883439-db76-48df-abbf-575aa61d2769`. [Approved spec and owner replies](../specs/2026-11-30-service-tab-joined-buttons.md)

Staff can see every service choice and tell when a zone follows its department. Scope is the shared control, service fields, tests and guides. Server logic, API, storage, migrations and fiscal work are outside scope.

## 1. Show inheritance in joined buttons

- In `packages/ui/src/components/`, extend `wt-segmented-control.test.ts` and `wt-segmented-control.a11y.test.ts` with the existing browser helpers. Check ring and icon tokens and axe in both themes. Check the distinct selected fill and ring in forced colours, the full outline of focused Inherit beside the ring, keyboard selection and the accessible description. Check fixed and unmatched values have no ring. Run the tests and see the new cases fail.
- In `wt-segmented-control.ts` in that directory, follow the combobox’s empty-string option and `inherited-suffix` convention. Import `wt-icon.js` and give Inherit the small `inherit` icon hidden from assistive technology, in muted ink when unchecked and selected ink when checked. While Inherit is checked, ring the unchecked `inheritedValue` button with a 2 px inset outline in the primary colour and primary text. Verify the outside focus outline is visible beside it. In forced colours, groups offering Inherit use Highlight and HighlightText for selection and ButtonText for the ring. Append the followed label and caller’s suffix to the group description alongside hints and errors. Rerun both suites to green.

## 2. Convert the department and zone fields

- In `packages/venue-service/src/dashboard/`, update `service-settings-fields.test.ts`, `department-settings.test.ts`, `department-settings.unsaved.test.ts`, `zone-edit-dialog.test.ts`, `zone-edit-dialog-policy.test.ts` and `venue-departments-policy.test.ts`. Keep assertions for Save, errors, unsaved prompts, `null` inheritance, refreshed department values and fixed values equal to the department’s. Update the child wait in `service-settings-fields.a11y.test.ts`. Check one English and one Spanish description in the shared fields suite. The zone dialog and policy suites check the saved value and which button has the ring. Replace required flags with the department’s definite selection. In `department-layout.test.ts`, check all three zone groups and the department’s How it sells row at 390 px in Spanish for two lines or fewer and whole words. Confirm the new checks fail against the dropdowns.
- Switch `service-settings-fields.ts` to joined buttons using `#choice`, `follows` and `service-settings-change`. Keep department labels, option order, collection-ticket switch, takeaway VAT visibility and the payment hint’s existing condition. Zones get Inherit first, including for Print / Don’t print. Map it to `null` and pass the department value to the control. Add Inherit / Heredar in `strings.ts` and reuse `routing.inherited`. Rerun the affected suites.
- Update the primitive and Inherited values entries in `docs/developers/design-system.md` and remove just the Service tab example from the Forms rule. Explain Inherit under `#bar-seating` in `apps/server/src/guide/en/table-service.md` and Heredar in `apps/server/src/guide/es/table-service.md`. Check both guides for dropdown wording.

## Verification

Run the focused Chromium suites and `scripts/inherited-value-wording.test.ts`, `scripts/guide-links.test.ts` and `apps/server/src/guide-content.test.ts`. The existing UI mutation floor is 90. Show both built screens beside frame B at 390 px in both languages and themes, including focused Inherit, and check natural width at 1280 px. Keep captures outside Git. Run `finish-branch` through green CI on the current PR head. Lane P reads the comparisons before Lane D lands.

Estimate 100–150 production lines and at most 250 added test lines.
