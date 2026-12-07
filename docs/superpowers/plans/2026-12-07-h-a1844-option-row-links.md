# A1844 links for saved options

Staff can open a saved option from its row or **Edit** action in a new tab. The Options page opens
its list and the option editor. An ordinary click opens the same child in place. In the Options
library, Back closes the child and Forward reopens it without losing changes to the list.

**Current design**

- `DESIGN.md`, Current drawings → Extras and Options. The `modifiers-look-options-desktop.png`
  and `modifiers-look-options-phone.png` frames and the Options page frames in the 28 November
  Extras and Options set were approved that day with `2026-11-28-extras-and-options-pages.md`
  §§3.1 and 3.4. The spec calls the child's confirmation **Done**. Its critique pictures are set aside.
- `2026-12-04-items-open-as-links-design.md` §§2, 4.2, 4.3, 5 and 6, approved 4 December in
  words. This cut follows the existing attached-list destination from the watcher's 7 December
  09:11 decision when a saved option is opened from a product into another tab. The product form
  keeps today's in-place click and Back behaviour, subject to clearance for this cut.

**Pieces used**

- `option-list-form.ts` and `option-label-form.ts` keep their `wt-modal`, `wt-form-actions`,
  existing fields, Default radio, status lozenge and `ReorderController` grip. `rowActivate` and
  `rowActivateStyles` draw the row target. `structureEditLink` and `wt-row-actions` draw **Edit**.
  The Options library keeps its `wt-data-table`, loading and empty states. `wt-notice` draws the
  one-line unavailable option message. No new layout, format or shared piece is needed.

- [ ] In `option-list-form.test.ts`, check the row and **Edit** share the exact address of a saved
  option, with the browser handling Ctrl, Cmd and middle clicks. Check a plain click with slight
  movement. Keep the tests for the grip, Default, Remove, focus return and an unsaved row's button.
  In `modifiers-screen.test.ts`, check copied child entry, close to the parent, and a missing child
  that leaves the list open with its notice. In `dashboard-app.unsaved-changes.test.ts`, exercise
  Options: open or go Forward with an edited list without prompting, then Keep and Discard on Back
  with an edited child. Confirm the parent edit is still there after Discard. See these tests fail
  at the expected link, route or draft assertion before editing production code.
- [ ] In `navigation.ts`, add `optionLabelPath(listId, labelId)` and the Options-only `edit-option`
  pair under `list`. In `option-list-form.ts`, link only ids in the saved `value.labels` using that
  address. Both links turn off native dragging. The shared form keeps its local open path when the
  parent is a product. In `modifiers-screen.ts`, add `DialogEntryHistory` for `edit-option` and pass
  the accepted child id and the open/close callbacks to the form. Resolve the id after the list
  loads against saved and current draft rows. A missing child clears only its address segment and
  shows the localized notice beside the existing table (`i18n/strings.ts`). Clear the segment when
  changing lists. Closing a copied child replaces its address with the parent's. The small Options
  dispatch in `dashboard-app.ts` uses the child draft scope for moves within the same list that
  only change the child. Keep the existing guard for all other navigation.
- [ ] Rerun the affected Chromium suites and the lane's fiscal and menu guards. Capture and check
  copied address and plain click in English and Spanish, light and dark, phone and desktop. Update
  the English and Spanish `modifiers.md` guides and the next open work in `docs/backlog.md`. Put any
  design rule change in the PR description for Lane P. Expect 100–175 production and 100–165 test
  lines, plus up to 15 guide, spec and backlog lines. Other tables, item mentions and the invoice
  address stay in their own cuts. Finish and land this cut once cleared, reviewed and green.
