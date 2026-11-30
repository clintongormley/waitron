# A1703 Pay with a separate card machine

When your device can record a payment taken on a separate card machine and Pay offers no reader
charge, choose **Card** in the main button row. If the device also takes cash, **Cash** sits beside
it. **Card** opens the existing entry step so you can record the payment you already took.

The owner chose “Yes, big Card button (Recommended)” in the 30 November 13:23 picker, recorded in
Lane H’s A1703 queue entry. The request follows [A1695’s Pay review, question 2](2026-11-30-o-a1695-pay-matches-ah2.md#the-owners-answer-and-what-is-built-2026-11-30).
Read Lane O’s `feat/o-a1695-pay-no-guests` and rebase on main after A1695 lands.

- [ ] In `apps/till/src/widgets/bill-pay-dialog.test.ts`, mount opening Pay with manual card and cash
  enabled and reader charge absent. Check that Card and Cash share a row and that pressing Card
  opens the manual fields. Continue with Other as the source and check the existing manual preview
  payload. Run `pnpm --filter @waitron/till exec vitest run src/widgets/bill-pay-dialog.test.ts` and
  see the Card label or row assertion fail before editing the product. Check a reader-equipped
  profile still shows Charge, Cash and the smaller Other card machine action, and a cash-only
  handheld only shows Cash among tender actions.
- [ ] In `apps/till/src/widgets/bill-pay-dialog.ts`, pass the choice to feature manual card only
  when `takesManualCard` is true and the existing `card` condition is false. In `quiet-pay.ts`,
  put that existing manual action in the main slot ahead of Cash with `t("tender.card")`. Use the
  existing `wt-foot-button-bar` row layout when both are offered. Keep the action’s current
  `disabled` rule and `#quietMethod("manual")` callback. The reader path and the existing desktop
  fallback keep their current presentation. Scope is the shared Pay footer. The presented-bill
  form, payment requests and server are outside the change.
- [ ] Update the Pay instructions in `apps/server/src/guide/{en,es}/table-service.md` and the Pay
  description in `docs/developers/design-system.md`. Run the guide content and link checks, the edited
  widget suite, and Lane H’s unchanged fiscal and published-menu checks. Capture before and after
  in English and Spanish at phone and desktop widths in both themes. Include a reader layout as a
  control. Send the pictures to Lane P and then the owner before landing.

Estimate 15–30 added product lines and 30–55 added test lines. Guide and design edits should fit in
about 12 changed lines. The PR follows one Claude finish-branch review and the usual current-head CI.
