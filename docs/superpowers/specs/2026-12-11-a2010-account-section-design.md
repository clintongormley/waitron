# One account section on every device, so staff never need the dashboard (A2010)

Status: approved by the owner, 11 December 2026, frame by frame (answers quoted below). Written for
the building lane, its plan reader and the design-review lane. This touches sign-in and permissions,
so it takes the full review path (global rules, "risk trigger").

## Why

A critique of the dashboard's Account settings window (11 Dec, 22 of 36) found one window under
three names ("Account settings…" in the menu, "Your profile" as its title, "Your details" in its
forced form), a form that opens by itself with no tabs when first or last names are missing (every
demo person), a Google row nobody can use, language chosen in two places, and the theme choice drawn
as a solid block. The owner then asked whether staff need the dashboard at all, given that the till
already holds clocking, My hours, My schedule and hours approval. Three things still sent them there:
choosing a first PIN (the invitation page), changing a PIN, and their details.

Critique: `apps/dashboard/.impeccable/critique/2026-12-11T15-27-39Z__src-screens-profile-screen-ts.md`
in the main checkout (not committed).

## The owner's decisions (11 Dec 2026, picker labels verbatim)

1. Move My hours into the profile menu: proposed by the owner ("consider moving My Hours into the
   profile menu").
2. Where a first PIN is chosen: "both 1 and 2" (the invitation email, and a manager on the till),
   then: "no, also allows changing an existing pin, but send an email to the user saying '{admin}
   has changed your pin'".
3. Kitchen screens: "quick visit then back, but let them handle everything they need to which is
   account related, so essentially the new account setting section".
4. Today's window: "Design once, dashboard reuses (Recommended)".
5. What staff may change on a device: "PIN, language, phone (Recommended)".
6. Copy of your data on devices: "Not on devices".
7. Kitchen way in: "Inside the ⋮ menu".
8. Who may open You: "i think maybe it should be anybody with a pin. then i think maybe we should
   allow that on POS devices too. so a till would show users from the job roles, but you can click
   'other users', find yourself, and get access just to the You section on any device".
9. Dashboard window: "yes (but add first and last names to the demo data)"; then "on the account
   settings page, shouldn't we just have a single edit page rather than editing each line
   separately?"; the redraw: "Yes (Recommended)".
10. Links: "complication - this only works if waitron is connected to the internet"; "the same is
    true for changing passwords for dashboard users"; "if we have an email server, then we can send a
    code the user can type in to recover their password, even if waitron isn't on the internet. this
    means an email server is required - either yours or ours"; to codes everywhere, email required,
    the till's Set someone's PIN kept as the offline fallback: "y".
11. PIN dots: "don't show the number of dots in your pin - that's bad security. just show a dot for
    every number typed in".

## The frames

`~/waitron-campaign-shared/mockups/2026-12-11-a2010-account-section/png/`, each in `-en-`/`-es-`
and `-light`/`-dark`; sources and the build script in `html/`. Not drawn: the till's second layers
for My hours and My schedule (unchanged), Phone and Language pickers (the till's existing row
choices), the dashboard's Sign-in tab beyond `d3`.

| Frame | What it shows |
| --- | --- |
| `t1-till-menu`, `t4-till-menu-wide` | ☰ first layer: the name row opens You; Your time gone; Set someone's PIN |
| `t2-till-you`, `t5-till-you-wide` | The You layer |
| `t3-till-change-pin` | Change PIN, step 1 of 3 |
| `s1-till-sign-in` | The till's sign-in names, then Someone else… |
| `s2-find-yourself` | Find yourself: everyone with a PIN, searchable |
| `s3-you-visit` | The You-only visit after Someone else… |
| `s4-till-code` | A new person types the code from their invitation email |
| `s5-till-forgot-pin` | The PIN step with Forgot PIN? |
| `m1-set-someones-pin`, `m2-choose-your-pin` | A manager's Set someone's PIN, and the handed-over pad |
| `k1-kitchen-menu`, `k2a-kitchen-find-yourself`, `k2-kitchen-pin`, `k3-kitchen-you` | Kitchen ⋮ → You → Find yourself → PIN → the You panel |
| `d1-dash-account-menu` | The account menu with My hours and My schedule |
| `d2-dash-details`, `d2b-dash-edit` | Account settings: Your details, and its single Edit form |
| `d3-dash-sign-in` | Account settings: the Sign-in tab |
| `d4-dash-code` | Dashboard: required password change after sign-in with a temporary password |

## Decisions

### 1. What You holds

Your clock controls (Clock in, Start or End break, Clock out, with today's shift when the rota has
one), My hours, My schedule, Change PIN, Language and Phone. Your name and email show at the top and
are not editable on a device; a manager changes them in Users. Copy of your data is dashboard only.
On the dashboard the same content is the account menu plus Account settings (decision 5).

### 2. Till and handheld (phone and wide, one design)

- ☰'s first layer keeps the person block (initials, name, "Working since …", Start break / Clock
  out). The name row gains a chevron and opens **You** ("Tú"), a second layer headed "You" with a back
  arrow: name and email, then a group with My hours and My schedule, then a group with Change PIN,
  Language (current value) and Phone (current value).
- **Your time** ("Tu jornada") leaves the first layer. **This device** keeps Theme, the press-buzz
  switch where offered, Equipment, Profile, Report a problem and About Waitron; its Language row moves
  to You (it already saves the person's language: `apps/till/src/till-app.ts` `#onLocaleSelected`
  calls `putLocale`). Its second line becomes "Theme, settings, report a problem".
- **Set someone's PIN** ("Poner el PIN de alguien") is a first-layer row, shown only to a person with
  `person.manage`. It lists active people with their state ("No PIN yet" / "Has a PIN"), with the line
  "Hand the device to the person to type their PIN." Picking one opens `m2`: their initials, "{first
  name}, choose your PIN", "Set up by {manager}", the pad; the PIN twice. Only people whose authority the
  manager covers are offered (the rule `authorizePersonLoginChange` already applies to Reset PIN,
  `packages/identity/src/staff.ts`). Replacing an existing PIN emails the person "{manager} has changed
  your PIN" and ends their till sessions, as Reset PIN does.
- The wide till draws the same sheet at the right (`t4`, `t5`), one UI across widths.

The manager needs both staff permissions used by Reset PIN (`person.manage` and `person.admin`).
On 12 December the watcher confirmed that the usual unsaved-changes check runs before the device
changes hands. Save and Cancel both return to sign-in so the colleague holding the till cannot
continue under the manager's session.

On 12 December at 10:42 the owner chose “Yes to all three (Recommended)” in
`desk/done/20261211-2236-d-a2010-first-pin.md`. Setting the first PIN makes the invited colleague
Active in Users and lets them sign in on the till immediately. They can set a later dashboard
password with a temporary password sent by email and keep the PIN. The watcher confirmed on 14 December at 08:47 that the
roster includes colleagues returned to Pending by Reset login or re-enable.

### 3. Anyone with a PIN reaches their own You on any device

- A till's sign-in lists the people its profile's job roles admit, as today, then a quiet
  **Someone else…** ("Otra persona…"). It opens **Find yourself** ("Búscate"): a "Type your name"
  search and every active person with a PIN, A to Z. Picking a name opens the usual PIN step.
- A person reached this way gets the **You-only visit** (`s3`): initials, name, clock state, today's
  shift, the clock button, the You rows, and **Done** ("Listo") at the foot. Nothing else of the till
  opens. Done, or 30 seconds untouched, returns to the sign-in screen and ends the visit. A person the
  profile admits who signs in from the main list gets the full till, as today.
- The server holds this as a session limited to the person's own account: clocking, own hours and
  schedule, own PIN, language and phone. Every other till and kitchen request under it is refused.
  It never counts as a signed-in operator for sales, kitchen moves or device attribution.
- The login refusal rule is unchanged: a wrong PIN still answers `pin.invalid` after the same work.

### 4. Kitchen screens

**13 Dec 2026:** The kitchen device menu opens from ☰. [A2008 owner decision](../../developers/design-decisions.md#the-kitchen-device-header-station-pass-and-pass-display).

- The ⋮ menu (A2008, `k12`) gains **You** at the top, second line "Clock in, your hours, PIN"
  ("Fichar, tus horas, PIN"), above Language. Not on a Pass display (view only).
- You opens Find yourself as a centred panel over the board (`k2a`), then the PIN (`k2`), then the
  You panel (`k3`): initials, name, clock state, today's shift, the clock button at 64 px, the You
  rows at 58 px, Done. The panel shows in the person's language; the board stays in the screen's.
  Done or 30 seconds untouched closes it.
- The board never signs anyone in: dish moves stay recorded against the screen (A1848 stands). A
  kitchen profile gains no Who can sign in setting.

### 5. Dashboard

- The account menu (`d1`): name and email, then **My hours** and **My schedule** (icons `schedule`
  and `calendar_month` in the A1606 style), a line, **Account settings…**, a line, Theme, Language, a
  line, About Waitron, Log out. My hours leaves the sidebar's Team section; the own-pages-only nav
  loses My hours and My schedule too.
- Theme's chosen button: pale fill and teal outline (A1606 decision 8), never a solid block.
- Language lives only in the account menu; Your details has no Language row.
- **Account settings** is the window's one name, in the menu and as its title. It fits its content
  and always opens on its view, never on the form.
- Tab **Your details** ("Tus datos", `d2`): First names, Last names, Display name, Email, Phone as
  label-and-value rows; a missing first or last name shows "Missing" ("Falta") in the warning colour.
  PIN ("Set" / "Not set", never its length) with **Change**; Copy of your data with **Download**.
  The foot: Close at the left, **Edit** (primary) at the right. Edit opens one form (`d2b`) with the
  five fields, required ones marked, Cancel and Save. A new email still confirms by the code sent to
  it, as today.
- Tab **Sign-in** ("Inicio de sesión", `d3`): Password, Passkeys, Authenticator app, each with its
  action. The Google row shows only when Google sign-in is set up.

### 6. Emailed temporary passwords

On 14 December at 15:58 the owner asked, “In fact, are we overcomplicating things? Should we just
send a temporary password then force the user to change it when they log in?” They chose
“Yes, temporary password (Recommended)” in `desk/done/20261214-1306-d-a2010-reset-code-link.md`.

- Invitations and both resets email six digits. Only the newest temporary password works, once at
  Save. It expires after 24 hours for invitations or ten minutes for resets. The box sends the
  email through its saved mail server or Waitron Cloud.
- The watcher added the attempt rule on 14 December at 17:45. Five wrong six-digit entries retire
  an outstanding invitation and pause six-digit sign-in for 30 minutes. A fresh invitation can
  be used after the pause.
- **A new Dashboard user** enters their email and the temporary password in **Password**. Waitron
  asks them to set a password and a PIN and signs them in after Save. If a manager already set
  their first PIN, **I’ve forgotten my password** lets them set a Dashboard password and keep their
  PIN.
- **I’ve forgotten my password** answers in the same words for every email and keeps the address on
  the sign-in form. The person enters the emailed digits in **Password**, then sets their new
  password (`d4`). The old password works until Save. After Save, they sign in with the new one and
  the authenticator code if they use one. Wrong or expired digits get the ordinary sign-in refusal.
- **Paired till:** if your name appears on the sign-in list, choose it and enter the six digits
  from your invitation (`s4`). The step says “Type the six digits from your invitation”
  (“Escribe los seis dígitos de tu invitación”). Enter a new PIN twice. **Save** signs you in. If that
  first sign-in fails after Save, ordinary PIN sign-in shows **PIN saved** under your name and the
  refusal above **Log in**. If you later need a Dashboard password, choose **I’ve forgotten my
  password** on the Dashboard and keep your PIN.
  The owner chose “PIN only (Recommended)” on 15 December at 11:03 in
  `desk/done/20261215-0448-d-a2010-till-first-signin.md`.
- **Forgot PIN?** (“¿Has olvidado el PIN?”, `s5`) emails the six digits, then asks you to enter
  your new PIN twice. **Set someone's PIN** (decision 2) is available when email cannot get through.

The box and Cloud use these directions for the till:

| Email | English | Spanish |
| --- | --- | --- |
| Invitation, alongside the Dashboard Password directions | Enter these six digits on your till. | Introduce estos seis dígitos en tu caja. |
| Forgot PIN | Use these six digits in 'Forgot PIN?' on your till. | Usa estos seis dígitos en «¿Has olvidado el PIN?» en tu caja. |

### 7. PIN pads

Every PIN pad shows one dot per digit typed and nothing before the first: the till's sign-in already
does (`apps/till/src/screens/till-lock-screen.ts`, `"●".repeat(this.pin.length)`); Change PIN, the
handed-over pad and the kitchen pad follow it. Change PIN asks for the current PIN first ("Step 1 of
3"), then the new one twice. A code may show its six boxes; its length is not a secret.

### 8. Demo data

Every demo person gets first and last names (`packages/country-es/src/demo/`), so the demo never
opens Account settings in the missing-names state.

## Not in this work

- The only administrator forgetting their password with no email: A1089.
- Copy of your data on devices (decision 6).
- Users' Reset PIN and Reset login stay as they are.

## What the build also changes

- The guides, English and Spanish: `staff.md` ("Your own account", "Account access", "Download your
  data"), the till's clocking pages, the kitchen pages and the invitation and password-reset wording
  in `email.md`.
- DESIGN.md's Current drawings (this spec's frames) and its Patterns where the PIN pad is described.
- Tests pinning the old menu order, the Your time row, the profile window's title and tabs, and the
  invitation link.
