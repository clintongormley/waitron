# A1703 Pay with a separate card machine

When your device can record a payment taken on a separate card machine and Pay offers no reader
charge, choose **Card** in the main button row. If the device also takes cash, **Cash** sits beside
it. **Card** opens the existing entry step so you can record the payment you already took.

Lane H’s A1703 queue entry records the owner’s 30 November 13:23 picker answer “Yes, big Card
button (Recommended)” to “On a device that can't charge on a reader but may key cards, show a big
"Card" button beside Cash that records a payment taken on the separate machine. Done as a separate
small change.” The [A1695 Pay review](2026-11-30-o-a1695-pay-matches-ah2.md#the-owners-answer-and-what-is-built-2026-11-30) records why the question came up.
Read Lane O’s `feat/o-a1695-pay-no-guests` and rebase on main after A1695 lands.

- [ ] In `apps/till/src/widgets/bill-pay-dialog.test.ts`, mount opening Pay at phone width with
  manual card and cash enabled and reader charge absent. Check that Card is primary, and that the
  two native buttons share a row at equal widths and keep their large tap targets. Press Card,
  continue through the manual fields with Other as the source, and check the existing manual preview
  payload. Run `pnpm --filter @waitron/till exec vitest run src/widgets/bill-pay-dialog.test.ts` and
  see the Card label or row assertion fail before editing the product. Check a reader-equipped
  profile still shows Charge, Cash and the smaller Other card machine action, and a cash-only
  handheld only shows Cash among tender actions.
- [ ] In `apps/till/src/widgets/bill-pay-dialog.ts`, feature manual card when `takesManualCard` is
  true and the existing `card` condition is false. This covers both a handheld and a till with
  permission to key cards. A desktop till whose existing fallback offers the link without that
  permission keeps the link because the owner limited this change to devices allowed to key cards.
  In `quiet-pay.ts`, place the manual action in the main slot ahead of Cash. Use `variant="primary"`
  and `t("tender.card")`. Keep `data-quiet-pay-manual`, its `disabled` rule and `#quietMethod("manual")`.
  Use the `wt-foot-button-bar` row layout and size its two children equally in `quietPayStyles` when
  both are offered. Cash requires `takesCash`. Scope is the shared Pay footer. The presented-bill
  form, payment requests and server behaviour are outside the change.
- [ ] Update the Pay instructions in `apps/server/src/guide/{en,es}/{table-service,modules}.md`
  and the Pay description in `docs/developers/design-system.md`. Run the guide content and link
  checks, the edited widget suite, and Lane H’s unchanged fiscal and published-menu checks. Capture
  before and after for a handheld and a till with manual card permission and no reader charge, in
  English and Spanish and both themes. Include a reader layout as a control. Send the pictures to
  Lane P and then the owner before landing.

Estimate 20–35 added product lines and 35–60 added test lines. Allow about 16 changed lines for
guides and design. Use the Lane H finish-branch gates and current-head CI.
