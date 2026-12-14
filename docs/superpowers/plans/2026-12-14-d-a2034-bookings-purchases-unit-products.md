# A2034 cut (c) · Bookings, Purchases and a unit's products on a phone

## Reuse search

- `rg -n 'phoneRow|isPhoneRowWidth|PHONE_ROW_MAX_WIDTH' apps/dashboard/src packages` finds the shared table, the Floor plans split between cards and phone rows, and Products' selectable rows. Reuse the phone table and its width constant. Keep the wide cards for the two lists that already use them.
- `rg -n 'paymentLine|emailHeading|#onSeatConfirm|edit-purchase|delete-purchase|#productColumns' packages/bookings/src/dashboard apps/dashboard/src` finds the existing booking actions and display, purchase events and unit product links. Reuse each handler and confirmation, with no change to payment, email or reassignment requests.

## Current design and pieces used

- Use [List rows](../../../DESIGN.md#list-rows), Devices `m7` (4 Dec) and the right halves of the phone-row drawings (7 Dec, owner “Yes, every list (Recommended)”). `wt-data-table.ts` and `wt-data-table-phone-row.ts` draw the summaries and join details. `wt-row-actions.ts` draws the menus and provides `rowActionTail`. Use the same 48 rem **list width** for both card-to-table switches, with `PHONE_ROW_MAX_WIDTH` in their container styles, and keep only the visible view available to the keyboard.
- Bookings follows the `B1`, `B4` and `B4-menu` phone frames and [piece 4's drawing decisions](2026-12-05-adviser-advances-piece4.md#screens-current-design-and-pieces-used-lane-rule-5-added-2026-12-07) (7 Dec 18:06). Keep the date picker, list read states, seat chooser, payment and invoice email dialogs. Use the existing booking clock text (the saved local time already supplies HH:mm), `paymentLine` and `emailHeading` in `bookings-screen.ts`.
- Purchases follows the 7 Dec shared phone rows and [the approved refusal pattern](2026-12-12-a1912-purchases-list-refusal.md#current-design) (8 Dec, reaffirmed 10 Dec). The wide cards retain their controls. Use the current `wt-lozenge` for the regime and `formatMoney` for the total. Use `formatAbsoluteDate` at both widths for Received on, the one text change in the wide cards, so the same date follows the 7 Dec format rule.
- Units follows `units-products` and [§4.4](../specs/2026-11-28-units-screen-design.md#44-products-sold-in-unit) (28 Nov). The phone rows keep the table's selection controls and the existing `rowLinkColumn` chevron, `wt-selecting-header`, search and move controls.

## Build and verify

Add the named assertions first, run each file red, make the smallest renderer change, then run each file green and sign off the commits.

- `packages/bookings/src/dashboard/bookings-screen.ts` and `strings.ts`. Show contact name, status at the end, then time, guests, optional table and every existing payment line. Reuse the seat prompt inside the active row. Put Seat, Record a payment…, No-show, Edit…, document-specific Email and Cancel in the drawn order where the existing state allows them; keep Complete for seated bookings. Use the existing heading for each email entry plus the ellipsis. `bookings-screen.payments.test.ts` opens Record and the right Email dialog from the 390 px menu when a booking has multiple payments. `bookings-screen.test.ts` checks Seat with a table choice and preserves status-specific actions and the wide controls.
- `apps/dashboard/src/widgets/purchase-list.ts`. Show supplier, total at the end, then invoice number, received date and regime. ⋮ uses the existing Edit and Delete events. `purchase-list.test.ts` checks the summary and each menu's invoice ID at 390 px, and the same formatted date at 1280 px. Retain `purchase-list.a11y.test.ts` and `purchases-screen.test.ts` checks for the keyboard and refusal.
- `apps/dashboard/src/screens/units-screen.ts`. Add the summary to the inner table only, with the product name and the existing Active or Deleted status. `units-screen.test.ts` checks the phone product link and that a tick selects the product without opening it. Keep the 1280 px columns and run `units-screen.a11y.test.ts`.

Estimate +170–240 product lines and +100–150 test lines. Reports, grids, pickers and server code are outside this cut. Refresh against #5898 once landed. Capture before/after at 390 and 1440 px, in English and Spanish and both themes, with each menu open and a Units tick shown. Apply cut 6's P1–P4, including fit, the 34 px inset and unchanged wide layout except the Purchases date. Send the pictures to Lane P before READY. The PR's `Design rule change:` adds these three lists and the position of their status, total and controls to List rows.
