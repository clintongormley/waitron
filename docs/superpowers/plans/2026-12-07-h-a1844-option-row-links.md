# A1844 links for saved options

Staff can open a saved option from its row or **Edit** action in a new tab. Options opens the list
and the saved option together. Ordinary clicks open the editor in place. In the Options library,
Back closes the option and Forward reopens it while keeping other list edits.

**Current design**

- `DESIGN.md`, Current drawings → Extras and Options. The `modifiers-look-options-desktop.png`
  and `modifiers-look-options-phone.png` frames and the Options page frames in the 28 November
  Extras and Options set were approved that day with `2026-11-28-extras-and-options-pages.md`
  §§3.1 and 3.4. The option's **Done** stages its changes. The earlier critique frames are set aside.
- `2026-12-04-items-open-as-links-design.md` §§2, 4.2, 4.3, 5 and 6, approved 4 December in words.
  The 7 December 09:11 watcher decision sends attached-list new tabs to the library. This cut
  uses the same destination for attached options, cleared by the watcher at 12:01 on 7 December.
  A plain click still opens inside the product, with its existing Back behaviour.

**Pieces used**

- `option-list-form.ts` and `option-label-form.ts` keep `wt-modal`, `wt-form-actions`, the current
  fields, Default radio, status lozenge and `ReorderController` grip. Use `rowActivate` and
  `rowActivateStyles` for the row and `structureEditLink` inside `wt-row-actions` for **Edit**. The
  library keeps `wt-data-table` and its loading and empty states. Use `wt-notice` for an unavailable
  option beside the table inside the open form and for the equivalent variant notice.

- [ ] In `option-list-form.test.ts`, check both hrefs, native Ctrl/Cmd/middle click, an ordinary
  click with slight movement, Enter, returning focus, and button fallback on a new option. Keep
  the grip, Default and Remove checks. `modifiers-screen.test.ts` checks a draft option including
  Unavailable, a copied child and a list switch. `dashboard-app.unsaved-changes.test.ts` checks
  Keep and Discard only the child on Back, and one question on Escape. `products-screen.test.ts`
  checks the in-place attached option click. Existing variant tests cover shared address logic.
  Observe the expected failures before production edits.
- [ ] `navigation.ts` gives `/options/list/<listId>/edit-option/<labelId>` its own address builder
  and adds the option pair only under Options. Extract the existing address and navigation-scope
  logic from `product-variant-address.ts` into `screens/child-editor-address.ts`, parameterised by
  parent and child key and the open draft form. Keep each form's own selection rules. The two
  existing variant callers use the extracted logic and retain their addresses, imports and names.
  Use `wt-notice duration="0"` inside each open form and retain `variant-unavailable`. If the
  Options id has no list, clear it. Clear `edit-option` on a list
  switch in both the list history push and the replacement path, including a standalone screen.
- [ ] `modifiers-screen.ts` handles accepted child changes even when the list id stays the same.
  `option-list-form.ts` resolves the id after seeding the list and against current draft rows.
  A saved option removed from the draft quietly clears the child. An id missing from the saved list
  shows “This option could not be found.” / “No se ha encontrado esta opción.” An
  unavailable-to-order option can still be edited. Link only saved ids, turn off native link
  drag, and keep the busy controls disabled. Remember whether the row or **Edit** opened the child
  for focus return. Use the row when closing a copied child. Commit **Done** to the list draft
  before stepping back. The small Options branch in `dashboard-app.ts` uses the child-only draft
  scope on moves within the same list. Keep the 4,000-line shell limit and 1,000-line form and screen limits.
- [ ] Rerun those suites, Options accessibility and unsaved-form tests, the variant callers' tests,
  and the lane's fiscal and menu guards. Inspect English and Spanish screenshots in both themes at
  phone and desktop widths and try native new-tab gestures. Update both `modifiers.md` guides to say
  the new tab opens the saved option and update the remaining rollout in `docs/backlog.md`. Put any
  design rule change in the PR description for Lane P. Estimate 120–200 production and 120–190 test
  lines, plus up to 15 guide, spec and backlog lines. Later tables, item mentions and the invoice
  address stay in their own cuts. Finish and land this cut once cleared, reviewed and green.
