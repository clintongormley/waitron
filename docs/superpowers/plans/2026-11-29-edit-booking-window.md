# Edit booking window implementation plan

Press **Cancel** in **Edit booking** to leave without saving an edit. The window uses the
standard desktop width and fits the phone screen. The owner chose “Land; fix the window next
(Recommended)” at 16:17 CET on 29 November 2026, recorded by the watcher in Lane I’s `questions.md`.

## Change and check

1. In `packages/bookings/src/dashboard/booking-form.unsaved.test.ts`, open Edit from the list,
   change Notes, click the footer Cancel and wait for the close event. Check that the mounted
   input went back to its saved value, there is no discard question and the browser sent no write.
   In `booking-form.test.ts`, measure the native dialog at a desktop viewport and expect 672 px,
   matching `wt-modal.test.ts`. Run both tests and watch each fail for the expected reason.
2. In `packages/bookings/src/dashboard/booking-form.ts`, use one `wt-modal size="standard"` for
   the shared Add and Edit form. Add a footer Cancel to both using the `cancel` slot, translated
   through `action.cancel` in `strings.ts`. Call `requestClose("cancel")` on the modal to reuse the
   draft guard. Disable the button during a write and assert this in the existing pending-write case.
   Change `writeCompletion().succeeded()` to find `wt-modal` when calling `closeAfter("saved")`.
   The existing accepted-write cases cover closing Add and Edit. Keep booking actions on the list,
   validation and field refusals on their existing paths.
3. Point the existing browser tests at `wt-modal` and identify Save by its own selector.
   Keep the existing assertions and run those files plus `bookings-screen.test.ts`, which covers
   focus returning to Table on refusal. The English and Spanish `apps/server/src/guide/{en,es}/table-service.md`
   each get one sentence naming the scope of **Cancel** inside **Edit booking**. Run the guide checks.
4. Use the #4681 capture as the before image and show the same Edit booking in the after image.
   Include before and after pictures of Add and Edit on desktop. Also check Spanish at phone
   width in dark mode. Keep the screenshots outside Git. The 16:17 note waives a
   separate owner picture review.

Estimate 20–35 production lines and 30–45 test lines, plus the guide lines. Complete the branch
through the regular review and CI gates. The watcher cleared this shared form change for Add
and Edit at 17:28 CET on 29 November 2026, recorded in Lane I’s `questions.md`.
