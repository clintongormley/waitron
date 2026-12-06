# A1888 Dashboard form refusals

When a Dashboard form marks a field, you see what failed beside that field. If the form cannot show
the reason at a field, you see it above the buttons. The owner's 5 December refusal rule is recorded
in [Conventions](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).

1. **Start with the checks.** Add `scripts/dashboard-form-refusal-wording.test.ts`, using the source
   file selection in `scripts/inherited-value-wording.test.ts` as a model. Scan production strings in
   `apps/dashboard/src`, `packages/dashboard-kit/src`, `packages/dashboard-modules/src` and
   `packages/*/src/dashboard`, including directly rendered copy. Reject “Correct the highlighted
   fields” and its existing translations, with file and line in the failure. Run the root guard
   against the old copy before changing it. In `apps/dashboard/src/widgets/person-form.a11y.test.ts`
   and `email-settings-form.test.ts`, pin field text, focus and submit behavior with an empty footer
   for field-only feedback. Keep the existing mail-server case for a request without a field. In
   `packages/media/src/dashboard/image-library.test.ts`, keep the specific request refusal when an
   invalid field is also marked. Observe the changed footer assertions fail before the sweep.
2. **Remove the duplicate at its source.** Reuse `FormFeedback.message` in
   `packages/ui/src/form-feedback.ts`, with its existing filtering and an optional correction
   sentence. Omit that argument in Dashboard callers. Let
   `packages/ui/src/components/wt-invoice-email-dialog.ts` accept Dashboard labels without `fixFields`.
   Keep `wt-form-actions` rendering the message it receives. For direct callers in the Dashboard and
   the Adjustments, Bookings, Fiscal VeriFactu, Media, Stripe, SumUp, Staffing and Venue Service
   dashboard modules, remove the generic part of the footer and delete its unused translation keys.
   Trace each branch that uses the sentence alone to the reason it can show. Keep the existing
   localized reason when present, or use `GENERIC_ERROR` from `packages/dashboard-kit/src/strings.ts`
   for a request with an unknown cause. Keep field associations, focus, retry and action state.
3. **Verify and show the result.** Run the guard and each changed test file. Keep assertions on field
   text, request failures and available buttons when replacing old footer assertions. Capture before
   and after from Chromium on Person, Printers and Edit photo, including a refusal with no marked
   field, for Lane P and the owner. Align `DESIGN.md`, the Dashboard form rule in
   `.claude/rules/ui.md`, `docs/developers/{design-system,conventions-ui}.md` and the relevant
   A1879 wording backlog in `docs/backlog.md` with the delivered sweep.

One PR. Estimate about 300 production lines and 250 test lines changed across the callers. Scope is
Dashboard message presentation. Till wording stays with Lane I. Validators, request payloads,
permissions, fiscal behavior and unrelated refusal wording stay as they are.
