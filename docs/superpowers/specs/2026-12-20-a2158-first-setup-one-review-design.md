# A2158: first setup on a live box: one Review, and Provision does the rest

**Approved by the owner on 20 Dec 2026**, in the owner's chat (impeccable design session), by the
picker answers quoted under _Decisions_. This replaces lane I's A2158 retry screen (#6590), which
the owner stopped: "this screen doesn't make sense. don't land". The tracing behind it, with a
`file:line` for every fact about today's flow, is the handover brief
`~/waitron-campaign-shared/handoff/2026-12-20-first-setup-for-impeccable.md` (not committed).

## What a person sees (live box, ES-common, not developer mode)

1. Secure connection, unchanged.
2. **Set up this box** → Start a new restaurant → **This is permanent**, unchanged.
3. **Your account**, unchanged. The administrator password is asked for here and nowhere else in
   setup.
4. **AEAT certificate**, unchanged.
5. **Your shop**, without the four "Series code for …" fields or their help line. Next goes to
   email. It locks nothing.
6. **Set up email**, unchanged (a live box still needs an accepted test message).
7. **Review and provision**: the same page, with the Invoicing group and its four "Series base for
   …" rows removed and "AEAT certificate: attached" moved to the end of the Business group. Every
   Edit works until Provision's AEAT test has passed.
8. **Provision this box**, in this order:
   1. When the box's internet time service is not synchronised, the till's **Check the time** window
      (`wt-box-time-dialog`, unchanged) opens over Review, with no password step. Yes carries on;
      No opens the window's own correction step.
   2. The AEAT test (the €1.00 sample to AEAT's test service, as today) runs. While it runs and
      through activation, the existing provisioning page shows ("Setting up {legalName}", "Keep this
      page open.").
   3. If the test passes, the box switches to live filing as today (activation, commit, publish).
   4. If anything in 8.1–8.2 fails, the person is back on Review, every detail still editable,
      with the red line above the buttons (_Refusal lines_). Pressing **Provision this box** again
      tries again.
9. **Setup complete**, with the recovery pack step that preparation and demo boxes already show
   (`apps/setup/src/screens/done-screen.ts`, `#recoveryPackStep`): heading "Recovery pack",
   Download / Print / Copy, and Continue appearing once one of them is used. No tick, no password,
   nothing reported to the box.

**22 December 2026 amendment to step 9.** If the reply containing the pack is lost, the owner
asked for recovery on this page. See [the password step](../plans/2026-12-22-a2158-clock-and-pack.md).
The watcher separated the Dashboard prompt into A2260.

**22 December 2026, A2260.** The owner chose “Yes, offer it” at 09:25 when asked whether
Dashboard should offer a pack at administrator sign-in if you closed Setup without seeing it.
This changes “nothing reported to the box” in step 9. On live setup, keep the offer pending
until you download, print or copy the pack and the box verifies the current master key.

Gone from first setup: the separate **Check fiscal readiness** page, the whole **Fiscal setup**
page (its "Check this venue" list, tick and Proceed; its password and clock step; "We've created
these invoice series:"; its recovery pack and Continue), and every series code, row or sentence on
setup's pages, including Setup complete's "Before it creates the new invoice series…" and the First
setup status page's "This setup may already have used its invoice series. Keep it consumed."

## Refusal lines

The red line (DESIGN.md, _The red line_), above Review's Back and Provision this box:

| Case | English | Spanish |
| --- | --- | --- |
| AEAT refused the record | AEAT refused the test. | La AEAT ha rechazado la prueba. |
| AEAT refused the certificate | AEAT did not accept this certificate. (today's) | La AEAT no ha aceptado este certificado. (today's) |
| No answer: no connection, timeout, AEAT down | The box could not reach AEAT. | El servidor no pudo conectar con la AEAT. |
| An answer the box cannot read | AEAT's answer could not be read. | No se pudo leer la respuesta de la AEAT. |

- A refusal carries AEAT's code and description, as AEAT sends them, as a second line of the same
  red line ("4109: El NIF no está identificado en el censo de la AEAT."), as the fiscal test page
  does today.
  **22 December 2026 correction.** The example above is 4107. Code 4109 describes the tax ID
  format. See the [quoted replies](../../../packages/fiscal-verifactu/src/testing/aeat-replies.json).
- An unreadable answer shows AEAT's reply exactly as it arrived, its first line the HTTP status and
  the time it arrived, in the `wt-text-preview` box Review already uses for the error-report
  example. It sits above the red line under the muted label "AEAT's reply" / "Respuesta de la AEAT",
  and scrolls when long.
- Any other refusal at Provision shows its own reason's sentence. "The box did not confirm the
  result of the setup request." is used only when the box really gave no answer. A refusal with no
  known cause says "Request unsuccessful, please try again." (CLAUDE.md §3).

## Behaviour the build must deliver

- **Nothing is used up before Provision's checks pass.** The recovery pack's one-use, five-minute
  permission (`packages/provisioning/src/first-setup-recovery-delivery.ts`) and its spending at the
  start of activation (`packages/provisioning/src/first-setup-activation.ts`) go entirely.
- **The AEAT test runs inside Provision**, so its pass can never be outdated by an upgrade or a
  certificate change between test and activation. The rule that a live box needs an accepted test
  before activation (`apps/server/src/first-fiscal-activation.ts`) stays.
- **Details lock no earlier than Provision.** Today, pressing Next on Your shop claims a first-setup
  attempt and freezes the details ("Setup details are frozen."). After this change, a refusal in
  8.1–8.2 leaves the same browser free to change any detail and press Provision again. How the
  attempt is claimed and released to allow that is the plan's choice. Whatever it chooses must not
  let a second browser take over or change the setup.
- **The time check needs no password.** On first setup the protection for confirming the box's time
  from another device is this browser's own hold on the setup attempt, not the administrator
  password. This narrows the root `CLAUDE.md` §5 rule ("another machine's clock counts only once
  the person proved on that page (the setup password on setup, …)"). The build PR updates that
  sentence and its receipt in `docs/developers/conventions-data.md`.
- **The series are made silently** at activation, as today, and shown nowhere.
- **The recovery pack on a live box appears on Setup complete**, made and shown as on preparation
  boxes. Closing the tab before using it leaves the box live with no copy of the key until a new
  pack is made from the dashboard's recovery pack card, which makes a new key.
- Other live territories, and preparation and demo boxes, keep their order except for the removed
  series fields and rows.

## Decisions

Each quotes the question as the owner saw it (shortened with "…" only where the text is the
scenario) and the answer label picked.

Before the session, reading the brief (owner's chat, 20 Dec 2026):

- On the "kept the recovery pack" confirmation and its five-minute permission: "i didn't ask for
  this."
- On series removed only from the emergency switch, automatic restore and Recover this box: "That
  removal should have covered all occurrences", then "no invoice series anywhere. it isn't useful
  info". (The sweep beyond first setup was sent to the watcher separately, 20 Dec 19:55.)

Flow (picker, 20 Dec 2026):

1. "Question 1 of 4: Where should the AEAT test happen? …" → **"Inside Provision (Recommended)"**:
   "No separate test page. Provision runs the test first, so a pass can never go stale, and a
   refusal shows on Review beside the details you can change."
2. "Question 2 of 4: Where should the recovery pack appear on a live box? …" → **"On Setup complete
   (Recommended)"**: "Same place and same design on live, preparation and demo boxes; nothing about
   the pack can block or undo Provision." The question told the owner that closing the tab leaves
   the box with no copy of the key until a new pack is made.
3. "Question 3 of 4: … today setup protects it by asking for the administrator password again,
   minutes after you set it. …" → **"No password: this browser counts (Recommended)"**: "The
   browser that started setup is the protection; the password is asked once, when you create it."
4. "Question 4 of 4: With the Fiscal setup page gone, its \"Check this venue\" step goes too. …" →
   **"Review only, no tick (Recommended)"**: "Review is the one place to check the details;
   Provision is the only button."

Pictures (picker, 20 Dec 2026, each shown with its picture):

5. "Question 1 of 3: Is this the Review page for a live box (picture above)? …" → **"Yes, this
   Review (Recommended)"**.
6. "Question 2 of 3: Do these refusal lines work …?" → owner, in their own words: "Yes, but when we
   can't understand aeat 's response we should at least provide the raw message or something for
   debugging purposes". Redrawn, then "Question 2 of 3, again: when AEAT's answer can't be read,
   the page shows AEAT's reply exactly as it arrived …" → **"Yes, like this (Recommended)"**.
7. "Question 3 of 3: Is this the time check at Provision (picture above)? …" → **"Yes, like this
   (Recommended)"**.

## Approved pictures

`~/waitron-campaign-shared/mockups/2026-12-20-first-setup-one-review/` (not committed): Review
(`1-review-*`), AEAT refused (`2-review-refused-*`), could not reach (`3-review-unreachable-*`),
unreadable answer (`3b-review-unclear-*`), the time window (`4-time-window-*`) and Setup complete's
pack (`5-done-pack-*`), each in en-GB and es-ES, light, at 1280 and 390 pixels wide. They were
drawn from the real components with rough edits in a throwaway worktree. The build must also be
looked at in the dark theme.

## Follow-on work this creates

- DESIGN.md (lane P only): the setup-clock sentence beside `wt-box-time-dialog` ("asks only once
  These details are correct. is ticked … closes the window when it asks for the setup password")
  and any first-setup frame lines change to match this spec.
- Lane P's queued `DESIGN-RULE-A2158-RETRY` is void: #6590 does not land.
- The backlog's stuck-Provision sentence (`docs/backlog/self-service-refusals.md`) is answered by
  this build. The build PR deletes it.
