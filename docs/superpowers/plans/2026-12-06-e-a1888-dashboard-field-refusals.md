# A1888 Dashboard form refusals

The owner chose “Short: none; long: say what (Recommended)” (Lane E `questions.md`, 6 December
09:32 CET). Remove the generic correction instruction from Dashboard forms. Short forms show
inline errors. Long forms also count invalid fields in one line above the buttons. Either form
can show the reason for a request refusal that names no displayed field.

**Long forms.** In `apps/dashboard/src/screens`, the editors in
`access-roles-screen.ts`, `device-profiles-screen.ts`, `department-receipt-editor.ts`,
`floor-plan-editor.ts` and `venue-details-panel.ts`. In `apps/dashboard/src/widgets`, the in-page
editors in `menu-structure-save.ts`, `menu-online-save.ts`, `set-menu-dishes.ts`,
`set-menu-lines-form.ts` and `set-menu-terms-form.ts`. The latter’s separate Add window is short.
Include the in-page department editor in `packages/venue-service/src/dashboard/department-settings.ts`.
Treat other windows as short, including nested dialogs. Staff details is the named exception:
`person-edit.ts` is a `wt-modal`, as are Add staff and Product editor. Count fields in Staff details
as named by the owner. In Product editor keep the inline and variant-row errors, opening the section
and focusing the error as today. The watcher confirmed these window choices on 6 December at
14:01 CET in Lane E `questions.md`.

**Share the footer.** Use `wt-form-actions` to draw and announce it. Have `FormFeedback.message`
accept an optional count formatter fed by the same set of controls that receive inline errors.
Short forms omit the formatter, and shared Till callers can still pass a string. Long forms pass
Dashboard Kit’s `invalidFieldsMessage(count, locale?)`, using the locale lookup from `tableNoMatches`,
`{count}` substitution, and separate singular and plural entries in `strings.ts`. Zero is empty.
Count distinct marked controls after dismissed errors are removed, including a marked field from a
server refusal. An unseen key adds zero and its reason stays in the footer. A marked field’s own
reason stays inline. Use the existing generic request sentence for unknown failures. Move the
Dashboard Workforce correction window and Product editor onto the shared message handling where it
can serve their existing markup. Keep factual item and area names in Patch live menu and the staffing
painter. Preserve focus and field associations, entered values, Save, Enter and retry behaviour.

| Language | One field | Two fields |
| --- | --- | --- |
| English | 1 field is not valid. | 2 fields are not valid. |
| Spanish | 1 campo no es válido. | 2 campos no son válidos. |
| Catalan | 1 camp no és vàlid. | 2 camps no són vàlids. |
| Valencian | 1 camp no és vàlid. | 2 camps no són vàlids. |

**Checks.** Run each new assertion red, then run each changed test file. Add
`scripts/dashboard-form-refusal-wording.test.ts` using `scripts/inherited-value-wording.test.ts`.
Scan app and package Dashboard code and catalogues, Dashboard Kit, Dashboard Modules and
Dashboard-facing Workforce code. Match instruction phrases and singular variants, including
Spanish *campos marcados* and *señalados*, Catalan *Corregeix* and Valencian *Corregix*. Report
file and line. Check the Workforce Dashboard render separately because the Till still uses the
shared catalogue. In old correction branches, trace the real field or failure before removing
instruction variants (including fiscal Put right and marked-name, surcharge and hours wording).

- Check zero, one and two in all four languages at the formatter. In `form-feedback.test.ts` and
  `apps/dashboard/src/widgets/person-edit.test.ts`, check a mixed request refusal and count,
  distinct displayed fields, and a count falling from two to one to zero. Staff Add and the
  Workforce Dashboard window show errors inline without the count.
- In `apps/dashboard/src/screens/printers-screen.test.ts`, check a request refusal with no marked
  field is still retryable. Keep the specific request refusal beside the inline name error in
  `packages/media/src/dashboard/image-library.test.ts`. Keep Product editor’s folded-section focus
  assertion in `apps/dashboard/src/widgets/product-editor.test.ts`.
- Show Lane P one before-and-after pair each for Staff Add, Staff details and the Printers refusal.
  Also show Product editor with an error on one variant row and no other errors. Look at phone
  and desktop in light and dark, English and Spanish during verification.

Two PRs (watcher, 6 December 14:01 CET). The first removes the instruction from short Dashboard
windows, sign-in steps and the affected single-field settings. Bring the Staff Add, Printers and
Product editor pairs to Lane P. The second adds the long-form count, checks the wording across
the Dashboard, and removes the remaining Setup copies. Check Lane I’s A1879 changes before
editing Setup. Include scheduled backups, Tax office filters, other card
machines, appearance, VAT return, My schedule, backups, venue privacy and zone repair in cut 2
(watcher, 6 December 14:49 CET). At 390 px, if a field can be out of view of its submit button,
classify the form as long. Record each verdict in the second PR and bring Staff details to Lane P.
Include Conflict recovery and the staffing season painter in that check (watcher, 6 December
15:29 CET). Keep the painter’s area names in a line describing the error. In Conflict recovery,
change only the wording and placement of the message. Keep the page’s checks and filing behavior
and record that scope in the second PR.
Cut 2 also covers the Product editor’s Spanish unit abbreviation and the variant row menu’s
clipped focus ring at 390 px (watcher, 6 December 15:00 CET). The unit fix includes the till
(watcher, 15:54 CET). Trace the display abbreviation on both staff surfaces and verify it with
a Spanish fixture. The estimate before that scope note was 350–500 production and 200–330 test
lines added or deleted, accepted by the watcher at 15:05 CET. The watcher
cleared cut 1’s measured size at the same time. Update the live guidance in Forms, Conventions,
Shared pieces and Modifiers. Preserve dated decisions. The watcher assigned the Forms line in
`.claude/rules/ui.md` to cut 1 on 6 December at 15:10 CET, after #5286 landed. Lane I owns the
Till cleanup and the Forms rule in `DESIGN.md`. The
watcher assigned the Orders screen to Lane D in [#5362](https://github.com/clintongormley/waitron/pull/5362)
on 6 December at 14:23 CET.
