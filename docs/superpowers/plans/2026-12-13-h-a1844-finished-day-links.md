# A1844 · Open finished days from To approve

A manager can follow a **Finished days** link to a worker’s day in the existing editor over **To
approve**. Enter and a plain click open it in place. The browser’s new-tab gestures leave the
original list in place. Back closes the editor. A saved link can still open the day after approval,
as the picker can. This slice follows the owner’s [4 December decisions D1 and D2.1–4](../specs/2026-12-04-items-open-as-links-design.md).
Links from Hours, the person and date picker, and Edit on correction requests come later.

**Current design.** Use the To approve and editor views on main under the owner’s 7 December
[undrawn screens rule](../../../DESIGN.md#screens-with-no-approved-drawing). Round 13 of the
[one-of-each spec](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817),
approved 2 December, uses one set of Hours views. The My hours dashboard drawing is for a different
page. Keep the existing Finished days row with its chevron under DESIGN.md’s List rows rule.

**Pieces used.** `hours-approval-queue.ts` keeps the card, names, date and time formatting, duration,
notice and row. Its ghost `wt-button` already accepts `href`. `ManagerDayEditor` keeps the picker,
editor, draft guard and focus return. Use `UrlStateController`, `DialogEntryHistory` and
`leftToBrowser` for the address and native link gestures.

1. Start red in `apps/dashboard/src/dashboard-app.attendance.test.ts`. Check the row’s native link,
   the worker and date opened by a plain click, and Back. Check that Back to a Staff person keeps
   that address. A fresh mount on the saved address opens the day after it leaves the queue, and
   closing returns to To approve. An own-day address shows a refusal and clears the item address.
   Exercise the saved address in the existing no-permission case and keep its no-request assertion.
   In the same app harness, check that Keep on Back preserves the draft and address and Discard
   closes the editor. In `apps/dashboard/src/screens/hours-approval-screen.test.ts`, extend the
   existing case for a day that gained a request to check that its refusal leaves the list address.
   In `packages/workforce/src/hours-ui/hours-approval-queue.test.ts`, check that a modified click is
   left to the browser and that callers without the link callback still draw a button.
2. Register `/time-corrections/person/{personId}/day/{date}` in `apps/dashboard/src/navigation.ts`.
   Add optional `finishedDayHref` to `packages/workforce/src/hours-ui/hours-approval-queue.ts`.
   Mark the `wt-button` with `data-own-click`. Leave modified clicks to `leftToBrowser` and prevent the
   default navigation before emitting the existing edit event on a plain click. The link uses
   native Enter activation. Only `apps/dashboard/src/screens/hours-approval-screen.ts` sets the
   callback. Open through the current finished-day check, preserving the opener, then `writeStep`
   both address words. Leave an already open matching day alone during address restore and record
   the editor’s association with the address once the write succeeds. Resolve saved addresses only
   on To approve, once lookups first arrive on each start and on Back/Forward, through the picker’s
   guarded day read. Ignore a read superseded by an address change. Show own-day, invalid-date or
   read refusals in the existing action line and clear both words only on To approve. In the
   existing editor close callback, close the address only for the same open day on a connected
   screen. Clear the association before a reset or an address-driven close. Reuse refusal wording
   where it fits, with English and Spanish dashboard strings for any new refusal.
3. Rerun the focused Dashboard and Workforce cases, including their approval accessibility suites.
   Open the link in another Chromium tab and inspect English and Spanish at phone and desktop
   widths in both themes. Send pictures to Lane P. Update the shared pieces list, design system,
   A1844 backlog and English and Spanish staff guides. Run the unchanged Lane H fiscal and
   published-menu gates. Allow 95–145 added product lines and 95–145 added test lines, plus docs.
