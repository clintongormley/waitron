# A2010 · One account section on every device

Staff can manage their own account from a till or kitchen screen. Dashboard users get the same
account choices. Invitations and recovery work with outgoing mail even when the box has no public
address. The [approved spec][spec] gives exact copy and exceptions.

**Current design.** [DESIGN.md][drawings] lists the 11 Dec approved `t1–t5`, `s1–s5`, `m1–m2`, `k1/k2a/k2/k3`
(spec §§1–4, 6–7) and `d1/d2/d2b/d3/d4` (§§5–6). The kitchen entry follows A2008's 11 Dec `k12`
(§3). Use the newer account menu over the earlier Floor and dashboard menus.

**Pieces used.** Reuse till `numeric-pad.ts` and the lock screen's typed dots, `floor-menu-layers.ts`,
`floor-clock-controls.ts`, and the existing hours, schedule and language views. Reuse [shared][pieces]
`wt-menu-row`, `wt-step-sheet`, `wt-dialog`, `wt-tabs`, `wt-input` search and form actions and refusals.
Dashboard keeps its profile form, email confirmation, theme chooser and sign-in controls.

**Invitation decision before that cut.** Today's invitation starts pending and needs both a password
and a PIN. The new till asks only for a PIN, while the drawn search lists active PIN holders. Propose
showing eligible pending invitees in the proven till's Find yourself for code entry, preserving the
kitchen roster. A successful till invitation gives PIN access only. Later dashboard password setup
uses a fresh code and keeps the PIN. Confirm whether the offline manager picker should also include
covered pending invitees to make the owner's “both 1 and 2” work, with no email verification or
dashboard access granted by the manager.

| PR | Usable result and tests | Est. code / tests |
| --- | --- | --- |
| Emailed codes, manager PIN first | `till-shell-menus.ts`, `till-session-routes.ts` and Identity `staff.ts`: use the existing Reset PIN authority rule and recheck at save. First PIN works offline. Replacing a PIN ends till sessions, retires PIN recovery and queues the named notice. Cover authority and offline write in `staff-authority.test.ts` and `till-api.session-pin.test.ts`. | 180 / 150 |
| Emailed codes, dashboard reset | Reuse `account-action.ts` and its email-change code checks. `management-account-routes.ts` and `login-screen.ts` offer code, password twice and resend with a neutral request answer. Identity `account-action*.test.ts` owns purpose, newest, expiry, attempt limit and single use. `reset-request.test.ts` and `login-screen.test.ts` own privacy and flow. | 240 / 180 |
| Emailed codes, till reset then invitations | Two cuts in `till-session-routes.ts`, `till-lock-screen.ts` and dashboard `login-screen.ts`. Forgot PIN sets a new PIN twice. The cleared invitation entry sets the PIN twice on the till or sets a password and PIN through the dashboard’s Have a code? entry. Build after the till visit so people outside admitted job roles can finish setup. Keep existing expiry and cooldown. Route tests prove device proof and eligibility. Screen tests prove entry, resend and completion. | 190 / 150 and 260 / 190 |
| Own-account visits on till | `till-session.ts`, its routes and the lock screen open only the shared You view from Someone else…. Keep profile admission for full sign-in. Check the device and person server-side and keep the same-work PIN refusal. Limit the visit to own clocking, shift, hours, schedule, PIN, language and phone. Done or 30 seconds idle ends it, leaving sales, kitchen actions and operator attribution out. `till-api.sign-in.test.ts`, `till-api.session-person.test.ts` and `till-lock-screen.test.ts` cover allowed actions, refusals and exit. | 370 / 285 |
| Screens | Till ☰ uses the same You content and moves Your time and Language. Change PIN takes current, new, repeat. Dashboard `account-menu.ts` moves the own links, `profile-screen.ts` gains tabs and one Edit form, and demo fixtures gain names. After A2008, the station screen opens the shared visit above Language, with the person's locale inside only, and leave Pass display view-only. Cover each in `till-app.hours.test.ts`, `profile-screen.test.ts`, `seed-staff.test.ts` and the station/Pass suites. | 130 / 100, 220 / 160 and 140 / 115 |

Coordinate Cloud delivery before code cutover. Its relay currently takes invitation/reset tokens.
The watcher coordinates the Cloud lane’s companion change. Check actual SMTP and Cloud code and notice mail in the delivery suites. Keep sent links usable until
expiry or replacement. Leave A1089 and Users' reset commands outside the change. Keep data copies dashboard-only.
Use only typed PIN dots on every pad. Each PR starts from an observed failing test, fits three hours to opening, updates its English and Spanish guides and backlog,
and gets two finish reviews plus Lane P's phone/wide, EN/ES and light/dark look check.
Give Lane P the `Design rule change:` line.

[spec]: ../specs/2026-12-11-a2010-account-section-design.md
[drawings]: ../../../DESIGN.md#current-drawings
[pieces]: ../../developers/shared-pieces.md
