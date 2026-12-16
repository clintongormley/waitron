# A2085 · Several sent dishes on the till · PLAN FOR APPROVAL

## Reuse search

- In `apps/till/src/` extend `screens/draft-selecting.ts`’s exits and `widgets/sent-orders.ts`’s gestures. Follow regrouped portions by ID (`state/sent-portions.ts`, `widgets/sent-row-open.ts`). `state/order-selection.ts` tracks draft objects.
- `rg -n 'discount-items|discountItems|DiscountItems'` found only box handlers, registration, tests and backlog. Remove save and preview in PR 3. Keep `api/payments-api.ts`’s adjustments for one dish and whole bills.

## Current design

- Owner, 12 Dec 2026, “Yes, several at once”, then 16 Dec 12:34, “Station and Cancel only” (`~/waitron-campaign-shared/desk/done/20261216-1213-n-till-order-9d-3.md`). Follow `~/waitron-campaign-shared/mockups/2026-12-12-sent-dishes-selected/NOTES.md`. Exclude s3, Discount in the foot and both `sent-selected-*.png`.
- [Current drawings](../../../DESIGN.md#current-drawings) · [handheld §§4, 14.4](../specs/2026-11-26-till-handheld-redesign-design.md) (26 Nov, bi 1 on 27 Nov), [sent sheets §§2, 5–9](../specs/2026-12-01-till-sent-dish-sheets-design.md) (1 Dec, c3–c4 on 8 Dec), [order §§2, 4, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md) (b1/b4/b6, 9 Dec). Apply DESIGN’s PIN and refusal rules (11–16 Dec).

## Pieces used

- `packages/ui/src/gestures.ts`, `packages/ui/src/components/wt-{selecting-header,disclosure,course-heading,foot-button-bar,button,step-sheet,answer-row}.ts`, `widgets/draft-row.ts` boxes and `widgets/order-foot.ts` with `formMessage` from `packages/ui-core/src/components/wt-form-actions.ts`.
- Both sheets use `widgets/sent-dish-step.ts`’s `orderStep`. Handle, thin edge, frosted order column, menu clear, no initial Back or How many. Under each title use `widgets/dish-format.ts`’s `dishSummaryLabel` (“2 × Bravas · Croquettes”).

## Station · Lane N PR 1 · product +460/−60 · tests +480/−20

**s1, s7-1** · Wire new `screens/sent-selecting.ts` through `screens/till-table-order-{screen,sent-view,sent-dishes,draft-dishes,top-bar}.ts` and `screens/table-order-dock.ts`, with or without drafts. Hold 500 ms or tick by keyboard on one open table bill. A tap still opens the dish at rest. Include served dishes and set-menu members. Exclude paid bills, Counter, whole menus and mixed new/sent ticks.

Extend `widgets/{sent-orders,sent-orders-styles,sent-row,sent-course-sections,selection-foot}.ts`. “N selected” counts dishes in the contrasting header. Tap to toggle highlighted rows. Unfold before holding one portion. Replace arrows with “unfolded”. A partial row stays unchecked. Done and folded courses keep triangles and counts. Keep bold capitals, muted states, dark text on light, grey served rows, aligned prices, green end ticks and separate New order with plain “sends now”, no grips or boxes.

**s4–s5** · Station alone opens Move to station through `screens/station-choices.ts`, `state/station-move-types.ts`, `widgets/move-station-sheet.ts`. Mark a station only if shared. Send up to 100 IDs together via `api/kitchen-api.ts`’s `moveDishStation`. Tap a pale action for the foot’s bold red line and triangle. Use live rows to name started dishes sharing a name or count affected dishes otherwise. Keep refusals in the visible foot or sheet.

- `widgets/sent-orders.test.ts` · After Spanish headings wrap, lifting leaves only the held dish ticked. Keep heading drag. Serve all serves the course without folding it into Done while ticked.
- `screens/till-table-order-screen.selecting{,.a11y}.test.ts` · Keyboard and exclusions. Dismissal and refusal retain ticks. Header Cancel, Escape, last untick, bill change and success clear them.
- `till-app-move-station-sheet.test.ts` · Mixed stations including destination, blocked started, ready, served or locally made dishes, 100/101 IDs. Box `till-api.station-move.test.ts` · All or none.

`Design rule change:` Select sent dishes and act in the foot. Open courses replace triangles with empty, minus or checked boxes.

## Cancel · Lane N PR 3 · product +350/−525 · tests +390/−2,570 · test support +0/−41

**s1–s2, s5–s7** · Add red outlined **Cancel N** first at left, spoken “Cancel N dishes”. Extend `widgets/cancel-sheet{,-view}.ts`, `state/{bill-windows,cancel-answers}.ts`. Head it “Cancel Bravas” or “Cancel 3 dishes”. Offer **Not started yet** if none started, **Started, still charge** only if all fired (optional reason), **Started, don’t charge** with one required reason. Never-fired dishes simply come off. Align −€20.80, €0.00, −€20.80 with `packages/shared/src/money-format.ts`, omit uncertain reductions. Chevrons lead to Why and notes (`widgets/reason-steps.ts`).

Extend `screens/item-cancellation.ts` via new `screens/cancel-selected.ts` and `api/{orders-api,line-cancel-types}.ts`. Read `getCancellation` per selected row at matching revisions. POST `/api/parties/:id/cancel-items` with observed edit, party/bill revisions and 1–100 entries (`lineId`, grouped `lineIds`, `expectedContext`). Never submit a subset. On `adjustment.approval_required` use `widgets/approval-step.ts` for one manager PIN. Keep it and the submission ID for the closing totals confirmation. Printed bills require reopening.

- `state/cancel-answers.test.ts` · Mixed states and unknown sums. `api/line-cancel-client.test.ts` · Exact body. `till-app-cancel-sheet.test.ts` · Stale reads, second dish needing approval, one invoice. Box `cancel-items-{api,set-menus}.test.ts` · Rollback, replay and regrouping.
- **Box cleanup** in `apps/server/src/` · Remove `discount-items{,-api}.ts`, registration and preview exemption in `till-api.ts`, passing totals between dishes in `{adjustments-apply,adjustment-limits,bill-discounts-give,bill-discounts-standing}.ts`, `testing/discount-items.ts`, `discount-items{-api,-set-menus,.equivalence}.test.ts` and obsolete checks in `bill-discounts-give.figures.test.ts`. Drop only those routes from `till-api.{disk-full-gate,profile-actions,profile-zones}`, `till-device-proof`, `reopened-party-guard`, `fingerprint-refusal.implicit`, `bill-reopen-settle.email-routes`, `bill-discounts-crystallise.edits` tests and `docs/backlog/fiscal.md`. Keep shared calculations, Cancel helpers and `discount-items.reads.test.ts`’s one-dish and bill checks. Rerun changed suites and `{adjustments-api,bill-discounts-api}.test.ts`.

`Design rule change:` Put the outlined red action first on the till and last on Dashboard.

**Both PRs** · Claude plan read, watcher clearance, three hours each. Update `i18n/strings.ts`, `i18n/strings/{order,order-gl,discounts}.ts`, box `guide/{en,es}/table-service.md`. Lane H H2–H4, H8, §4. Watch focused tests fail then pass. Run `product-file-size` and unchanged `write-path.e2e`, `inmutabilidad`, `till-api.sell-published` and `till-app-menu-refresh` tests. Measure frame HTML. Compare 390/1180 px portrait and landscape, both themes, English and Spanish. List differences beside pictures outside Git. Send **READY FOR LANE P**. Land after Lane P, recorded owner OK, `finish-branch` reviews (two for Cancel) and green CI on that commit.
