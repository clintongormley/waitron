# A2728 · A silent box must leave staff a way to finish the bill

## Reuse search

- Searched apps and shared UI for `limited`, `AbortSignal.timeout`, `Check again` and `take-orders`. Extend `api/till-request.ts` to distinguish client expiry from cancellation. Reuse Pay’s saved submission and `state/first-read.ts`.
- At #8081 (`d57a0860172d345a0a2a684fa197682cc74643c9`) omit actions as in `found-bill-opening.ts` and `found-bill-reopen.ts`. `#canAssign` checks only the booking.

**Current design** · Owner approvals from `docs/design/` and `DESIGN.md` (2026)

- `till-pay`, redesign §7.1–11 o/q/r (26 Nov), A2092 “Choice and late answers” 6–8 (16–17 Dec). `till-refunds`, one refund window §4 (8 Dec), reopened frames superseded by A2369 2/2b/2c (24 Dec) and standalone A2531-2 (28 Dec), subject to later Close rules.
- `till-order`, sent-dish §§2–3 phones 2–5 (1 Dec), quieter order §4 b4 7–9 (9 Dec), Cancel A2403 2a/2/2b/7b/8 (26 Dec). Shared Patterns, sheets m2b/e and m3a–f (10 Dec), refusals A2037 t-r4/r5 (13 Dec), Loading and Couldn’t load R2 1/3 (2 Dec).

**Pieces used**

- Payment rows, refusals and retry use `widgets/{bill-payments-list,pay-refusal,first-read-notice}.ts`, `packages/ui/src/first-read-notice.ts` and `components/wt-button.ts`.
- Rows, sheet and spinner use `widgets/{sent-row,sent-dish-sheet}.ts` with `wt-row-actions.ts`, `wt-step-sheet.ts` and `wt-menu-row.ts`.

## PR 1 · Release the wait after A2710

**First failing test** · `api/client.test.ts` posts `previewAdjustment` to a test box in `vitest.config.ts` that accepts but never answers. After body receipt advance time. Assert pending at 24,999 ms, aborted at 25,000, one send. Bound the assertion separately and disconnect in teardown.

In `client.ts#request` default every verb to 25 s through both body reads. Report client send expiry as a lost connection (`TypeError`, no numeric code), even during refusal parsing. Caller cancellation stays distinct. Combine plain cancellation, keep its reason and clean up in `finally`. Preserve active `limited` signals unchanged (including 3 s probes and 150 s table waits). Mark battery (60 s), guest accept/decline and reader Stop (150 s) likewise. Share `TABLE_REQUEST_LIMIT_MS` in `till-request.ts` for 150 s reader charges including Counter and presented bills, checks, `refundTransaction`, `giveBack` and `retryTenderRefund` via request options. Cash only (`giveInvoiceCorrectionCash`) uses 25 s.

**No new retries.** Keep the draft stop on abort and the one email retry with the same key. Keep “may have gone through” and same-ID Check again for whole, split and item payments. Readers check status only. Retain refund, Give back and correction IDs. Lost Discount and cancellation previews release Back and offer Try again with choices intact. Retry only the preview, even on one-tap paths.

**Exceptions without that screen or a stable resend ID** · Name only unless specified. Treat every unverified ID as unsafe to resend. A revision or an order ID alone does not establish duplicate protection.

- **Quiet or optional** — activity, till use, battery, terminal refund notice/clear, draft/order/sale probes, draft refresh, optional full invoice. Background membership POST `server-router.ts#handChart` is outside this client.
- **Form error or refresh** — problem reports, login/visit/logout, PINs, phone, language, clock, enrol/withdraw, profile/zones/equipment, attendance commands, clock/break/department changes, day approval, swaps (request has no submission ID, a repeat can duplicate it), absence and transfer decisions. Address lookup, bill link, custom-item approval, allergy, full invoice and Give back previews can require repeating the step. Finish and Pay offer retry.
- **State or revision checks** — booking edit/cancel/move, delivery move, seating, clear, warnings, Today layouts, guest moves, ordinary bill moves, join/split tables, bill create/name/merge/close, party name/count, dish moves, Finish without a resolution, draft save, make time, invoice choice/language, order/line/label/dining edits, abandon, copied-bill answer, collection controls, split after print, reopen/close, station settings, kitchen acknowledgements, ticket steps/undo and course changes.
- **No standard Check again** — place/park by order ID, guest answers (time or ID), guest payment, allergy save/move, Finish resolution, request bill, draft split/takeover/recall/send, Counter round, kitchen note, collect/send lines (optional ID), group fire/readiness/serve/undo/snooze/wake/reorder, held fire/split/move, pass release/undo, station moves, bill ready, cancel one/many, adjust/remove/put back, end/defer/close unpaid and customer change. No production caller for `submitGroups` or `discardDraft`.
- **Forms or status** — drawer open and count (no submission ID), entry (keeps ID), recount and finish, float withdrawal/start/count/recount/finish, restored card, refund check/count, booking payment removal, guest split and keep tip (fresh IDs), full invoice issue, kitchen reprint, payment/refund slips and both receipt and transaction print/reprint/email/retry/receipt switch/handover.

**Tests** · `client.test.ts` covers other verbs, stalled 200/409 bodies, cancellation, cleanup, shorter/longer limits and answered refusals. `pay-email.test.ts` checks the same key on retry. `till-app-split-table.test.ts` checks a completed split is found after expiry. Check swap errors have no numeric code. `till-app-bill-payments` and `till-app-handheld-pay-unanswered-card` prove same-ID recovery and closure without double charge. `till-app-adjustments` and `till-app-cancel-sheet` prove Back and preview-only retry.

Land-check:
product: 100-155
tests: 180-290
files:
- docs/superpowers/plans/2026-12-31-a2728-till-timeouts.md
- apps/till/vitest.config.ts
- apps/till/src/api/*.ts
- apps/till/src/guest-orders.ts
- apps/till/src/state/bill-*.ts
- apps/till/src/state/draft-request*.test.ts
- apps/till/src/state/pay-email*.ts
- apps/till/src/screens/till-adjustments.ts
- apps/till/src/screens/item-cancellation.ts
- apps/till/src/widgets/*cancel-sheet*.ts
- apps/till/src/widgets/discount-sheet*.ts
- apps/till/src/till-app-*.test.ts
- apps/server/src/guide/*/table-service.md

## PR 2 · Offer only allowed dish changes and show the wait

On standalone and at-table reopened bills, withhold Discount, Cancel, remove discount and put back without `take-orders`, including arrows and ×. Keep Pay, refunds, Close and approval rules. Reuse the station spinner on the pressed Discount or Cancel row. Keep the sheet open until reasons or cancellation details arrive. Prevent duplicate taps, clear on failure, ignore dismissed answers and keep the part picker.

**Tests first** · `till-app-reopen-own-screen` and `till-app-take-off` cover both profiles and routes. `till-table-order-screen.sent-actions` holds each read through success, failure and dismissal.

**Both PRs** · 250 product and 400 test lines total. No filing changes. Check five table-service guides. For each head capture English/Spanish at 390 px and wide in both themes, get lane P’s pass and request landing by section from the watcher.

Land-check:
product: 45-95
tests: 65-110
files:
- apps/till/src/screens/reopened-bill-navigation.ts
- apps/till/src/screens/till-reopened-bill-screen.ts
- apps/till/src/screens/till-table-order-*.ts
- apps/till/src/widgets/bill-discount-row.ts
- apps/till/src/widgets/taken-off-rows.ts
- apps/till/src/widgets/sent-dish-sheet*.ts
- apps/till/src/till-app-reopen-own-screen*.test.ts
- apps/till/src/till-app-take-off.test.ts
- apps/server/src/guide/*/table-service.md

## PR 3 — Dashboard · Check card payments (A2728.4, after A2710 and both till PRs)

**Reuse search.** Searched `createRequest`, `timeLimitMs`, direct `fetch` calls, `unanswered`, `ListRefusalActions`, `savableAtOpen` and `submitOnEnter` across Dashboard and its modules. Extend `dashboard-kit/src/request.ts` and `screens/check-list-read.ts`. Reuse the lost-reply wording from `widgets/order-detail-dialog.ts` and Box status. The order dialog’s resend flow requires an identifier these outcome requests lack.

**Current design.** `docs/design/dashboard-money.md` §A closed bill’s money, counted refund. No approved Dashboard frame. Keep main’s layout and A2710’s changes. A2617’s drawings were approved 30 Dec 2026 for the till. The Dashboard’s counted-refund rules were cleared by the watcher 31 Dec. `DESIGN.md` Buttons/Loading, Required (owner 13 and 28 Dec), Refusal line (owner 13 Dec, floating placement 10 and 22 Dec), Loading and Couldn’t load.

**Pieces used.** Keep `payments-screen.ts` rows, `refund-outcome.ts` counts, `alert-format.ts` times, shared `formatMoney`, `empty-read-message.ts` and `dashboard-read-notice.ts`. Reuse `ui-core/src/components/wt-{dialog,button,combobox,input,form-actions}.ts`, `ui-core/src/submit-on-enter.ts`, `ui/src/leave-controller.ts` and `ui/src/list-refusal-actions.ts`.

1. First trace the box waits. Give backup settings and live-copy probes more than 40 and 60 seconds respectively. Give payment and refund Check, provider connection and reader pairing, adoption and deletion enough time for their full provider attempts. Verify each against its server timeout before enabling the fallback. Extend the existing 30-second fallback to POST, PUT, PATCH and DELETE, including uploads and file-returning sends, through response-body completion. Preserve GET download exemptions, cancellation and every explicit limit, including conflict recovery 35s, certificate validation/check 45/90s, reader and SumUp reads 50s and alerts 55s. Bound `replacement-pack.ts`’s separate `markPackUsed` POST with the same deadline, preserving its transport restrictions. Add no automatic retries.
2. On an unanswered Record, show the unknown result, release the locked window and immediately reread the matching payment, held payment (`listHeldPayments`), bill-refund or tender-refund list passively. Block another Record for that item until a fresh, successful read shows it still eligible. Failed reads retain Try again. Disappearance alone proves no outcome (`payments-refunds-routes.ts:103–127`). Never call Resolve as a read.
3. Bind Refresh to the lists’ `loading` state. Keep Check’s confirmation open and spinning until answered. Preserve focus and prevent duplicate presses. Float closed-window refusals with `ListRefusalActions`, retaining permission sign-in. Keep open-window errors in place. Allow first-press validation with `savableAtOpen`, focus the first missing field, then disable until valid. Enter in note or PIN presses Record. Check the five `table-service.md` guides.

**Tests first.** `request.test.ts`, `request-cancellation.test.ts`, `replacement-pack.test.ts` — silent fetch/body, explicit limits, cancellation and single send. `payments-screen.{bill-recovery,tender-refunds,save-state,a11y}.test.ts` — lost reply with row present, absent, failed or stale reread, both spinners, dismissal, validation and Enter. Retain unsaved-draft and permission-continuation checks. Check both themes at phone and desktop widths and obtain lane P’s pass.

**Additional size, pending watcher clearance.** Aim for 75 product lines. Allow more than 120 test lines because the new abort signal affects exact request assertions across Dashboard and three module clients. Preserve their existing assertions.

Land-check:
product: 35-75
tests: 140-240
files:
- packages/dashboard-kit/src/request*.ts
- packages/dashboard-kit/src/replacement-pack*.ts
- packages/adjustments/src/dashboard/client.test.ts
- packages/bookings/src/dashboard/client.test.ts
- packages/venue-service/src/dashboard/client.test.ts
- apps/dashboard/src/api/*.ts
- apps/dashboard/src/public-module-page.test.ts
- apps/dashboard/src/screens/check-list-read.ts
- apps/dashboard/src/screens/payments-screen*.ts
- apps/dashboard/src/screens/payment-attestation.unsaved.test.ts
- apps/dashboard/src/dashboard-app.permission-continuation.test.ts
- apps/server/src/guide/*/table-service.md
