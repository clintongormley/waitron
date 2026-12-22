# A2060 · Finish a table with unserved dishes

## Reuse search

`rg 'cancel\.started|cancel\.off_bill|finish_table\.|reasonStep|approvalStep'` in `apps/till/src` found `state/cancel-answers.ts`. Share its preparation check and the answers from `unpaidAnswers`. Skip `widgets/cancel-sheet.ts`’s single-dish flow because Finish submits all dishes together. Keep #6496’s amounts, permissions and refund windows (`screens/finish-table.ts`) and free dish links (`finish-free-items.ts`).

## Current design

- [Taking dishes off a bill](../../../DESIGN.md#current-drawings), approved 8 Dec 2026. Replace Yes/No and Refund ticks with [Cancel §2](../specs/2026-12-01-till-sent-dish-sheets-design.md#2-cancel-owner-approved-phones-in-both-mock-ups) answers (1 Dec) on one sheet (`c7`, `c7b`, `c11`, compare 09). Set aside `c8`, `c10`, `c12`, `c13`.
- [PIN and approval steps](../../../DESIGN.md#pin-and-approval-steps-till), 11–13 Dec, overrides `c5`. One dot per digit. Cancel beside Authorise replaces Back and restores choices.

## Pieces used by file

- In `widgets/finish-table-dialog.ts` use `finish-overpaid-sheet.ts`’s modal `wt-step-sheet` with table title and scrolling dishes by bill (`state/bill-state.ts`). Use `dish-format.ts`, `fired-ago.ts` and `wt-choice-tile` rows with effect below and `formatMoney` (`packages/shared/src/money-format.ts`) at right.
- Reason uses `wt-menu-row`, `first-read-notice.ts`, `reason-picker.ts`’s cancel reasons and `reason-steps.ts`’s list and extracted note field. Use `approval-step.ts` in place. Follow `late-send-dialog.ts` for the fixed `wt-foot-button-bar`, aligned `wt-form-actions` refusal, red action and `wt-button` counter link below.

## Decision for the watcher

If the kitchen received a dish but hasn’t marked it started, the box requires an answer even when the charge must stay (`apps/server/src/finish-party-service.ts:193–200`). In that case, offer only “Not started yet” and “Started” (`wt-segmented-control` as in `changed-dish-dialog.ts`)?

## Size and checks

Two PRs of up to 400 added lines. Build on #6496 (`1fe95fe15c`), follow any owner changes and rebase when it lands. Preserve [O17, §6 row 6b](../specs/2026-12-08-one-refund-window-design.md) (8 Dec). Stop for lane L if filing would change. Exclude Close without paying.

Each PR updates translations and all five guides. Run changed suites, Cancel, Finish accessibility and unsaved tests, guide checks and lane H’s unchanged fiscal and Task 7 gates. Send 390/1024 px English and Spanish pictures in both themes under `## READY FOR LANE P:`, including exceptions and approval.

## PR 1 · Dish choices in the existing window

In `finish-table-dialog.test.ts` first fail on missing cards. The €9.50 dish sent to the kitchen offers “Not started yet”, “Started, still charge” and “Started, don’t charge”. The €22 dish already started offers the last two. Neither has a default. The unsent Flan shows a plain −€6.00 line. “Cancel and refund” stays disabled without a total until answered. Removing the first and keeping the second gives €15.50. Removing both gives €37.50. Zero reads “Cancel”.

In `till-app-parties-closing.test.ts` preserve quantities, revisions, contexts, `preparationStarted` only when asked (false/true/true) and `refundHandoff` only for removals. Check the watcher and lane P’s 22 Dec cases. “€5.00 already refunded” replaces removal choices and adds nothing. Free dishes show only their own message (“Given free: no refund” after a bill-wide refund). Count their share once with all linked paid dishes. One overpaid bill opens Refund, several open the small bill picker. Remove “ticked” from refusals.

Land-check:
product: 125-190
tests: 140-210
files:
- apps/till/src/state/cancel-answers*.ts
- apps/till/src/widgets/finish-table-dialog*.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/i18n/codes*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-15-h-a2060-finish-unserved.md

## PR 2 · One sheet, Reason and approval

First fail the dialog test on the missing Reason row. Check the venue default (Not served when marked), retry, Other rejecting blanks, both actions, Back retaining answers and one trimmed note for all dishes. Collection requires a ticket but no answers. App tests cover PIN retry, phone Back, discarded edits, changed dishes resetting answers and identical retries after lost replies.

Land-check:
product: 145-205
tests: 120-195
files:
- apps/till/src/screens/finish-table.ts
- apps/till/src/widgets/finish-table-dialog*.ts
- apps/till/src/widgets/reason-steps.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/till-app-handheld-pay-document-choice.test.ts
- apps/till/src/till-app-order-back.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/server/src/guide/*/table-service.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
