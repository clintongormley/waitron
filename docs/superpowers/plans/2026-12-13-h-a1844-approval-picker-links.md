# A1844 · Open a chosen day in another tab from To approve

## Reuse search

- `rg -n 'picker\(|openDay|finishedDayHref|#restoreDay|writeStep' apps/dashboard/src/{screens,state}`
  found the shared `ManagerDayEditor.picker` and the saved Finished days address. Extend the
  picker with an optional link and use one address function for both controls on To approve.
  Reuse its existing day read, editor, navigation guard, address restore and close logic.
- `rg -n 'leftToBrowser|data-own-click|href' packages/workforce/src/hours-ui/hours-approval-queue.ts packages/ui/src/app-links.ts packages/ui-core/src/components/wt-button.ts`
  found the guarded link pattern. Use the existing `wt-button` with `href` and `leftToBrowser`.
  The shared button controls availability and native focus. Keep the picker’s existing click handler.

## Result and design

A manager can choose a worker and date on **To approve** and open **Open day to propose a change**
in another tab using Ctrl-click, Cmd-click, middle-click or the browser’s link menu. A plain click
or Enter opens the same editor in place. Back in the original tab keeps the picker selection.
Closing the editor in a new tab reveals To approve. This is one slice of [the owner’s 4 December
decisions D1 and D2.1–4](../specs/2026-12-04-items-open-as-links-design.md).
Opening a day from Hours and Edit on correction requests are separate slices.

**Current design.** Use To approve as drawn on main under the [7 December undrawn-screen rule](../../../DESIGN.md#screens-with-no-approved-drawing).
[Round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817),
approved 2 December, uses one set of Hours views. The approved My hours frame is for the worker’s
page. Keep the existing chooser, button appearance and editor layout on To approve.

**Pieces used.** `manager-day-editor.ts` supplies the chooser’s `wt-combobox`, date `wt-input` and
`wt-button`, and opens `attendance-correction-dialog.ts`. `hours-approval-queue.ts` keeps the
cards and day formatting. `ListRefusalActions` in `list-refusal-actions.ts` keeps saved-link
refusals below the list heading. Reuse the current English and Spanish label.

## Build and verify

1. Start red in `manager-day-editor.test.ts` for the native link, browser-owned modified clicks and
   the in-place plain click. Keep the existing button case for callers without an address.
   In `dashboard-app.attendance.test.ts` extend the Back and draft case to run from the picker and
   a Finished days row. Assert one history entry, the named day, draft protection and focus back
   on the picker. In `hours-approval-screen.test.ts` check when a picker selection gets an address,
   keep the empty-day proposal assertion and check the address stays on the list after a refused
   picker read or Edit on a correction request.
2. In `apps/dashboard/src/state/manager-day-editor.ts` add optional `openDayHref` to `DayPicker`.
   Pass it to `wt-button` and set `data-own-click` only for a link. Leave modified gestures to the
   browser and prevent native navigation on a plain linked click before calling `openDay`. In
   `apps/dashboard/src/screens/hours-approval-screen.ts` turn `finishedDayHref` into a common address
   function of person and date. Supply it to the picker only for a complete choice with a valid date.
   In `#edit`, give correction-request edits a distinct `"request"` source and keep `"picker"` for
   Open day. Only `"finished"` runs the finished-day check or refreshes the queue on refusal.
   `"picker"` and `"finished"` write the history entry after a successful read. `"request"` keeps
   its existing correction-item check. A failed picker read leaves the current address in place.
3. Rerun those suites and the approval accessibility and unsaved suites. Run the unchanged Lane H
   fiscal and published-menu gates. Open the picker in a second Chromium tab and capture To approve
   and the editor in English and Spanish, at 390 and 1440 px in both themes, for Lane P. Update
   `docs/backlog.md`, the shared pieces and design system entries, and the English and Spanish staff
   guides. In the PR, note that the native link activates with Enter and a new tab has a fresh picker
   after closing. Expect 20–40 added product lines and 55–95 added test lines, plus documentation.
