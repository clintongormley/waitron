# A2010 · One account section on every device

Staff can manage their own account on a till or kitchen screen. A box with outgoing mail can send
invitation and recovery codes without a public address. Use the [spec][spec] for exact copy.

**Current design.** [DESIGN.md][drawings] lists the 11 Dec approved `t1–t5`, `s1–s5`, `m1–m2`,
`k1/k2a/k2/k3` (spec §§1–4, 6–7) and `d1/d2/d2b/d3/d4` (§§5–6). The kitchen entry follows
A2008's 11 Dec `k12` (§3). The newer account drawings govern the Floor and dashboard menus.

**Pieces used.** Reuse the till's `numeric-pad.ts`, `floor-menu-layers.ts`, `floor-clock-controls.ts`,
hours and schedule screens, and locale chooser. Use [shared][pieces] `wt-menu-row`, `wt-step-sheet`,
`wt-dialog`, `wt-tabs`, `wt-input` search, form actions and refusals. Dashboard keeps its profile form,
email confirmation, theme chooser and sign-in controls. Share the existing keypad and typed-dot
presentation across till PIN screens. Six-box email-code entry belongs to the till recovery and
invitation steps. The kitchen frames ask for a PIN.

**Clearance and order.** Claude reviewed the plan. The watcher’s 11 Dec 22:35 clearance covers
cuts 2 and 3 and cut 1 for active accounts. Start with 3a while the Cloud work is pending. The owner
still has to decide whether setting a pending invitee’s first PIN activates till access, leaves a
route to a dashboard password and marks the person active in Users. The invitee flow stays paused.
Leave A1089, Users’ reset commands and the dashboard-only data copy as specified.

**Mail cutover.** Give Lane G the new payloads in the cut 1 PR and in its `questions.md`. Cloud’s
`relay-payload.ts` and `relay-smtp.ts` need the named manager notice (1), password reset code (2),
PIN recovery code (4) and invitation code (5). Hold each mail cutover until its D717 support ships.
Until then a box using Cloud keeps today’s Users Reset PIN and reset and invitation links. Forgot
PIN stays unavailable. Prove SMTP and Cloud delivery and on-box redemption before each switch.
Cut 2 rebuilds the preproduction baseline and removes password-reset links. Invitation links stay
available until the invitation code cut.

1. **Manager PIN** (190 code / 155 test lines). `till-shell-menus.ts`, `till-session-routes.ts` and
   Identity `staff.ts` use the Reset PIN authority rule with the current till actor, for both list and
   save. Enter the PIN twice. Replacement ends till access and queues the named notice in
   `security-change-mail.ts`. Save locally if mail is down. Share the typed-dot presentation in
   `till-pin-dots.ts`. Prove authority in Identity `staff-authority.test.ts`, and offline save,
   revocation and pad behavior in `till-api.session-pin.test.ts` and `till-shell.test.ts`.
2. **Dashboard reset codes** (240 / 180). Adapt `account-action.ts`, `account-mail.ts`,
   `management-account-routes.ts` and `login-screen.ts`. Render the form in `login-recovery-form.ts`.
   Keep the request answer neutral. Prompt for the code and enter the new password twice. Reuse the
   email-change code’s 10-minute lifetime. Keep one password-reset attempt count per folded email
   digest in core’s starting migration, including addresses with no account. After five refusals,
   block reset and resend for 30 minutes. Identity tests own newest code, expiry, attempt limits
   across resends and single use. `reset-request.test.ts`, `account-mail.test.ts`, `cloud-email.test.ts`
   and `login-screen.test.ts` own privacy, delivery and the form.
3. **Own-account visit on till.**
   - **3a. Server** (270 / 200). Use `till-session.ts`, `till-account-visit-routes.ts` and a migration
     for device-bound visits. Limit access to own clocking, shift, hours, schedule, swap and absence
     requests, PIN, language and phone. Change PIN checks the current PIN through the throttle. Done or 30
     seconds idle ends the visit on the server. Passive reads do not extend it. Opening a visit writes
     no attendance sign-in. Clock in still records attendance. Sales and kitchen moves retain their
     usual attribution. In `till-api.sign-in.test.ts` and `till-api.session-person.test.ts`, test
     allowed and refused requests, PIN refusal, reload, expiry and the attendance distinction.
   - **3b. Screen** (150 / 95). Route Someone else…, Find yourself and the visit from
     `till-lock-screen.ts` into `till-account-visit-screen.ts`. `till-lock-screen.test.ts` covers
     the main sign-in list, the limited visit, Done and return after inactivity.
4. **Forgot PIN** (220 / 175). Add its own account-action purpose in `account-actions.ts` and the
   migration. Use `till-session-routes.ts` and `till-pin-recovery-screen.ts`. Test purpose
   separation, ending till sessions and clearing recovery when another permitted PIN change wins.
5. **Invitations** (260 / 190). Add the cleared first-PIN flow to the till and Have a code? to
   dashboard `login-screen.ts`, using `login-recovery-form.ts` and `till-pin-recovery-screen.ts`. Remove the
   sentence about opening an invitation link from the dashboard's reset acknowledgement.
   Test eligibility and entry on both surfaces, resend and completion, including dashboard-first
   password and PIN setup.
6. **Till and handheld screens** (130 / 100). `floor-menu-layers.ts` opens the shared You view
   from the name row and moves Your time and Language. Keep other This device rows. Test navigation
   in `till-app.hours.test.ts`. Change PIN takes current, new, repeat. Every PIN pad shows typed dots.
7. **Dashboard account** ([spec][spec] §§5, 8). The watcher cleared cut 7 with these changes
   on 15 Dec at 23:43 under owner decisions 4, 5 and 9. The 11 Dec clearance covered cuts 1–3.

   ### Reuse search

   Edit in place, with no new files. Reuse `profile-screen.ts` for both tabs, label-and-value rows,
   Download, Edit, Change PIN, email confirmation and the Google configuration check.
   `dashboard-app.ts:3437–3493` supplies Close and Edit. `account-menu.ts` uses `wt-menu-row`.

   ### Finish line

   - **d1 · Menu.** In `account-menu.ts`, add two `wt-menu-row` links with click handlers between
     name/email and Account settings… — My hours (`schedule`), then My schedule (`calendar_month`).
     In `dashboard-app.ts`, remove My hours from Team. For people with only their own pages,
     remove both sidebar links and keep `/my-schedule` as their landing page. Preserve access rules.
     Test placement and navigation in `dashboard-app.test.ts` and `dashboard-app.attendance.test.ts`.
   - **d1 · Theme.** `packages/ui/src/theme-choices.ts` inherits a solid selection from
     `wt-segmented-control.ts:132–143`. Style only the menu’s selected Theme button in
     `account-menu.ts`. Check both themes in `dashboard-app.theme.test.ts`. Include in the PR
     `Design rule change: The selected Theme button has a pale fill and teal outline, never a solid block.`
   - **d2 · Your details.** Rename Your profile to Account settings. Fit the window to its content.
     Always open in view mode. List First names, Last names, Display name, Email and Phone in order.
     Show **Missing** (**Falta**) in the warning colour for either absent name. Move PIN here from Sign-in with
     Set / Not set and Change, never its length. Keep Copy of your data with Download, Close on
     the left and primary Edit on the right.
   - **d2b · Edit.** One five-field form, required fields marked, Cancel and Save. Keep email
     confirmation by code. Remove Language from view and form. Keep it in the account menu.
   - **d3 · Sign-in.** Rename Security to Sign-in. Show Password (Set with Change), Passkeys and
     Authenticator app with their actions. Show Google only when configured.

   **View first.** Owner decision 9 removes automatic Edit for missing names
   (`profile-screen.ts:246–263`).
   In `profile-screen.test.ts`, rewrite “opens incomplete details quietly…” (171), “shows
   placeholders for a missing surname and email…” (1206) and “keeps an unchanged incomplete
   profile quiet and disabled” (1737). Assert Missing before Edit, then keep the validation,
   disabled Save and successful save checks.

   **Demo names.** Add first and last names to `CountryDemoPerson` in `packages/country/src/demo.ts`
   and all staff in `packages/country-es/src/demo/staff.ts`. Write both in
   `apps/server/scripts/demo-seed/seed-staff.ts`. Check stored names once in `seed-staff.test.ts`.

   **Size.** Three hours, about 220 code and 160 test lines. Count English and Spanish copy and
   guides separately. Beyond either estimate, split demo names into a small PR.

8. **Kitchen screens after A2008** (175 / 135). Add the same restricted visit and PIN-holder list to
   proven kitchen station devices only. `till-station-account.ts` opens You above Language, with the
   person's locale inside only. `device-api.pass.test.ts` and `till-station-screen.test.ts` prove that
   Pass stays view-only and board actions retain screen attribution.

Each cut starts from an observed failing test, updates the affected English and Spanish guides and
backlog, and gets two finish reviews. For screen changes, send Lane P phone and wide pictures, in
English and Spanish and both themes, with the `Design rule change:` line. Fit each cut within three
hours to opening.

[spec]: ../specs/2026-12-11-a2010-account-section-design.md
[drawings]: ../../../DESIGN.md#current-drawings
[pieces]: ../../developers/shared-pieces.md
