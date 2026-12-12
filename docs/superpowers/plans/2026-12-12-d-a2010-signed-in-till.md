# A2010 · Open You from the signed-in till menu

Use the repository's test-first workflow and the [account-section spec][spec] §§1–3 and 7.

Staff on a till or handheld open More, then their name, to reach You. More keeps
clock actions. You shows their name and email, My hours and My schedule where
available, Change PIN, Language and Phone. This device keeps Theme and its other
settings. Manager PIN, kitchen, dashboard and mail belong to their own cuts.

**Current design.** DESIGN.md, Current drawings → You, 11 December: t1/t4 (More),
t2/t5 (You), t3 (current PIN). These supersede the 1 December More drawing for
Your time and Language. The 10 December A1975 m1 drawings and its PR 2 plan keep
Your time and remove subtitles. Confirm with the watcher that A2010 governs the
account rows and This device's subtitle while A1975 governs the sheet treatment.
Under the watcher's 12 December 04:19 note, show A1979's amber count on the name
row before its chevron and keep it on My hours. Send pictures of the moved count
for the owner's decision before landing. The limited visit keeps the s3 heading.

**Pieces used.** Reuse the sheet and Back focus from `widgets/floor-menu-layers.ts`,
operator status and initials from `widgets/floor-clock-controls.ts`, and the badge
and My hours action already used by `widgets/floor-bar.ts`. Both surfaces use
`wt-menu-row` and the visit's row-to-language-chooser flow. The shared editors
use the visit's `wt-top-bar`, `wt-full-screen-panel`, `wt-input`, `till-numeric-pad`
and `widgets/pin-dots.ts`. Reuse the till read notice and its Retry for details.
Time and dates keep their current formatters.

1. In `widgets/till-shell-menus.ts` and `floor-menu-layers.ts`, turn the operator
   line into one button keyed to You. Keep clock buttons beside it. Include the
   count in its spoken name and return focus on Back. Use the existing hours and
   schedule actions and gates. Share the two groups of rows with the visit.
   Translate This device's “Theme, settings, report a problem” in the Till catalogue.
2. On opening You, use the device-proven GET session read by person id. In Server's
   `till-session-routes.ts` and Till's `api/device-session-api.ts`, include nullable
   email and telephone for the signed-in person's own session. Distinguish an
   empty phone from a failed read. A refusal keeps private values hidden and the
   existing session handling in charge. On a read failure show Retry, with Phone
   unavailable until the value loads. Discard replies for an old person or session.
3. Move the visit's settings editors from `till-account-visit-screen.ts` to
   `till-own-account-editor.ts`. Keep the signed-in locale write behind the app's
   existing leave guard. Run the sign-out variant of that guard before opening
   Change PIN. Once the PIN write ends the server session, use local sign-out and
   show the existing PIN changed notice in `till-lock-screen.ts`. Pass the current
   person and callbacks from `till-app.ts` through `till-shell.ts`. Keep editor
   state and handlers in the editor and menu host so the app stays within its cap.
4. Write failing checks first. `till-shell.test.ts` owns the count with and without
   schedule, spoken name and Back focus. `till-app.hours.test.ts` owns navigation,
   details read and retry, Phone save and PIN exit. `till-app.unsaved-changes.test.ts`
   owns cancelling before a PIN change with an unsaved draft. Keep visit assertions
   in `till-lock-screen.test.ts`. `till-api.session-resume.test.ts` owns account
   values and the matching session. Update the old path in `till-shell.device-zones.test.ts`.
5. Update the two staff guides, working-time wording, backlog and the shared-piece
   docs. Compare More, You and PIN at 390 and 1440 px, in both languages and themes.
   Lane P reads the comparison. Two finish reviews cover the session change.

Expect about 280 added product lines, about 140 removed and about 150 test lines.
The parent estimate of 130 omitted the editor move, signed-in details and badge.

[spec]: ../specs/2026-12-11-a2010-account-section-design.md
