# A1888 Dashboard form refusals

When a Dashboard form marks a field, you see what failed beside that field. If the form cannot show
the reason at a field, you see it above the buttons. The owner's 5 December refusal rule is recorded
in [Conventions](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).

**Decision before the sweep.** C97 requires a footer message and the 4 December Cash decision leaves
other forms open ([Forms](../../developers/design-system.md#forms)). Claude's read flagged the
conflict. Ask the watcher to establish whether the owner extends that decision to every Dashboard
form. If the owner keeps C97, bring the Printers refusal back to the watcher as the smaller fix.

1. **Start with the checks.** Add `scripts/dashboard-form-refusal-wording.test.ts`, using the source
   file selection in `scripts/inherited-value-wording.test.ts` as a model. Scan production strings in
   `apps/dashboard/src`, `packages/dashboard-kit/src`, `packages/dashboard-modules/src` and
   `packages/*/src/dashboard`, including directly rendered copy. Check “Correct the highlighted
   fields” and the existing English, Spanish, Catalan and Valencian variants. Report file and line.
   Run the guard against the old copy before changing it. In `apps/dashboard/src/widgets/person-form.a11y.test.ts`
   and `email-settings-form.test.ts`, pin field text, focus and submit behavior with an empty footer
   for field-only feedback. Keep the existing mail-server case for a request without a field. In
   `packages/media/src/dashboard/image-library.test.ts`, keep the specific request refusal when an
   invalid field is also marked. Check the Workforce correction dialog in Dashboard mode in
   `packages/workforce/src/hours-ui/attendance-correction-dialog.test.ts`. Observe the changed
   footer assertions fail before the sweep.
2. **Remove the duplicate at its source.** Reuse `FormFeedback.message` in
   `packages/ui/src/form-feedback.ts`, with its existing filtering and an optional correction
   sentence. Omit that argument in Dashboard callers. Let
   `packages/ui/src/components/wt-invoice-email-dialog.ts` accept Dashboard labels without `fixFields`.
   Keep both shared signatures usable by the till while it still supplies the sentence. Keep
   `wt-form-actions` rendering the message it receives. For direct callers in the Dashboard and
   the Adjustments, Bookings, Fiscal VeriFactu, Media, Stripe, SumUp, Staffing and Venue Service
   dashboard modules, remove the generic part of the footer and delete its unused translation keys.
   Trace each branch that uses the sentence alone to the reason it can show. Keep the existing
   localized reason when present, or use `GENERIC_ERROR` from `packages/dashboard-kit/src/strings.ts`
   for a request with an unknown cause. The shared Workforce correction dialog has a `dashboard`
   property. Use it to suppress the generic line there while the till's caller still uses it.
   In Patch live menu and the staffing season painter, keep the affected item or area names in a
   factual sentence. Keep field associations, focus, retry and action state.
3. **Verify and show the result.** Run the guard and each changed test file. Keep assertions on field
   text, request failures and available buttons when replacing old footer assertions. Capture before
   and after from Chromium on Person, Printers and Product editor for Lane P and the owner. Show
   a refusal with no marked field and a long-form error that receives focus in an opened section.
   Name the no-field fixes in the PR. Record the owner's decision in the current Dashboard form
   rules. Update `DESIGN.md`, `.claude/rules/ui.md`, the developer docs for Forms, shared pieces and
   modifiers, and the A1879 wording backlog in `docs/backlog.md` where they describe the old behavior.

One PR. The search found 223 candidate files, including 115 tests. Estimate 400 production and 450
test lines changed. Scope is Dashboard message presentation. Lane I owns the separate Till cleanup.
Validators, request payloads, permissions, fiscal behavior and unrelated refusal wording stay as they are.
