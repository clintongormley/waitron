# A1888 Dashboard form refusals

The owner chose “Short: none; long: say what (Recommended)” (Lane E `questions.md`, 6 December
09:32 CET). Remove the generic correction instruction across the Dashboard. Short forms explain
each error beside its field. Long forms also show one line above the buttons with the number of
invalid fields. A request refusal with no field to mark keeps its own message, including when
other fields are marked.

**Which forms get the count.** Opt in at each main page or settings editor that owns its Save,
such as Venue details, the access role editor and the floor plan editor. Compact tasks such as
Staff Add, printer setup, keypads, sheets and the Dashboard’s My Hours correction window are short.
The owner named Staff details as long. Today `staff-screen.ts` opens it in `person-edit.ts`, a
standard `wt-modal`. Treat that form and the multi-section Product editor as long even in their
current windows. Their nested dialogs are short. Classify by the form’s job at both widths. These
window choices are part of the plan for the watcher to clear.

**Share the footer.** Use `wt-form-actions` to draw and announce it. In Dashboard Kit, put the
four strings in `strings.ts` and export `invalidFieldsMessage(count, locale?)` using the locale
lookup from `tableNoMatches`. Zero returns an empty string. Pass that text to `FormFeedback.message`
or the existing equivalent, using the same distinct marked controls as the inline errors.
A field with two errors counts once. An unseen error key or a variant row with its own message
adds no field. A short form gives `FormFeedback.message` an empty summary. Keep specific request
failures in the same footer and use the existing generic request sentence for an unknown cause.
Keep factual item and area names in Patch live menu and the staffing painter where they identify
what failed. Preserve field error associations, focus in a folded section after failed submit,
entered values and existing Save, Enter and retry behaviour.

| Language | One field | Two fields |
| --- | --- | --- |
| English | 1 field is not valid. | 2 fields are not valid. |
| Spanish | 1 campo no es válido. | 2 campos no son válidos. |
| Catalan | 1 camp no és vàlid. | 2 camps no són vàlids. |
| Valencian | 1 camp no és vàlid. | 2 camps no són vàlids. |

**Prove it before and after.** Use `scripts/inherited-value-wording.test.ts` as the model for a
root guard covering Dashboard source and catalogues in the app, Dashboard Kit, Dashboard Modules
and `packages/*/src/dashboard`. It reports the file and line for English, Spanish *marcados* and
*señalados*, Catalan *Corregeix*, Valencian *Corregix*, and Patch/staffing instruction variants.
The Workforce browser test checks its shared correction window in Dashboard mode, where the Till
catalogue alone can still contain the words. Run the new checks red, then the changed test files green.

- Check zero, one and two in all four languages at the formatter. In `person-form.a11y.test.ts`
  and `person-edit.test.ts`, check Staff Add’s inline text and focus with no footer, and Staff Edit’s
  one count falling from two to one to zero. Use `product-editor.test.ts` for opening a folded
  section and focusing its invalid field.
- In `printers-screen.test.ts`, check a field-only refusal and a real request refusal with no
  marked field, with retry still possible. Keep the specific request refusal beside the inline
  name error in the mixed case in `packages/media/src/dashboard/image-library.test.ts`.
- Give Lane P matching before-and-after Chromium captures of Staff Add, Staff details and the
  Printers refusal. Check phone and desktop in light and dark, English and Spanish.

One PR. The broad search found 104 production and 112 test candidates. Estimate 450–650 production
lines and 500–700 test lines changed, mostly callers and assertions. Update live guidance in
`DESIGN.md`, Forms, Conventions, Shared pieces and Modifiers where it describes the old wording.
Preserve dated decisions. Lane B owns `.claude/rules/ui.md`. Lane I owns the separate Till cleanup.
