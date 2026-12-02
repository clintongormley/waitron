# Till Browser Back: table, bill and menu (A1766 slice 1)

**Goal.** Open a table and its bill from its address. On a phone, Back from New order returns to
Order, then to the opening screen. Follow the [design](../specs/2026-12-01-till-browser-back-design.md).
Pay, Split and the receipt come in slice 2. Dialogs and full-screen overlays come in slice 3.

**Baseline.** Chromium at 390 px showed New order at `/till/tabs/order`, then Back went straight
to Floor. On current main, launch and sign-in resume wrote `/pos/`, `/pos/tabs/floor` and
`/pos/tabs/order`, with no table or bill ids. The reported bare `/till/tabs` did not reproduce.
Say so in the behavior PR, and record that Back follows the opening screen as the spec says.

**Clearance.** Claude reviewed the plan and its fixes. The watcher cleared it with the changes
below on 2 December at 06:37 (Lane K `questions.md`). The owner's session, waitron-4b
(`634843c1-c90d-4865-8df4-6df4ace8ef74.jsonl`), records “ok … all as proposed” at 14:26:48 and
“go” to moving the address code at 14:34:26 on 1 December. Allow three hours for each PR.

1. **First PR, move the existing code.** Extract `#writeUrl`, `#onHistory`, `#setActiveTab`,
   `#restoreDestination`, `#pushDrill` and `#popDrill` to `apps/till/src/till-navigation.ts`.
   Move table pane scroll and focus into `screens/table-view-scroll.ts`. Reuse `UrlStateController`
   and `NavigationGuard`. Keep screen checks, loads and draft handling in `till-app.ts`.
   Run existing tab, destination, draft leave and pane scroll cases before and after both moves.
2. **Second PR, name and reopen the same bill.** Add table, bill and pane to `tillPath` in `navigation.ts`.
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
   Keep focus and Floor saves.
4. **Use history from app buttons.** Wire Order Back and Floor, the Counter return link and
   destination Back/Close, including Hours and Hours approval. Use the guard's epoch and saved
   parent index. Back follows one parent, while Floor leaves the table flow for its opening
   screen. From a direct link, replace with the parent screen. Browser traversal restores an
   accepted route without pushing. Internal cleanup still clears its screen directly.

**Tests.** Keep `url-state.test.ts` and `navigation-guard.test.ts` testing their own code. Till tests
check the address, push or replace, and the fallback screen. Run new cases red first in
`till-app-open-table.test.ts` and `till-app.test.ts`. At 390 px watch every address written on the
trip and fail on a bare `/pos/tabs` or a dropped table during its flow.
Cover a wide open, restoring the second of two bills after sign-in and on Forward, stale and
out-of-scope fallback, phone foot buttons and real Back/Forward, app Back from a pushed step and
from a link, Keep editing, and clearing table fields on departure. Keep the existing browser Back
Keep case. Check the bar and Find a bill entry paths and the two direct address cases in
`till-app-boot-and-counter.test.ts` and `till-app-kitchen-note.test.ts`. Replace the synthetic
`apps/till/test/order-address.ts` setup in its six callers with real table opens, preserving cases
that need an unseated table or no bill. Review the 85 `back-to-floor` sites across 16 test files.
Share the wait for accepted navigation where needed. Spy on history writes, run changed files
and record the 390 px trip.

**Back test files.** Under `apps/till/src/`, the `till-app-*.test.ts` suffixes are `parties`,
`table-service`, `split-table.reads`, `split-table`, `split-table.snapshot`, `bill-payments`,
`table-unsent`, `menu-timetable`, `late-send`, `dining`, `device-zones` and `adjustments`.
Also `till-app.test.ts` and, under `screens/`, `till-table-order-screen.test.ts` and its
`.loading.test.ts` and `.action-panel-layout.test.ts` siblings.

**Docs and size.** In the second PR, update `docs/developers/design-system.md` and the en/es
`table-service.md` `#service-steps` guides. Observe both caps and lower them if the size guard
calls for it. Expect 150–200 moved product lines in the first PR, 170–260 additional product lines
in the second, and 240–350 new test lines plus about 85 caller edits. Use the push hook and one
Claude run-it review for each PR.
