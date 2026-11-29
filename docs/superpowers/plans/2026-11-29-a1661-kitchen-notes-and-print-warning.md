# A1661 kitchen notes and print warnings

The Lane F queue records the owner’s 29 November 11:40 approval of frames 1–5 in `~/waitron-campaign-shared/mockups/2026-11-29-station-notes/html/`. Claude read the plan. The watcher cleared these five cuts with the updates recorded at 12:06 on 29 November. Build after A1650, #4631 and #4641 land. Match the approved widths and both themes in the HTML. Send aligned pictures and English and Spanish copy to Lane P, then the owner. Each cut targets three hours. Run each named behaviour red before writing its fix, then rerun the affected files.

## 1a. Find the table’s kitchen note

In `apps/till/src/`, put **Note for the kitchen** under **Allergies** in `screens/table-party-menu.ts`. On an unseated draft, offer it in the same menu while Allergies is absent. Open the same editor from a saved row under the bill in `screens/till-table-order-screen.ts`. A blank note takes no row. Match the two-line preview, ellipsized menu value and frame 1–2 guidance. Keep the revision, draft scope and save handling in `widgets/order-kitchen-note.ts`. Use `wt-menu-row`, `wt-full-screen-panel`, `wt-top-bar`, `wt-textarea` and `wt-foot-button-bar`. Back protects a draft, Clear stages an empty value, and Save waits for a change. On wide tills the editor occupies the order column. Add till-only heading keys in `i18n/strings.ts` so station screens and tickets keep their copy.

Test seated and unseated entry, Save and Clear, and the note row in `screens/till-table-order-screen.kitchen-note.test.ts`. Rerun `widgets/order-kitchen-note.unsaved.test.ts`. Move the loading, handheld-pay, split-table and party fixtures that click the old button to the menu entry. Keep the opening assertion in the kitchen-note test. Update the EN/ES table-service guides. Estimate product +115/−40 and tests +100/−75.

## 1b. Open the kitchen note on Counter

Use the editor from 1a. Give the current Counter bill a ⋮ with **Note for the kitchen** and its preview via `wt-row-actions` in `widgets/basket.ts` and `screens/till-counter-screen.ts`. Keep each editable Waiting bill’s existing note entry. Keep the Waiting editor route through `till-app.ts`. Test a Counter save and reopen in `screens/till-counter-screen.kitchen-note.test.ts` and `till-app-kitchen-note.test.ts`. Keep the Waiting case in `widgets/counter-waiting.test.ts`. Update the Counter instructions in both table-service guides. Estimate product +70/−25 and tests +55/−30.

## 1c. Read the dish’s own note

After C’s 11a, draw notes on their own line with the speech mark in `widgets/{sent-row,row-text}.ts` and the new-dish row. Name it **Note for the kitchen** / **Nota para la cocina** where staff edit it. Coordinate the shared `line.note.label` users in the last-added, extras and modifier editors with C. Keep the allergy field wording. Cover a dish with options and a note, with and without Ready, in `screens/till-table-order-screen.test.ts`. Update EN/ES table-service wording. Estimate product +65/−25 and tests +50/−20.

## 2a. See when a kitchen ticket needs Reprint

Reuse #4631’s tinted row atop `screens/{till-table-order-screen,table-menu-sheet}.ts`. Show **Kitchen ticket not printed · Since [time] · Reprint** when trouble needs action. Show blue **Kitchen ticket sent to print again** while its replacements queue or print. A fresh refusal or overdue replacement shows amber again. Clear the row when the covered tickets print. Reuse Reprint once per actionable bill. It prints every station’s fired and recorded HOLD tickets on that bill. Explain the reach in both guides and the PR.

In `apps/server/src/{kitchen-ticket-problems,till-group-routes}.ts`, extend only the party groups read with affected printer IDs, live replacement status and the next queued deadline from `JOBS_WAITING_MS`. Fetch live replacements alongside existing troubled and printed-job reads. Keep the station queue’s shape. In `apps/till/src/{api/kitchen-api,till-app,api/live-connection}.ts`, reuse the groups reader and its response-order guard. Read at the server deadline even with live updates up. React to `print_jobs` while the open table reports outstanding jobs. Expose `printerId` in the printer notice params from `apps/server/src/box-staff-notices.ts`. In `#renderNoticeStrip`, suppress only notices with the same printer ID while the order or its menu shows the warning. Keep other printers visible.

Test queued, overdue, replacement, failed replacement and printed in `apps/server/src/print-problems.test.ts`. Pin the groups response in `till-api.print-problems.test.ts` and the printer ID in `box-staff-notices.test.ts`. Test both surfaces, live expiry and selective suppression in `screens/till-table-order-screen.menu-sheet.test.ts` and `till-app-parties.test.ts`. Update EN/ES table-service and till-notices guides. Estimate product +170/−45 and tests +115/−25.

## 2b. Mark only the dishes on the affected ticket

Return the affected line IDs from `kitchenPrintJobLines` in the groups read, scoped to its bill and station. Show **Not printed** on those parts in `state/portion-groups.ts` and `widgets/{sent-orders,sent-row}.ts`. Keep #4641’s unfolding and let Ready take priority on an affected part. Match frame 5’s **Fire the mains** row with its existing actions. Test two rounds sharing a printer in `print-problems.test.ts`, and affected, unaffected and already-Ready parts in `widgets/sent-row-unfold.test.ts`. Update both table-service guides. Estimate product +100/−30 and tests +80/−15.

The matching printer notice can also summarize another order. The approved suppression applies to that printer on these two surfaces. Counter print warnings, printer routing, printed payloads and new stored data are outside the cut.
