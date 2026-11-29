# Edit booking window implementation plan

Press **Cancel** in **Edit booking** to leave without saving the draft or cancelling the booking.
The editor uses the standard desktop width and fits the phone screen. The owner chose “Land; fix
the window next (Recommended)” at 16:17 CET on 29 November 2026, recorded by the watcher in
Lane I’s `questions.md`.

## Change and check

1. In `packages/bookings/src/dashboard/booking-form.unsaved.test.ts`, open Edit from the bookings
   list, change Notes, click the footer Cancel, and wait for the close event. Reopen the booking
   and check that the saved Notes are back and no write was sent. In `booking-form.test.ts`, check
   the Edit window’s rendered desktop width against the standard modal width. Run both cases and
   watch them fail on the missing button and the narrow window.
2. In `packages/bookings/src/dashboard/booking-form.ts`, render Edit in `wt-modal size="standard"`
   and use the same form fields and event handlers for Add and Edit. A local choice between the two
   fixed tag names keeps Add on its existing `wt-dialog`. Place Cancel in the footer’s `cancel` slot
   and use `requestClose("cancel")` through the existing draft guard. Disable Cancel during a
   write. Add `action.cancel` in `packages/bookings/src/dashboard/strings.ts`. Keep the current
   save, field refusal and booking actions. Update existing editor selectors where they name the
   old host tag, keeping the assertions intact.
3. Add one line about leaving an edit without saving in the English and Spanish
   `apps/server/src/guide/{en,es}/table-service.md`. A857 was removed when #4681 landed, and the
   window follow-up has no separate backlog entry. Run the changed booking browser files, the
   existing validation, save and accessibility cases, and the guide checks. Capture before and
   after at 390 and 1440 px in both themes and languages, with the same booking and refusal as
   #4681. Include the comparison in the PR and keep the screenshot files outside Git.

Estimate 25–45 production lines and 35–55 test lines, plus the guide lines. Complete the branch
through the regular review and CI gates. The 16:17 note waives a separate owner picture review.
