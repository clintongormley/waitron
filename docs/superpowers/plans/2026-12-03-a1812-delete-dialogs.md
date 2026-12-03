# A1812 PR 1 — Delete confirmations and Undo

Staff get the same centred confirmation before deleting a saved item. The owner chose
“A: saved things always ask (Recommended)” in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`
at 18:21 CET on 2 December (transcript line 680). The screen list and Undo behaviour are in
[Round 11](../specs/2026-12-02-one-of-each-ui-design.md#round-11--delete-questions-date-filters-a-field-per-language-printer-choosers-a1812).
Use existing server requests and storage. Build three PRs within the delete area, subject to the
watcher’s clearance of the split.

1. **Dashboard and shared dialog.** In `wt-delete-dialog.ts` reuse the compact modal, summary copy,
   refusal display and footer. Add a body slot so choices keep their screen’s styling, a disabled
   confirm input, and route Cancel and Escape through the existing close guard when supplied.
   Convert `products-screen.ts` (row product and variant) and `product-browser.ts` with
   `product-category-delete.ts` (selection and empty folders, leaving Move in its existing modal).
   Convert `menu-delete-dialog.ts` (replacement choices), `menu-customer-style-dialog.ts` (Disable
   choice), `floor-plan-editor.ts` (saved table asks and still waits for Save),
   `device-profiles-screen.ts`, `servers-screen.ts` (Remove and Clear, with existing declarations),
   and `profile-screen.ts` (passkey Remove, with existing proof). In `image-library.ts`, keep the
   use list and send the refusal through the shared disabled-Delete path. Reason deletion keeps the
   existing Void alternative. Keep each screen’s request, validation, retry and focus behaviours.
   **Estimate:** 350–500 added product lines, 175–275 test lines, up to three hours to PR.
2. **Menu Structure.** In `menus-screen.ts` and `menu-structure-draft.ts`, use the saved baseline to
   identify sections that need confirmation, including empty and bulk-selected sections. For other
   draft removals use the `wt-toast` Undo bar. Restore the removed rows in place and the pending
   price removals to their state before the action. End the offer on the next draft edit or Save.
   **Estimate:** 100–175 added product lines, 65–100 test lines, up to two hours to PR.
3. **Till.** `party-allergy-dialog.ts` asks through the shared dialog even for an unticked guest.
   Guest, section and floor-plan questions explain the staged change and when Save applies it.
   `last-added.ts` sends the editable line to its host. The table-order and counter screens use
   `draft-undo.ts` and show its bar in the phone menu pane. Give the counter its own `DraftUndo`
   instance and reuse the bar and styles. **Estimate:** 100–150 added product lines, 70–110 test
   lines, up to two hours to PR.

Add Round 11’s product-source guard in 1a using `native-form-fields.test.ts` as the pattern. Check
literal delete controls inside a hand-made `wt-dialog` or `wt-modal`. Pin existing exceptions by
path and count for Access roles, service periods and the remaining 1b/1c dialogs where matched. Name
what the check misses, including other labels such as the email settings Remove and confirmation
without a dialog in Purchases. Those additional screens need a watcher decision. Update
`design-system.md`, the shared catalogue and English and Spanish staff guides where actions change.
Remove the delete and Undo clause from the A1812 backlog when the three parts land. Date chips, the
period stepper, language fields and printer lines each have a separate PR.

**Checks.** Extend the existing shared-dialog browser and accessibility suites for disabled
confirmation, staged Cancel and focus. Keep adopter suites’ existing request and refusal assertions.
Prove the changed outcomes first with failing browser cases for the empty folder, blocked photo,
saved empty section, unticked guest and menu and phone Undo. Check restored menu prices in
`menu-structure-draft.test.ts` and exercise Till Undo in the existing table-order and counter suites.
Confirm the guard fails with a hand-made delete inserted in a product file. Show each changed place
at phone and wide sizes in light and dark beside `option-delete-A.png` or
`t06-removed-undo-bar-tablet.png`. Check English and Spanish in the browser. Lane P reviews the
pictures before the owner’s landing decision.
