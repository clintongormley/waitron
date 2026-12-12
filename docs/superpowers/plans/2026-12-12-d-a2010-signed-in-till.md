# A2010 · Open You from the signed-in till menu

Use the repository's test-first workflow and the [account-section spec][spec] §§1–3 and 7.

Staff on a till or handheld open More, then their name, to reach You. The first layer
keeps clock actions. You shows their name and email, My hours and My schedule where
available, Change PIN, Language and Phone. This device keeps its other controls.
Set someone's PIN, kitchen, dashboard and mail changes belong to the other cuts.

**Current design.** DESIGN.md, Current drawings → You, 11 December: t1 and t4 (More),
t2 and t5 (You), t3 (current PIN). These supersede the 1 December More drawing for
Your time and Language. A1979's count stays on My hours and moves from Your time to
the person's name row, before the chevron, following the watcher's 12 December
04:19 note. Offer the count in the spoken name. Show the difference in the pictures.

**Pieces used.** The current sheet and back focus from `widgets/floor-menu-layers.ts`,
operator status and initials from `widgets/floor-clock-controls.ts`, and the badge
and My hours action already used by `widgets/floor-bar.ts`. Use `wt-menu-row` for
rows, the existing `wt-language-chooser` for Language, and the visit's `wt-input`,
`wt-top-bar`, `wt-full-screen-panel`, `till-numeric-pad` and `widgets/pin-dots.ts`
for Phone and PIN. Dates and times keep their current formatters.

1. In `apps/till/src/widgets/till-shell-menus.ts` and `floor-menu-layers.ts`, make
   the existing name and status row open the You layer and restore focus on Back.
   Reuse My hours and My schedule actions and clock gates. PIN and Phone open the
   shared editors. Move the same language chooser into You. The shell's own details
   read runs on opening You, with the current person's id, and discards a late
   answer when that person or session changes.
2. In `apps/server/src/till-session-routes.ts` and Till's `api/device-session-api.ts`,
   extend the existing device-proven GET session response with nullable email and
   telephone for its own signed-in person. Keep the existing visit answer in this
   cut. Reuse the current phone and PIN writes. Extract the existing PIN and phone
   views and handlers from `screens/till-account-visit-screen.ts` into
   `screens/till-own-account-editor.ts`, with callbacks to return to either host.
   Use the app's normal sign-out after PIN success because the write ends that
   session. Phone Save returns to You with the saved value. Keep only the event
   wiring in capped `till-app.ts`, moving equivalent glue out if needed.
3. Add failing cases before editing production. `till-shell.test.ts` owns the
   count with and without schedule, its spoken label, and focus on return.
   `till-app.hours.test.ts` owns navigation, own details, and save/exit from the
   full sign-in. `till-lock-screen.test.ts` keeps the visit's existing assertions
   for the shared code. `till-api.session-resume.test.ts` proves that the stored
   email and phone belong to the matched open session. Focused runs cover those
   files and affected attendance and menu tests that already open Your time.
4. Update English and Spanish staff guides, the A2010 backlog entry and the working
   time wording that names Your time. Show More, You and PIN at 390 and 1440 px in
   both languages and themes. Send the comparison to Lane P. Two run-it reviews
   cover the change to a signed-in session response and its use in the till.

Expected size is 250–300 added product lines, about 130 test lines and no new test
support. Most lines moved from the existing visit are intended for reuse.

[spec]: ../specs/2026-12-11-a2010-account-section-design.md
