# Till Browser Back: table, bill and menu (A1766 slice 1)

**Goal.** Open a table and its bill from its address. On a phone, Back from New order returns to
Order, then to the opening screen. Follow the [design](../specs/2026-12-01-till-browser-back-design.md).
Pay, Split and the receipt come in slice 2. Dialogs and full-screen overlays come in slice 3.

**Baseline.** Chromium at 390 px showed New order at `/till/tabs/order`, then Back went straight
to Floor. Current main omits the ids at `/pos/tabs/order`, including after launch and sign-in resume.
The exact bare address remains unconfirmed.

1. **Move the address code first.** Extract `#writeUrl`, `#onHistory`, `#setActiveTab`,
   `#restoreDestination`, `#pushDrill` and `#popDrill` to `apps/till/src/till-navigation.ts` in a
   behavior-preserving commit. Reuse `UrlStateController` and `NavigationGuard`. Keep screen checks,
   loads and draft handling with `till-app.ts`. Run existing tab, destination and draft leave cases
   before and after the move. Keep new routing in the extracted file and `till-app.ts` within 25,250 lines.
2. **Name and reopen the same bill.** Add table, bill and pane to shared `tillPath` in `navigation.ts`.
   Extend the opening Floor or Counter address with `/table/<id>/bill/<working-order-id>`, including
   on wide tills. Write after a successful open. Replace on bill switch or sign-in resume. Clear the
   three fields together when leaving. Resolve the table before ordinary tab or Find a bill routing,
   retaining Find a bill as the preceding entry when it opened the table. After sign-in and the
   floor read, reuse table opening. Check zone scope, party and the named open or placed bill before
   reading that bill. Preserve the session/visit checks. Replace a stale, refused or old unqualified
   `/pos/tabs/order` link with the permitted Floor, or the device's home if unavailable.
3. **Record phone panes.** The app owns `/pane/menu`, separate from `view` for destinations. Use the
   existing initial choice on an ordinary open. If it starts on New order, push Order then New order.
   A link or reload restores the named pane without a push. Bill switches and passive narrow-view
   changes replace the pane. Menu, Order and table-to-Floor clicks apply after the guard accepts.
   Keep focus and Floor saves. Move view scroll and focus work to `screens/table-view-scroll.ts`
   to make room in `screens/till-table-order-screen.ts`.
4. **Use history from app buttons.** Wire Order Back and Floor, the Counter return link and
   destination Back/Close, including Hours and Hours approval. Use the guard's epoch and saved
   parent index. Back follows one parent, while Floor leaves the table flow for its opening
   screen. From a direct link, replace with the parent screen. Browser traversal restores an
   accepted route without pushing. Internal cleanup still clears its screen directly.

**Tests.** Run new cases red first in `till-app-open-table.test.ts` and `till-app.test.ts`.
Cover a wide open, restoring the second of two bills after sign-in and on Forward, stale and
out-of-scope fallback, phone foot buttons and real Back/Forward, app Back from a pushed step and
from a link, Keep editing, and clearing table fields on departure. Keep the existing browser Back
Keep case. Check the bar and Find a bill entry paths and the two direct address cases in
`till-app-boot-and-counter.test.ts` and `till-app-kitchen-note.test.ts`. Replace the synthetic
`apps/till/test/order-address.ts` setup in its six callers with real table opens, preserving cases
that need an unseated table or no bill. Find Back callers with `rg` and share the wait for accepted
navigation where needed. Spy on history writes, run changed files and record the 390 px trip.

**Docs and size.** Update `docs/developers/design-system.md` and the en/es `table-service.md`
`#service-steps` guides. Record the remaining slices in `docs/backlog.md` when this ships. Observe
both file caps and lower them if the size guard calls for it. Expect 150–200 moved product lines,
170–260 additional product lines and 240–350 test lines. Use the push hook and one Claude run-it review.
