# A1851 · Pair a device and keep its place when you go Back

Staff can go Back from the numbers to Add a device and reopen the same request. They can deny a
request from the list or number step. The device names the Pair control and says when its request
has ended. This slice covers m2–m3 and the matching words in d1, d3 and d5. The settings and success
layouts, d3 Start over, d4, the rest of d5, the device list and editor, the Devices guide and print
agents follow. [Spec, decisions 6–7 and Parts 2–3](../specs/2026-12-04-a1851-devices-and-pairing-design.md)

- **Dashboard.** In `apps/dashboard/src/screens/devices-screen.ts`, keep `wt-modal`, `wt-data-table`,
  `wt-form-actions`, the pairing window hold and the draft coordinator. Use the existing QR beside
  its instructions where it fits, with the steady notice while held. Remove the countdown and its
  unused state. Under Asking to pair, use `formatRecentMinute` from `date-utils.ts`, as Printers
  does, plus full-size Deny and Pair. Pair is primary only when the list has one waiting row and
  its Pair button is available. Keep the claim and returning-device hints. Use Pair for returning devices too and
  remove `devices.readd_title`. Name the device in the number prompt, with just the three choices
  beneath it (spec decision 12).
- **Back and Deny.** `#closePair` resets local state. Back requests the modal’s existing close,
  restores focus to the originating Pair button, and keeps the settings draft question. Before a
  match, reopening shows the same numbers. After a match, this login keeps its claim under the
  existing hold and reopens settings. Other logins see the existing claim hint. Only the row and
  number step show Deny. Reuse the Printers confirmation words and two-tap pattern, scoped to the
  exact ask, with Back or Close available before confirmation. Keep the two row renderers in their
  screens. Printers shows previously denied agents, while Devices shows returning profiles and
  protects the ask with `createdAt`. Both Devices controls call `denyJoinRequest(id, { createdAt })`.
  While checking a number, wait for its answer before offering Back or Deny. While denying, disable
  that row’s Pair and Deny. Close the number step on success or an already-gone answer, remove only
  that ask and keep any replacement row. Other failures leave the active controls available. Late
  replies do not change a reopened dialog. Closing
  Add releases its hold. The server still ends requests when the last window closes and ends a
  claimed request when its own hold is released.
- **Words.** Use the four Dashboard catalogues in `src/i18n/strings.ts` and
  `src/i18n/strings/devices.ts`. A1879’s Dashboard pass owns the shared `device.join_mismatch` words
  and `src/i18n/t.test.ts`; the second branch to land rebases. In Till `src/screens/till-enrol-screen.ts`
  and `src/i18n/strings.ts`, the name step shows Hardware → Devices in bold plain text. The number
  step names the device above Waiting to be paired and says to press Pair next to it, then tap the
  displayed number. Retain its existing dashboard link until Start over can end the ask. A fresh
  device’s next ask creates a separate request. The ended screen gets the d5 title and reason in
  English and Spanish, with its existing Try again control. Align the existing Demo sentence in
  both `apps/server/src/guide/*/table-service.md` files and update the A1851 backlog on landing.
- **Tests first.** In `devices-screen.test.ts`, cover Back and Escape, both reopen paths, Close Add
  releasing its hold without Deny, the exact ask in explicit Deny and retry after a refused Deny.
  Update the waiting-row and 400 px assertions for both controls and the single-row primary action.
  Preserve settings drafts and late-close assertions in `device-pair.unsaved.test.ts` and check
  the controls in `devices-screen.a11y.test.ts`. In `till-enrol-screen.test.ts`, check the name-step
  plain directions, the named device and number on d3, and the ended message with Try again. Run
  those focused Chromium files and Till’s enrolment accessibility and unsaved cases.
- **Size and handoff.** About 160–210 product additions and 110–160 test additions, with countdown
  and discard paths removed. Keep the Dashboard screen within its 2,500-line cap. Compare m2 and m3
  at 1440 and 390 in both themes and show the revised device directions. Use the full branch review
  for the pairing flow, then send the pictures through the queue’s review path before landing.
