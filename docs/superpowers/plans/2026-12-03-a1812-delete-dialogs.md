# A1812 PR 1 — Delete confirmations and Undo

Staff get the same centred confirmation before deleting a saved item. The owner chose
“A: saved things always ask (Recommended)” in session `8fdcff20-44af-4dfb-b7ba-cbc6def8f8f4`
at 18:21 CET on 2 December (transcript line 680). The screen list and Undo behaviour are in
[Round 11](../specs/2026-12-02-one-of-each-ui-design.md#round-11--delete-questions-date-filters-a-field-per-language-printer-choosers-a1812).
Use existing server requests and storage. Build the delete slices below.

1. **Dashboard and shared dialog.** The watcher cleared this split on 3 December at 02:10 CET
   after Claude read the plan.
   - **1a.** Reuse the compact modal, summary copy, refusal display and footer in
     `wt-delete-dialog.ts`. Add a body slot and a disabled confirmation input. Keep dismissal disabled during a mixed
     selection’s summary read. Forward the close
     guard for `product-browser.ts`, where Cancel or Escape must ask before discarding a changed
     contents choice. Convert the row product and variant in `products-screen.ts`, selection and
     empty categories in `product-browser.ts` with `product-category-delete.ts`, and the blocked
     photo in `image-library.ts`. Keep Move in its existing modal. Test the slot, the disabled
     button and close guard in the shared dialog. Screen tests check their own requests and choices.
     Land the guard here. **Estimate** 200–300 added product lines and 125–250 changed test lines.
   - **1b.** Convert `menu-delete-dialog.ts` (replacement choices), `menu-customer-style-dialog.ts`
     (Disable), `floor-plan-editor.ts`, `device-profiles-screen.ts`, `servers-screen.ts` (Remove
     and Clear, with existing declarations), and `profile-screen.ts` (passkey Remove, with existing
     proof). A floor-plan table's question ends with “This table will be removed when you press
     Save.” and “Esta mesa se eliminará al pulsar Guardar.” Reason deletion keeps the existing
     Void alternative. **Estimate** 150–250 added product lines and 100–175 changed test lines.
2. **Menu Structure.** In `menus-screen.ts` and `menu-structure-draft.ts`, use the saved baseline to
   identify sections that need confirmation, including empty and bulk-selected sections. A saved
   section's question ends with “This section will be removed when you press Save.” and “Esta
   sección se eliminará al pulsar Guardar.” For other draft removals use the `wt-toast` Undo bar. Restore the removed rows in place and the pending
   price removals to their state before the action. End the offer on the next draft edit or Save.
   **Estimate:** 100–175 added product lines, 65–100 test lines, up to two hours to PR.
3. **Till.** `party-allergy-dialog.ts` asks through the shared dialog even for an unticked guest.
   Guest, section and floor-plan questions explain the staged change and when Save applies it.
   `last-added.ts` sends the editable line to its host. The table-order and counter screens use
   `draft-undo.ts` and show its bar in the phone menu pane. Give the counter its own `DraftUndo`
   instance and reuse the bar and styles. **Estimate:** 100–150 added product lines, 70–110 test
   lines, up to two hours to PR.

The source guard counts written Delete and Remove buttons inside a hand-made `wt-dialog`
or `wt-modal`. Pin existing exceptions by path and count. In the final delete PR, Access roles,
service periods, Email settings, Purchases, floor plan sets, seasons, special days and the shift
editor use the shared confirmation and keep each existing delete request. The watcher added the
last four on 3 December at 02:55 CET. Split the shift editor into its own PR within A1812 if the
final slice runs past three hours. Remove each exception as its screen lands. The guard misses labels it cannot read
as text and two-press controls such as Purchases (2026-12-08: Purchases now asks through `wt-delete-dialog`; the final delete PR removed its two-press button). Update the design system, shared catalogue and
English and Spanish guides where actions change. Remove the delete and Undo clause from the A1812
backlog when the delete work lands. The date chip, period stepper, language fields and printer
lines each get their own PR.

**Checks.** Extend the existing shared-dialog browser and accessibility suites for disabled
confirmation, staged Cancel and focus. Keep adopter suites’ existing request and refusal assertions.
Prove the changed outcomes first with failing browser cases for the empty folder, blocked photo,
saved empty section, unticked guest and menu and phone Undo. Check restored menu prices in
`menu-structure-draft.test.ts` and exercise Till Undo in the existing table-order and counter suites.
Confirm the guard fails with a hand-made delete inserted in a product file. Show each changed place
at phone and wide sizes in light and dark beside `option-delete-A.png` or
`t06-removed-undo-bar-tablet.png`. Check English and Spanish in the browser. Lane P reviews the
pictures before the owner’s landing decision.
