# A1635 slice 2 · Refund on a phone

From a paid receipt on your phone, choose what to refund and how, hand the phone to an approver if
needed, then see what went back and return to the receipt or Find a bill. Follow the [handheld design](../specs/2026-11-26-till-handheld-redesign-design.md)
§§7.12–7.13 and the five shared `bg` HTML frames. The watcher’s 30 November 15:02 note puts these
stages after #4776’s dish and portion work. Reuse the supervisor sheet already landed in #4562.
The 16:33 owner decision removes the whole summary card across methods in EN/ES. Keep the amount
on **Refund**.

- [ ] **Choose and enter details.** Compose `wt-dialog full-screen`, `wt-full-screen-panel`,
  `wt-top-bar` and `wt-foot-button-bar` in `apps/till/src/widgets/give-back-dialog.ts` and
  `give-back-styles.ts`. Render choices and limits with `wt-choice-tile`, `detail` and `hint` in
  `give-back-lines.ts`. Extract the details and destination templates to `give-back-form.ts` and
  keep the draft and handlers in the dialog. Reuse the dish picker, portion stepper, reason picker
  and `wt-price-input`. **Next** checks the details and opens **How it goes back** without sending.
  A destination-specific limit still allows Next so staff can pick another method. Back from the
  destination keeps edits. Returning to the three choices uses the existing unsaved check and reset.
- [ ] **Choose where it goes.** Keep each limit and refusal visible. Place the optional tip switch and
  any corrective delivery picker here because they depend on the method and preview. Keep current
  tip reset and preview behaviour when the method changes. If it makes the amount invalid, explain
  the limit at the destination and point to Back to edit the amount. Keep **Refund** disabled until
  valid. Reuse `supervisor-override-dialog.ts`, `GiveBackSession` and `give-back-under-way.ts` for the
  approval sheet, PIN, terminal confirmation, saved sends, pending, retry and remainder. Approval
  cancel returns to the draft. Preserve **Cancel and refund** and **Finish table** prefill.
- [ ] **Show what happened.** In `give-back-steps.ts`, use `wt-amount-block` and the `paid-screen.ts`
  check treatment only when a nonempty result has all parts completed and no refusal, remainder
  or open correction. Use the completed amount, actual method and known card digits. Keep the
  existing generic card and separate-terminal wording. A partial, waiting or failed result has its
  own heading, with any completed amount below it and the existing recovery actions. A reopened
  remainder only shows amounts it knows. Use `SentCorrective` for full corrective numbers and
  delivery status, including when the original receipt became a full invoice. Keep current R5
  wording, including print later when applicable. Keep standalone pending card results visible
  here and the existing open corrections in Find a bill. Confirm the separate history and R5 scope
  with the watcher. This slice keeps the server, refund and print paths in place.
- [ ] **Return.** In `till-app.ts`, keep the `refundable` property and detail-free `give-back-open`
  event from `till-ticket-view` into `#openGiveBack()`. This is the PAY-3 R3 contract recorded by the
  watcher in Lane I and Lane O’s questions on 30 November at 18:25.
  Add an optional Find a bill destination to `give-back-close`, emitted after `wt-close` and draft
  cleanup. The app closes the current Refund and keeps its tender refresh. It calls `#backToFindBill()`
  only for that destination, including when Refund opened via a prefill. Keep the mounted list’s
  search and the strip’s `find-correction-open` → `#openGiveBack(true)` path.

**Fail first.** In `widgets/give-back-dialog.test.ts`, check no send on Next, Back with edits, a
lower-limit method requiring an amount change, the same mixed-portion request and a summary-free
method step. Check approval cancel and success versus partial, pending, failed and reopened remainder.
In `widgets/give-back-dialog.corrective.test.ts`, check actual full corrective delivery and existing
R5 wording. In `till-app.test.ts`, cover receipt entry and both exits. Run these files plus unsaved,
axe, supervisor, cancel and finish-table cases. Watch the new cases fail before implementing, then
rerun to green.

**Size and review.** About 260–360 product lines and 160–230 test lines added or rewritten. Update
`apps/till/src/i18n/strings.ts`, both `apps/server/src/guide/{en,es}/table-service.md` guides at
`#give-money-back`, and the handheld entry in `docs/backlog.md`. Compare all five panels at 390 px in
EN/ES and both themes, with a wide check. Lane P reads the pictures before the owner decides and
lands. Lane I waits for watcher clearance before building.
