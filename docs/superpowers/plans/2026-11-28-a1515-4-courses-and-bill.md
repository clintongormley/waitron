# A1515-4 slice 2b · Courses and Bill on the till

Staff can work a table order in Courses and check the same bill, including its unsent dishes, in Bill. Follow
[grouping design §2a](../specs/2026-11-24-set-menus-automatic-grouping-design.md#2a-how-set-menus-show-on-the-tills-order-screen)
and its approved HTML frames `sm-ab` 2–3, `sm-ac` and `sm-ad`, in the shared mock-up folder named there.
This is the screen part of [slice 2](2026-11-27-a1515-4-till-set-menus.md#slices). On 27 November at
20:50 CET the watcher recorded the owner's preview choice, “The box (Recommended)”. The quote is
on main in #4598. Items pricing, discount authoring and the dish-discount warning belong to their
own slices. Lane N's open #4581 changes sent rows. Build on main and keep both changes on rebase.

- [ ] Add `getDraftPreview(partyId, billId, options?)` in `apps/till/src/api/drafts-api.ts` using
  #4598's GET and reply. `state/table-draft-preview.ts` owns one request at a time and asks for the
  latest saved draft when an earlier request finishes. In `screens/till-table-order-screen.ts`, use
  the existing bill, lines revision, bill edit and routing revision. Match party, bill, draft id
  and both revisions before applying a quote. The routing revision is null while the till has
  unsaved edits. Another person's displayed draft can be quoted when its id and revision match the
  active bill's edit. Clear the quote during an edit, bill change or reopen. On a refusal keep
  Courses and Send usable and say that the preview is unavailable. Use the saved bill as the
  confirmed amount until a matching quote arrives. Leave the existing payment path in place.
- [ ] `state/table-set-menu-bill.ts` maps saved `PartyBill` and `TabLine` rows, or the matching
  box quote, to one display used for Courses prices, Bill rows and the order total. Join quotes by
  saved line id or draft line id and portion number. Sum dish and extra charges once and show
  the box's discount deductions as separate rows. A partial payment changes what is due, while
  Bill still shows what was charged. Reuse `menusWithCopies`, `tabLineGross`, the existing course
  and money formatters and the saved bill total. Use the declared menu-kind and dish order from §2a.
- [ ] In `till-table-order-screen.ts` show the switch below the bill picker, start on Courses and
  show it only when the current grouping contains a set menu. Keep the inexact notice in Courses
  when no menu was found. Put quoted covered-dish prices in the price column in `widgets/basket.ts`,
  `draft-row.ts` and `sent-orders.ts`, keeping Counter's current display. Replace
  `widgets/set-menu-summary.ts` with `widgets/set-menu-bill-view.ts` for the read-only Bill and its
  disclosures, free places, unsent labels and total. Use `wt-segmented-control` with an opt-in
  style matching the frame and register the shared `info` icon. Keep every saved menu's existing
  Comp target under **Comp the bill** in the bill's menu. Show a choice of the whole bill or a
  named saved menu there, reusing the current adjustment dialog and its target checks. Show that
  choice to the watcher with the frames before build.
- [ ] Run the first new case red in `till-app-set-menus.test.ts`: save a draft-only €14 menu dish
  with a €2 extra, check Courses says +€2 and Bill and the order total say €16, then Send and
  check the saved result. Hold an old reply across a bill/revision change and refuse the next
  quote to check scope, fallback and Send. Move the summary's behavioral and axe cases to
  `set-menu-bill-view.test.ts` and `.a11y.test.ts` for free places, six/seven menus, disclosure,
  options, charged cancellation, discounts and total. Keep the Comp target and partly paid bill
  checks in the screen tests. Run the changed Till and UI suites, Server guide guards, fiscal goldens
  and normal push hook. Update the EN/ES table guides and backlog. Compare 390 px, upright and wide
  in both themes and languages. Lane P reviews the pictures before the owner sees them. The owner
  lands after the visual OK and green current-head CI.

Estimated change is 540 product lines added and 190 removed, and 225 test lines added and 120
removed. Keep the screen within its 7,500-line cap by moving display and quote work to the named
files. Both layouts already pass the API and draft state to the screen.
