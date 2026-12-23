# A2060 · Finish a table with unserved dishes

## Reuse search

`rg 'cancel\.started|cancel\.off_bill|finish_table\.|reasonStep|approvalStep'` in `apps/till/src` found `state/cancel-answers.ts`. Extract the context check from `cancelAsksPreparation` and the three answers from `unpaidAnswers` for both flows. Pass Finish’s stage, components and amounts. Share `widgets/cancel-sheet.ts`’s signed amount formatter. Use `cancel.off_bill` and `cancel.started_charge_says` as drawn in `html/cancel.js`. Finish requires one reason across all dishes. Keep #6496’s amounts, permissions and refund windows (`screens/finish-table.ts`) and free dish links (`finish-free-items.ts`).

## Current design

- [Taking dishes off a bill](../../../DESIGN.md#current-drawings), approved 8 Dec 2026. Replace Yes/No and Refund ticks with [Cancel §2](../specs/2026-12-01-till-sent-dish-sheets-design.md#2-cancel-owner-approved-phones-in-both-mock-ups) answers (1 Dec) on one sheet (`c7`, `c7b`, `c11`, compare 09). Set aside `c8`, `c10`, `c12`, `c13`.
- [PIN and approval steps](../../../DESIGN.md#pin-and-approval-steps-till), 11–13 Dec, overrides `c5`. One dot per digit. Cancel beside Authorise replaces Back and restores choices.

## Pieces used by file

- In `widgets/finish-table-dialog.ts` use `finish-overpaid-sheet.ts`’s modal `wt-step-sheet` with table title and scrolling dishes by bill (`state/bill-state.ts`). Use `dish-format.ts`, `fired-ago.ts` and `wt-choice-tile size="row"` as in `give-back-lines.ts` with a tick, effect in `detail` and amount in `hint` using `formatMoney` (`packages/shared/src/money-format.ts`) at right.
- Reason uses `wt-menu-row`, `first-read-notice.ts`, `reason-picker.ts`’s cancel reasons and `reason-steps.ts`’s list and note field extracted for both `fewWordsStep` and Finish. Use `approval-step.ts` in place. Follow `late-send-dialog.ts` for the fixed `wt-foot-button-bar`, aligned `wt-form-actions` refusal, red action and `wt-button` counter link below.

## Watcher clearance, 22 December at 14:13

Without a refund, test that the charge stays, with no deduction or `refundHandoff`. For started or unsent dishes show `cancel.paid_still_charge` as text. For an unknown start ask only “Not started yet” or “Started” with `sentChangeQuestion` and show “Cancel, still charge” below the choices (`apps/server/src/finish-party-service.ts:193–200`). Keep the specific prior-refund or free message in place of the charge text and preserve linked free items. Both still need the kitchen question if sent with an unknown start. Keep “This device cannot refund this payment.” when applicable.

Design rule change: Use c7’s answer cards in PR 1. Show “3 dishes not served on Bill 1”, “Fired 14 min ago”, “Started · fired 14 min ago” and “Not sent to the kitchen · take it off the bill”. Omit the quantity for one dish.
Design rule change: In PR 2 c7 replaces the full-screen window. Keep Finish under 1,000 lines.

Picture and list the undrawn states first in the relevant PR for lane P. Include a charge that must stay (started, unsent, unknown), prior refund, free dish, several bills, all kept (“Cancel”), embedded reasons and PIN, and #6496’s bill picker.

## Size and checks

About 400 added lines per PR including translations, plus guides and docs. Build on #6496 (`1fe95fe15c`), follow any owner changes and rebase when it lands. Preserve [O17, §6 row 6b](../specs/2026-12-08-one-refund-window-design.md) (8 Dec). Stop for lane L if filing would change. Exclude Close without paying.

Each PR updates translations and all five guides. Run changed suites, Cancel, Finish accessibility and unsaved tests, guide checks and lane H’s unchanged fiscal and Task 7 gates. Send 390/1024 px English and Spanish pictures in both themes under `## READY FOR LANE P:`, including exceptions and approval.

## PR 1 · Dish choices in the existing window

In `finish-table-dialog.test.ts` first fail on missing cards. The €9.50 dish sent to the kitchen offers “Not started yet”, “Started, still charge” and “Started, don’t charge”. The €22 dish already started offers the last two. Neither has a default. The unsent Flan shows a plain −€6.00 line. Until all answers are in, show disabled “Cancel and refund” with no amount. Removing the first and keeping the second gives €15.50. Removing both gives €37.50. Zero reads “Cancel”.

In `till-app-parties-closing.test.ts` preserve quantities, revisions, contexts, `preparationStarted` only when asked (false/true/true) and `refundHandoff` only for removals. Check the watcher and lane P’s 22 Dec cases. “€5.00 already refunded” replaces removal choices and adds nothing. Free dishes replace the charge text with their own message (“Given free: no refund” after a bill-wide refund). Count their share once with all linked paid dishes. One overpaid bill opens Refund, several open the small bill picker. Remove “ticked” from refusals.

Watcher, 22 December at 14:20 and 14:29. Only after `tab.free_item_with_dish` with reason `served`, offer “Cancel, still charge” even for a dish that hasn’t been started. Keep the kitchen answer. In the guides, explain how to refund the full amount from the receipt. Test both served water cases with the existing `giveBackBody` helper, checking the completed €10 refund and all three choices afterwards. Leave the filed shares alone.

Watcher, 22 December at 15:19. Also offer the same retry when this device may not print receipts, has no receipt printer or the operator lacks Take payments. Keep the refusal visible. Drop the two printer exceptions when lane N brings print or email to Finish. A held dish with a kitchen paper ticket says only “Take it off the bill” with its amount.

_2026-12-23 (A2011): both printer exceptions are gone. Finish no longer refuses for want of a printer or email._

Land-check:
product: 125-237
tests: 140-314
files:
- apps/server/src/finish-party-service.test.ts
- apps/server/src/finish-party-service.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/ca-ES-valencia/modifiers.md
- apps/server/src/guide/ca/modifiers.md
- apps/server/src/testing/full-invoice-give-back.ts
- apps/server/src/till-table-routes.ts
- apps/till/src/api/finish-table-types.ts
- apps/till/src/i18n/codes*.ts
- apps/till/src/i18n/strings.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/state/bill-windows.ts
- apps/till/src/state/cancel-answers*.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/widgets/cancel-sheet*.ts
- apps/till/src/widgets/finish-table-dialog*.ts
- apps/till/src/widgets/sent-change-step.ts
- docs/developers/conventions-ui.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-15-h-a2060-finish-unserved.md

## PR 2 · One sheet, Reason and approval

First fail the dialog test on the missing Reason row. Check the venue default (Not served when marked), retry, Other rejecting blanks, both actions, Back retaining answers and one trimmed note for all dishes. Collection requires a ticket but no answers. App tests cover PIN retry, phone Back, discarded edits, changed dishes resetting answers and identical retries after lost replies.

Land-check:
product: 145-205
tests: 120-195
files:
- apps/till/src/screens/finish-table.ts
- apps/till/src/widgets/finish-table-dialog*.ts
- apps/till/src/widgets/reason-steps*.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/till-app-handheld-pay-document-choice.test.ts
- apps/till/src/till-app-order-back.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings.test.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/server/src/guide/*/table-service.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
