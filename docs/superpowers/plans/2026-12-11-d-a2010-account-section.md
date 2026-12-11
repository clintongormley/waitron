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

**Before building.** The current invitation activates a pending person with both password and PIN.
The drawn till search lists active PIN holders. Proposed first-PIN rule for watcher/owner decision:
show eligible pending names only to a proven till, and let either an emailed invitation or a manager
with covering authority grant PIN access. Use a fresh code for later dashboard password setup and
keep the PIN. Confirm what happens to the outstanding invitation, email verification and the status
shown in Users. The plan also needs clearance for a failed-code limit across resends and a short
code lifetime within the existing request window. The spec sets the current link expiry and cooldown.

**Delivery order.** The PRs below fall into the requested codes, visits and screens groups. The till
visit comes before till codes so setup works across job roles. Coordinate with the Cloud lane before
any affected producer switches: Cloud's `relay-payload.ts` and `relay-smtp.ts` need invitation/reset
codes, PIN recovery and the named manager notice. Prove Waitron SMTP and Cloud delivery and on-box
redemption before cutover. Keep sent links usable until expiry or replacement. Leave A1089, Users'
reset commands and the dashboard-only data copy as specified.

1. **Manager PIN** (190 code / 155 test lines). `till-shell-menus.ts`, `till-session-routes.ts` and
   Identity `staff.ts` use the Reset PIN authority rule with the current till actor, for both list and
   save. Enter the PIN twice. Replacement ends till access and queues the named notice in
   `security-change-mail.ts`. Save locally if mail is down. Bring the lock and supervisor pads onto
   the typed-dot presentation. Prove authority in Identity `staff-authority.test.ts`, and offline save,
   revocation and pad behavior in `till-api.session-pin.test.ts` and `till-shell.test.ts`.
2. **Dashboard reset codes** (240 / 180). Adapt `account-action.ts`, `account-mail.ts`,
   `management-account-routes.ts` and `login-screen.ts`. Keep the request answer neutral. Prompt for
   code and password twice. The Identity action tests own person/purpose, newest code, expiry,
   attempt limits and single use. `reset-request.test.ts`, `account-mail.test.ts`, `cloud-email.test.ts`
   and `login-screen.test.ts` own privacy, delivery and the form.
3. **Own-account visit on till** (420 / 295). `till-session.ts` and its routes use device-bound visit
   credentials and explicit server permission for own clocking, shift, hours, schedule read, PIN,
   language and phone only. Reuse existing storage with a migration if visit state is persisted
   there. Change PIN checks the current PIN through the throttle. Done or 30 seconds idle ends the
   visit on the server. Passive reads do not extend it. Keep full sign-in, attendance sign-in evidence,
   sales and operator attribution separate. In `till-api.sign-in.test.ts` and
   `till-api.session-person.test.ts`, test allowed and refused requests, the usual PIN refusal,
   reload and expiry. `till-lock-screen.test.ts` covers Someone else…, You and return.
4. **Forgot PIN** (220 / 175). Add its own account-action purpose in `account-actions.ts` and the
   migration. Use the code flow in `till-session-routes.ts` and `till-lock-screen.ts`. Test purpose
   separation, ending till sessions and clearing recovery when another permitted PIN change wins.
5. **Invitations** (260 / 190). Add the cleared first-PIN flow to the till and Have a code? to
   dashboard `login-screen.ts`. Test eligibility and entry on both surfaces, resend and successful
   completion, including dashboard-first password and PIN setup.
6. **Till and handheld screens** (130 / 100). `floor-menu-layers.ts` opens the shared You view
   from the name row and moves Your time and Language. Keep other This device rows. Test navigation
   in `till-app.hours.test.ts`. Change PIN takes current, new, repeat. Every PIN pad shows typed dots.
7. **Dashboard screens** (220 / 160). `account-menu.ts` and `dashboard-app.ts` move the own links.
   `profile-screen.ts` gains the tabs and one Edit form. Populate demo first and last names. Cover
   navigation, settings and demo data in `dashboard-app.attendance.test.ts`, `profile-screen.test.ts`
   and `seed-staff.test.ts`.
8. **Kitchen screens after A2008** (175 / 135). Add the same restricted visit and PIN-holder list to
   proven kitchen station devices only. `till-station-screen.ts` opens You above Language, with the
   person's locale inside only. `device-api.pass.test.ts` and `till-station-screen.test.ts` prove that
   Pass stays view-only and board actions retain screen attribution.

Each cut starts from an observed failing test, updates the affected English and Spanish guides and
backlog, and gets two finish reviews and Lane P's phone/wide, EN/ES and light/dark review. Fit each
cut within three hours to opening. Give Lane P the `Design rule change:` line.

[spec]: ../specs/2026-12-11-a2010-account-section-design.md
[drawings]: ../../../DESIGN.md#current-drawings
[pieces]: ../../developers/shared-pieces.md
