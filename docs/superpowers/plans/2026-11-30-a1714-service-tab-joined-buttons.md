# A1714 Service tab joined buttons

2026-11-30. Build option B. The owner said “yes” at 19:10:18 UTC and chose “b” at 19:22:53 UTC in session `3c883439-db76-48df-abbf-575aa61d2769`. [Approved spec and owner replies](../specs/2026-11-30-service-tab-joined-buttons.md)

Staff can see every service choice and tell when a zone follows its department. Scope covers the shared control, service fields, tests and guides. Server logic, API, storage, migrations and fiscal work are outside scope. Lane D sends the plan for Claude review and watcher clearance before building.

## 1. Show inheritance in joined buttons

- In `packages/ui/src/components/`, extend `wt-segmented-control.test.ts` and `wt-segmented-control.a11y.test.ts` using the existing theme, keyboard, axe and forced-colours helpers. Check the ring and icon colours in both themes, the painted ring in forced colours, keyboard selection and the accessible description. Check that the ring disappears for a fixed choice or an unmatched followed value. Run the tests and confirm the new checks fail on missing inheritance behaviour.
- In `wt-segmented-control.ts` in that directory, follow the combobox’s empty-string option and `inherited-suffix` convention. Give Inherit the small `inherit` icon hidden from assistive technology, in muted ink when unchecked and selected ink when checked. While Inherit is checked, use an inset border on a pseudo-element to ring the matching `inheritedValue` button. Use the existing 2 px line token, primary ring and primary text tokens, with a forced-colours border. Keep that button unchecked and its size steady. Preserve the outside focus outline and keyboard behaviour. Append the followed label and caller’s suffix to the group description alongside hints and errors. Carry over the department’s visible and accessible required state. Rerun both suites to green.

## 2. Convert the department and zone fields

- In `packages/venue-service/src/dashboard/`, update `service-settings-fields.test.ts`, `department-settings.test.ts`, `department-settings.unsaved.test.ts`, `zone-edit-dialog.test.ts` and `zone-edit-dialog-policy.test.ts`. Change only service selectors and interactions. Preserve Save, errors, unsaved prompts, `null` inheritance, refreshed department values and fixed values equal to the department’s. Update the child wait in `service-settings-fields.a11y.test.ts`. Add a ring-to-fixed check and reuse `station-editor.test.ts`’s viewport approach to check that Spanish button labels fit at 390 px in two lines without broken words. Confirm the new checks fail against the dropdowns.
- Switch `service-settings-fields.ts` to joined buttons using `#choice`, `follows` and `service-settings-change`. Keep department labels, option order, collection-ticket switch, takeaway VAT visibility and the payment hint’s existing condition. Zones get Inherit first, including for Print / Don’t print. Map it to `null` and pass the department value to the control. Add Inherit / Heredar in `strings.ts` and reuse `routing.inherited`. Rerun the affected suites to green.
- Update the primitive and Inherited values entries in `docs/developers/design-system.md` and remove the stale Forms exception. Explain Inherit under `#bar-seating` in `apps/server/src/guide/en/table-service.md` and Heredar in `apps/server/src/guide/es/table-service.md`. Check both guides for dropdown wording.

## Verification

Run the focused Chromium suites and `scripts/inherited-value-wording.test.ts`, `scripts/guide-links.test.ts` and `apps/server/src/guide-content.test.ts`. The existing UI mutation floor is 90. Show both built screens beside frame B at 390 px in both languages and themes, and check natural width at 1280 px. Keep captures outside Git. Run `finish-branch` through green CI on the current PR head. Lane P reads the comparisons before Lane D lands.

Estimate 90–140 production lines and 220–320 test lines changed.
