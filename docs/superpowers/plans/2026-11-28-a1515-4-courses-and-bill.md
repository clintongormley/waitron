# A1515-4 slice 2b · Courses and Bill on the till

Staff can work a table order in Courses and check the same bill, including its unsent dishes, in Bill. Follow
[grouping design §2a](../specs/2026-11-24-set-menus-automatic-grouping-design.md#2a-how-set-menus-show-on-the-tills-order-screen)
and its approved HTML frames `sm-ab` 2–3, `sm-ac` and `sm-ad`, in the shared mock-up folder named there.
This is the screen part of [slice 2](2026-11-27-a1515-4-till-set-menus.md#slices). The owner's preview
choice was “The box (Recommended)” (watcher in Lane E `questions.md`, 27 November at 20:50 CET).
The quote is on main in #4598. Items pricing, discount authoring and the dish-discount warning belong
to their own slices. Lane N's open #4581 changes sent rows. Build on main and keep both changes on rebase.

- [ ] Add `getDraftPreview(partyId, billId, options?)` in `apps/till/src/api/drafts-api.ts` using
  #4598's GET and reply. Let `state/table-draft-preview.ts` keep one passive read in flight and
  follow changes to the saved draft or bill. Quote only a nonempty saved draft with a possible
  set menu. Check the bill's recorded copies, the screen's `menus` for set-menu members including
  ended periods, and any folder dish already in the draft. Match party, bill, draft id and
  revision, and both the shown `PartyBill.revision` and lines revision to the quote. Use the
  screen's routing revision for our draft and the displayed id and revision for another person's
  matching bill edit. Clear the quote on edits or scope changes. A new matching revision may quote
  again. Keep the payment and sending paths independent.
- [ ] `state/table-set-menu-bill.ts` builds one display from `PartyBill` and matching `TabLine`
  rows or the current quote. Use `PartyBill.total` for saved charges and the box's `total` for
  projected charges. Join by saved line id or by draft line id and portion number.
  Count each extra once. A covered link, including its place, decides “in menu”. Use saved copy
  terms, dish order and the menu's listing order from
  the zone's ordered menu members, falling back to the saved copy order for an absent kind. Reuse
  `menusWithCopies`, `tabLineGross`, and the course and money formatters. Partial payments affect
  the existing amount due. Bill still shows the full charge.
- [ ] Keep today's local row and foot estimates while a quote is pending or refused, using
  `PartyBill.total` as their saved base. If a saved set menu exists, the switch stays available. Bill includes every ordered dish,
  including the current draft, and uses the same estimate as the foot until a matching quote
  arrives. Unsent dishes carry “not sent yet”. Send can still proceed. When the active grouping has no set menu,
  show Courses alone and retain the existing inexact notice if needed. Any bill change starts on
  Courses. Use the approved §2a view switch below the bill picker and reuse the existing phone
  controls (watcher, 28 November 23:33 CET). Lanes N and C own the three-button layout.
- [ ] Put switch markup, token styles and the Comp choice in `screens/table-set-menu-views.ts`.
  Keep the screen within its 7,500-line cap by removing its old summary, the summary's
  `help.order.set_menus` badge, menu-price helpers and markup it hands to the new file. Reuse the
  table's button-group pattern. Replace the tags in `widgets/basket.ts`, `draft-row.ts` and `sent-orders.ts`
  with Courses prices here. Counter keeps its own display. Replace `widgets/set-menu-summary.ts`
  with `widgets/set-menu-bill-view.ts` for the disclosures, free and unsent places, note, rows and
  total. Register the shared `info` icon and rotate the existing down chevron to point up.
  Leave `data-draft-preview` unused.
- [ ] The owner chose “Comp on the row (Recommended)” (watcher, 28 November 21:43 CET).
  Put Comp where dish actions appear on saved set-menu rows in Bill. Courses lists
  dishes by course. The watcher directed the removal of duplicate menu rows from Courses in
  Lane E’s `questions.md` on 29 November at 04:09 CET. Leave the
  fold button and the whole-bill discount action separate. Use the existing line adjustment
  and its open-bill check. At 21:46 the owner asked for the total of all dishes ordered.
  The watcher gets the English light Bill picture before the PR goes to Lane P.
- [ ] Run red in `till-app-set-menus.test.ts`: a saved draft with a €14 menu and €2 extra shows
  +€2 in Courses and €16 in Bill and the foot. Hold an old reply across a bill or revision change
  and refuse the next one. Check the fallback, Send, and no read on a bill with no possible menu.
  The existing server test owns real quote-to-Send parity. In `table-set-menu-bill.test.ts` check
  portion joins across two draft lines and the sum to Total. Move the summary's cases
  and axe checks to `set-menu-bill-view.test.ts` and `.a11y.test.ts` for order, disclosure, six/seven
  menus, free places, options and charged cancellation. Keep Comp targeting and the partly paid
  display checks in the screen tests. Run the changed suites, Server guide guards and unchanged
  fiscal goldens. Update the EN/ES table guides and backlog and run the normal push hook.

Estimate including strings and guides is +540/−190 product and +260/−120 tests. Move display and
request work out of the screen and check `scripts/product-file-size.test.ts`. Compare the build at
390 px, upright and wide in both themes and languages. Lane P reviews the pictures before the owner
sees them. The owner lands after the visual OK and green current-head CI.
