# Till Browser Back: table, bill and menu (A1766 slice 1)

**Goal.** Open a table and its bill from its address. On a phone, Back from New order returns to
Order. Back from the table returns to the screen that opened it. Follow the [design](../specs/2026-12-01-till-browser-back-design.md).
Pay, Split and the receipt come in slice 2. Dialogs and full-screen overlays come in slice 3.

**Baseline.** Chromium opened New order on bill `wo-7` at `/pos/tabs/order`, with one push.
Before #4913, at 390 px, it opened at `/till/tabs/order` and Back went straight to Floor. Starting
at `/pos/`, signing out and resuming still omitted the ids. The exact bare address remains unconfirmed.

1. **Move the existing address handling first.** In a behavior-preserving commit, extract
   `#writeUrl`, `#onHistory`, `#setActiveTab`, `#restoreDestination`, `#pushDrill` and `#popDrill`
   into `apps/till/src/till-navigation.ts`. Leave screen checks, loads and draft handling with
   `till-app.ts`. Reuse `UrlStateController`, `NavigationGuard` and `navigation.ts`'s `tillPath`.
   Run existing tab, Floor, destination and draft refusal cases before and after the move.
2. **Name and reopen the same bill.** Extend the opening Floor or Counter address with
   `/table/<id>/bill/<working-order-id>` so the primary tab is permitted on wide tills too. A
   write leaving the table clears the table, bill and pane together. Write after a successful
   open. Replace when switching bills or resuming after sign-in. Restore a named table before
   ordinary tab routing, once sign-in and the device's floor read allow it. Reuse the table-open
   path, checking that the table is in scope and its current party has the named open or placed
   bill before querying that bill. Retain the session/visit checks through the load. A stale or
   refused link replaces the entry with the permitted Floor, or the device's home if unavailable.
3. **Make the controls follow Back.** New order adds `/pane/menu`, separate from `view` for
   Schedule and other destinations. On an ordinary phone open that starts on New order, push
   Order then New order. A link or reload restores the pane in the address, even for a bill with
   dishes, with no added step. Bill switches replace with the pane the screen shows. Move the
   existing view scroll and focus work to `screens/table-view-scroll.ts` to make room in
   `screens/till-table-order-screen.ts`. Menu and Order buttons request a guarded route change.
   Apply the screen only after acceptance, including a tab click leaving a table. Resizing and
   passive view changes add no step. Keep the existing Floor saves and destination permission checks.
4. **Traverse from app buttons.** Wire Order Back and Floor, the Counter return link and the
   destination Back/Close buttons, including Hours and Hours approval. Use the existing guard's
   epoch and saved parent index for each pushed step. Back follows one parent, while Floor leaves
   the whole table flow for its opening screen. A direct link has no such parent in the current
   page, so replace with its parent screen. Browser traversal restores an accepted route without
   pushing. Internal cleanup still clears its own screen without initiating Back.

**Tests.** In `till-app-open-table.test.ts`, run new cases red first. Cover one address on a wide
open, restore the second of two bills after sign-in and on Forward, and replace a stale or
out-of-scope link without a by-bill read or seating. Drive the phone's buttons and real Back and
Forward. Exercise the app Back of a pushed destination and of a direct link. In `till-app.test.ts`,
keep “restores browser Back before asking and keeps the mounted request on Keep” and add Keep
editing on a table-to-Floor click. Verify tab change, destination and sign-out clear table fields.
Use history write spies. Run changed files and record the 390 px trip for the owner.

**Docs and size.** Update `docs/developers/design-system.md` and the en/es `table-service.md`
`#service-steps` guides. Record the remaining Pay and dialog slices in the till section of
`docs/backlog.md` when this ships. Keep both capped files within their limits, lowering recorded
limits if the size guard calls for it. Expect 150–200 moved product lines, 170–260 additional
product lines and 160–240 test lines. Run focused browser checks and the push hook, with one Claude
run-it review as the queue directs.
