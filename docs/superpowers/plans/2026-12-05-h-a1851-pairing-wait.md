# A1851 Part 1 — let a device wait for the dashboard

[Approved design, Part 1](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-1--asking-before-the-dashboard-is-ready-decision-3-frame-d2)

Press **Ask to pair** on a device before opening the dashboard. The till shows where to open
**Add a device**. When the dashboard opens it, the till shows its pairing number with the
name already entered. **Start over** returns to the name form and stops waiting.

## Server

- [ ] In `apps/server/src/device-api.test.ts`, exercise the public route with the mounted pairing
  window. Expect exactly `{ open: false }` when shut and `{ open: true }` on an active hold.
  Check `Cache-Control: no-store`, no cookie, and no new join row. Show that reaching the read
  limit leaves the full existing 30-attempt allowance for the join POST. Run the new cases
  first and see them fail for the missing route.
- [ ] In `apps/server/src/device-api.ts`, add `GET /api/device/join/window`. Read only
  `pairingMode.isOpen()` from the same venue-wide holder the POST uses. Use a separate fixed
  counter in `enrol-rate-limit.ts`, reusing its steady-minute logic, and return 429 at 600 reads
  per minute. At two seconds between checks that allows 20 devices, twice the current pending
  cap of 10. The read supplies no proof, creates no request and uses no database. Leave
  the POST's opening check before the write, dev auto-approval and manager number check in
  place. Register the new read in both `till-api.session-person.test.ts` and
  `till-api.profile-actions.test.ts`.

## Till

- [ ] In `apps/till/src/screens/till-enrol-screen.test.ts`, drive a closed POST through the
  actual screen. Assert the waiting text, closed reads with exactly one POST, and one new POST
  with the original name after an open reading. Cover a window that shuts between the read and
  the POST, a non-window refusal, and Start over while a read is pending. Run the new assertions
  against the current screen before implementation.
- [ ] Add `pairingWindow(options?: ReadOptions): Promise<{ open: boolean }>` in
  `apps/till/src/api/device-session-api.ts` and pin the bodyless GET in `api/client.test.ts`.
  In `till-enrol-screen.ts`, keep the initial POST and enter the d2 state on
  `device.pairing_closed`. Use a timeout two seconds after each settled check, with one active
  check and the existing five-second bounded-read pattern in `state/kitchen-entry-counts.ts`.
  Start over and detach cancel the wait. Allow an already-sent automatic POST to finish before
  starting over. A closed POST resumes the wait, a failed read tries again, and an accepted
  POST enters the existing number and approval flow. Other POST refusals use the existing form
  handling, with the shared F22 sentence for the three specified codes.
- [ ] Render d2 with the shared spinner, status text and button. Localise the new text and the
  **Ask to pair** action in `i18n/strings.ts` and the F22 sentence in `i18n/codes.ts`. Preserve
  the separate draft-leave behavior and update its existing assertions in
  `till-enrol-screen.unsaved.test.ts`. Run the enrolment accessibility cases in
  `till-enrol-screen.a11y.test.ts` for d2 in both themes. Part 2 keeps the name, number and
  ended screen redesigns. Parts 3–6 keep the dashboard, devices guide and print-agent changes.

Run the named Server and Till files through their package Vitest commands, plus the unchanged
fiscal and menu gates named in the queue. Open d2 at 390 px and till width, in light and dark,
English and Spanish, and put the captures beside frame d2 with differences listed. Update the
A1851 backlog line after Part 1 works. Keep the work in one PR with two Claude run-it reads.
Estimated additions are 120–150 product lines and 150–200 test lines.
