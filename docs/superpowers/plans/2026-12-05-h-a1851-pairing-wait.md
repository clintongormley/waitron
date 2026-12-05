# A1851 Part 1 — let a device wait for the dashboard

[Approved design, Part 1](../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-1--asking-before-the-dashboard-is-ready-decision-3-frame-d2)

Press **Ask to pair** on a device before opening the dashboard. The till shows where to open
**Add a device**. When the dashboard opens it, the till shows its pairing number with the
name already entered. **Start over** returns to the name form and stops waiting.

## Server

- [ ] In `apps/server/src/device-api.test.ts`, exercise the public route with the mounted pairing
  window. Expect exactly `{ open: false }` when shut and `{ open: true }` on an active hold.
  Check `Cache-Control: no-store`, no cookie, and no new join row. Make more than 30 reads in
  one minute, then show that the first legitimate POST can still create a request. Run the
  new cases first and see them fail for the missing route.
- [ ] In `apps/server/src/device-api.ts`, add `GET /api/device/join/window`. Read only
  `pairingMode.isOpen()` from the same venue-wide holder the POST uses and set
  `Cache-Control: no-store`. The client checks once every two seconds at most. The box uses
  no shared read quota, so one caller cannot spend everyone else's allowance. The read supplies
  no proof, creates no request and uses no database. Keep the POST's 30-attempt limit, opening
  check before the write, dev auto-approval and manager number check. Register the read in
  `till-api.session-person.test.ts` and `till-api.profile-actions.test.ts`.

**Shared window.** Printers' **Add an agent** opens the same window and can advance d2 to its
number. The pairing number belongs in **Devices**. If the last hold closes before a manager
pairs the device, its existing ended screen offers **Try again**.

## Till

- [ ] In `apps/till/src/screens/till-enrol-screen.test.ts`, drive a closed POST through the
  actual screen. Assert the waiting text, closed reads with exactly one POST, and one new POST
  with the original name after an open reading. Cover a window that shuts between the read and
  the POST, a non-window refusal, and Start over while a read is pending. From the ended screen,
  assert that **Try again** goes to d2 when the window is shut. Run the new assertions against
  the current screen before implementation.
- [ ] Add `pairingWindow(options?: ReadOptions): Promise<{ open: boolean }>` in
  `apps/till/src/api/device-session-api.ts` and pin the bodyless GET in `api/client.test.ts`.
  In `till-enrol-screen.ts`, keep the initial POST and enter the d2 state on
  `device.pairing_closed`. Use a timeout two seconds after each settled check, with one active
  check and the existing five-second bounded-read pattern in `state/kitchen-entry-counts.ts`.
  Start over and detach cancel the wait. Disable **Start over** while the automatic POST runs.
  A closed POST resumes the wait, a failed read tries again, and an accepted POST shows its
  number and continues to approval. Assert that an accepted POST shows its number even if the
  operator presses **Start over** while it is disabled. Other POST refusals use the existing
  form handling, with the shared F22 sentence for the three specified codes.
- [ ] Render d2 with the submitted name in small capitals, the shared spinner, status text,
  plain-text dashboard directions and button. Localise the new text and **Ask to pair** action
  in Till `i18n/strings.ts`. Match that button in `devices.add_hint` in Dashboard
  `i18n/strings.ts`, in English and Spanish. Change the F22 cases in Till `i18n/codes.test.ts`
  to expect one sentence for all three errors, then add it to `i18n/codes.ts` and remove its
  obsolete unmapped-codes comment. The general catalogue retains `device.pairing_closed`.
- [ ] Preserve the name as a dirty draft while d2 is open, including after **Keep editing**.
  Update `till-enrol-screen.unsaved.test.ts` and check d2 in both themes in
  `till-enrol-screen.a11y.test.ts`. Part 2 keeps the name, number and ended screen redesigns.
  Parts 3–6 keep the dashboard redesign, devices guide and print-agent changes.

Run the named Server and Till test files, Dashboard's `screens/devices-screen.test.ts`, and the
unchanged fiscal and menu gates named in the queue. Open d2 at 390 px and till width, in light
and dark, English and Spanish, and put the captures beside frame d2 with differences listed.
Update the A1851 backlog line after Part 1 works. Use the full sign-in and permissions review
path, with two Claude run-it reads and one fresh read of any fixes, in one PR.
Estimated additions are 100–135 product lines and 150–200 test lines.
