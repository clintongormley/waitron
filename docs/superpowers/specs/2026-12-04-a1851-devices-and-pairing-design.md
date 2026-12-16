# Devices page and pairing a device (A1851)

Status: design approved by the owner on 2026-12-04 over mock-ups; build queued for lane D. Not
fiscal: the lane lands its own PRs. Part 1 changes who may ask to join and when, so it takes the
full review path (auth and permissions).

Source: an Impeccable critique of the dashboard's **Devices** page and the pairing journey (session
"impeccable critique of Devices and pairing", 2026-12-04), scored 21/40. Snapshot, not committed:
`apps/dashboard/.impeccable/critique/2026-12-04T13-31-21Z__src-screens-devices-screen-ts.md` in the
main checkout. Finding numbers F1–F24 below are that critique's.

Pictures (never committed): `~/waitron-campaign-shared/mockups/2026-12-04-devices-pairing/`, drawn
with the real colour and spacing tokens (`index.html` is their source). Device frames are 390 wide,
dashboard frames 1280. `today/` holds screenshots of the screens as they were.

| Frame | What it shows |
| ----- | ------------- |
| `d1.png` | Device: name step |
| `d2.png` | Device: asked before anyone opened Add a device (new) |
| `d3.png` | Device: its number |
| `d4.png` | Device: paired, then the log in screen |
| `d5.png` | Device: request ended |
| `m1.png` | Devices list, desktop |
| `m2.png` | Add a device, one device asking |
| `m3.png` | Pair: tap the matching number |
| `m4.png` | Pair: name and profile |
| `m5.png` | Paired |
| `m6.png` | Edit a till |
| `m7.png` | Devices list on a phone |

`d2-dark.png` and `m3-dark.png` show the dark theme. The frames were redrawn after each answer, so
they already carry the decisions below, apart from decision 10's rule, which no frame shows.

## The owner's decisions

Each question as the owner saw it, then the answer, verbatim.

1. After the critique: "The Devices critique found three groups of problems. Which should be fixed
   first?" — **"One script for both screens"**.
2. "One reviewer question changes how pairing works: should the dashboard show the number and the
   device type it in, instead of the device showing a number and the manager picking it from
   three?" — **"Keep the current flow"**.
3. "Of the 24 findings, how many should we take on now?" — **"all 24. but also if i start pairing
   on the device, don't refuse me, tell me to go to the dashboard to start pairing there too, so i
   don't need to turn on the dashboard and then go back to the device to try again"**.
4. The owner then wrote **"go"** to the recommended actions.
5. Over `d1`/`d2`: "1 of 6, starting on the device (pictures d1 and d2 just above). You type "Bar
   tablet" and press Ask to join while nobody has Add a device open in the dashboard. Instead of a
   refusal, the device shows d2: "Now open the dashboard… This screen carries on by itself as soon
   as you do". When you open Add a device, the tablet's number appears on its own, without
   touching the tablet again. Behind the scenes the tablet checks every few seconds whether Add a
   device is open. The box still accepts no request while nobody has it open, so a stranger can't
   leave requests waiting. The link on d1 becomes plain text, so tapping it can't take the tablet
   away from its number. Is this right?" — **"Yes, but delete the "This screen ...." sentence.
   That part is obvious"**.
6. Over `d3`–`d5`: "2 of 6, the device's other three screens (pictures d3, d4, d5 just above).
   d3: the device's name in small capitals above "Waiting to be let in", the line "In the
   dashboard, press Let in next to Bar tablet, then tap this number", the number, and Start over,
   which drops the request and goes back to the name. d4: a green tick, "Bar tablet is in. It's
   now part of Waitron Demo. Staff can log in", then after 2 seconds the log in screen. d5: "This
   request has ended. It ran out of time, or a manager stopped it", with Try again (same name, new
   number) and Start over. Do these look right?" — **"use "pairing/paired/to pair" etc instead of
   "let in""**.
7. Over `m2`/`m3`: "3 of 6, the dashboard's pairing dialog (pictures m2 and m3 just above, now
   saying "pair"). The button and dialog become "Pair a device", and the device's button "Ask to
   pair". m2: the countdown is replaced by "Devices can ask to pair while this window is open".
   Each waiting device has Deny and Pair, as the Printers page already has. m3: "Tap the number Bar
   tablet is showing", with the line "You get one try. If Bar tablet shows none of these numbers,
   press Deny: it may not be your device". Back now leaves the device waiting; today, closing this
   step silently turns the device away. Deny is the only way to refuse. Is this right?" —
   **"Yes, but keep "Add a device""**. That option's description, as shown: "Keep the button and
   dialog title "Add a device"; "Pair" is only the act of matching the number".
8. Over `m4`/`m5`: "4 of 6, after the right number (pictures m4 and m5 just above). m4: a green
   "68 matches.", the name, then "What will it be used for?". Each profile is a choice showing its
   kind ("Till, phone or tablet" or "Kitchen screen", the words the approved Device profiles
   redesign uses) and one line on what it does. Today it is a bare dropdown of names. m5: "Bar
   tablet is paired. Staff can log in on it now. It prints to Demo printer, from the Waiter
   profile", with a "Change its printers" link, then "Add another device" and Done. Today the main
   button is "Add another device". Do these look right?" — **"the descriptions would have to come
   from the device profile, today they don't exist and i don't think they're necessary. the
   profile is created by the owner so they can be descriptive enough in their naming."** So each
   choice shows the profile's name and kind only; `m5` stands as drawn.
9. Over `m1`/`m7`: "5 of 6, the Devices list (pictures m1, desktop, and m7, phone, just above).
   Desktop: a printer or card reader taken from the profile now shows as a muted "↳ Demo printer",
   with a note under the table. Today it is a blank cell, so you can't tell it from "no printer".
   Kitchen screens show "—" for printers, card reader and battery. The profile name links to its
   profile. Search, filter and column chooser appear only past about 8 devices. Phone: one row per
   device instead of the sideways-scrolling table: name, then profile · where it prints · card
   reader, and last seen and battery on the right. Do these look right?" — **"Yes, both
   (Recommended)"**.
10. Over `m6`: "6 of 6, editing a till (picture m6 just above). Changes from today: "Profiles staff
    can switch to" is an ordinary section with full-size checkboxes; today it is a bordered box
    with tiny native ones. One heading, "Printers and card reader", replaces the separate "Card
    reader" heading that repeated its field's label. "Made here / This device stands at / Nowhere"
    becomes "Prep station: Is this till at a prep station? No", with the hint "If it is, that
    station's dishes are made right here: they don't print a ticket or show on kitchen screens".
    The profile shows its kind. A kitchen screen's edit dialog would drop the card reader and
    switch-profile sections (no sign-in there, as already approved). Does this look right?" —
    **"yes as drawn. don't decide on whether to show card reader or printer profiles based on
    whether it is a pos or kitchen screen profile, but rather what that profile supports. so if it
    is a pos but has no printers then don't show the printers"**.
11. After the spec was written, in the session's closing note: "One thing for later: the Printers
    page still says "Let in" for print agents. You weren't asked about it, so the spec leaves it
    alone. Tell me if it should say "pair" too." — **"pair too"**. See Part 6.
12. On the dashboard number-step picture for #5333, the owner said **"Remove the sentence"**
    (watcher relay, 2026-12-06 10:42). This removes the grey note quoted in decision 7 and keeps
    "Tap the number {name} is showing."

## The words

One verb for the act, in every string on both screens and in every language (F3):

- **Pair** is the act of matching the number: the dashboard's Pair button on a waiting row, "Pair
  {name}" as the dialog title, the Pair button that finishes it, "{name} is paired", "Waiting to be
  paired", and the device's **Ask to pair** button.
- **Add a device** stays the dashboard button and dialog title, and **Add another device** stays on
  the last step (decision 7).
- **Deny** refuses, as on the Printers page. "Let in", "approve", "approval", "added", "join" and
  "Set up this device" go from the device strings; "Set up this device" stays only as the name
  step's title.
- Spanish keeps the existing "Emparejar" family (`devices.pair` is already "Emparejar"), and
  "Rechazar" for Deny. Every other locale the apps ship follows the same verb.
- Print agents use the same verb (decision 11, Part 6).

## Part 1 — asking before the dashboard is ready (decision 3, frame d2)

Today `POST /api/device/join` refuses `device.pairing_closed` while no Add a device dialog holds the
pairing window open (`apps/server/src/device-api.ts`), and the device shows a refusal.

After:

- Pressing **Ask to pair** while the window is shut shows `d2`: the device's name in small
  capitals, "Now open the dashboard", "On a computer or phone, open the dashboard, go to Hardware →
  Devices and press Add a device.", a spinner with "Waiting for the dashboard…", and **Start over**.
  No "this screen carries on" sentence (decision 5).
- While `d2` shows, the device checks every few seconds whether the window is open. When it is,
  the device asks with the name already typed and goes straight to `d3` with its number. Nobody
  touches the device again.
- **The box's rule does not change:** no join request exists while the window is shut, so a
  stranger cannot leave requests waiting. The device's check must not be a repeated knock: the
  knock limiter is one in-memory counter for every caller, 30 a minute
  (`apps/server/src/enrol-rate-limit.ts`), so a few waiting devices re-knocking would refuse a real
  knock. The check is a cheap read, unauthenticated like the knock, that answers only whether the
  window is open and does not count against the knock limit. The plan decides its shape and has its
  own rate rule. It reveals no more than a knock already does today (closed or not).
- Any other refusal of the later knock keeps today's handling, with F22's wording below.
- Dev mode, which approves a knock at once, is unchanged.

## Part 2 — the device's screens (frames d1, d3, d4, d5)

- **d1, name step:** "Set up this device", then "Give it a name staff will recognise, then press
  Ask to pair. A manager pairs it from the dashboard, under **Hardware → Devices**." The path is
  bold plain text, **not a link** (F7: today's link navigates the device away and loses its number;
  F18: its default blue goes too). Name field, then **Ask to pair**, full width at the bottom.
- **d3, the number:** the device's name above "Waiting to be paired" (F14), "In the dashboard,
  press **Pair** next to Bar tablet, then tap this number." (F8), the number, **Start over** (F10).
  Start over ends this request and returns to the name step with the name kept; the plan decides
  whether that withdraws the request or the next knock replaces it.
- **d4, paired (F20):** a green tick, "Bar tablet is paired", "It's now part of {venue}. Staff can
  log in.", a spinner "Opening log in…", and after 2 seconds the log in screen.
- **d5, ended (F15):** the name, "This request has ended", "It ran out of time, or a manager
  stopped it.", "Press Try again to ask with a new number.", **Try again** (same name, new number;
  if the window has shut meanwhile, it goes to `d2`) and **Start over**. It must not say which
  happened: the server folds them together on purpose.
  _2026-12-10, A1851: the **Try again** button follows the reason directly under the
  [5 December refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left)._
- **F22:** `device.join_full`, `device.join_rate_limited` and `device.join_stale` stop falling
  through to "Something went wrong" and read, without saying which: "The box can't take this
  request right now. Wait a few minutes, then try again."
  _2026-12-07, A1897: the Till wording follows the [5 December refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left)._

## Part 3 — the dashboard's pairing dialog (frames m2–m5)

- **m2, Add a device:** QR code and "Scan this with the device's camera, or open {address} in its
  browser, then press Ask to pair." The countdown ("Accepting devices: closes in 2 minutes", which
  never runs out while the dialog renews it) becomes "Devices can ask to pair while this window is
  open." (F5). The dialog is sized to its content (F19). Under **Asking to pair**, each waiting row
  shows the name, "Asked a few seconds ago", then **Deny** and **Pair**. The Pair button is the
  default 44 px size, teal only when it is the one waiting row and secondary otherwise (F24).
- **m3, Pair {name}:** "Tap the number {name} is showing." and the three numbers (decision 12).
  Footer: **Back** on the left, which returns to m2 and **leaves the request waiting**
  (F9: today closing this step sends a deny), and **Deny** on the right in the danger outline. Deny
  is the only way to refuse from the dashboard: neither Back nor closing the Add a device dialog
  ever sends a deny. After a wrong number, the message says: "The device has to ask again: on the
  device, press Try again."
  _2026-12-16, A1799: the [5 December refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left)
  replaced that ending: the message says only "That number did not match, so the request was
  refused."_
- **m4:** the same title, a green "✓ {number} matches." (F20), the Name field, then **What will it
  be used for?** as one choice per profile showing the profile's **name and kind only** ("Till,
  phone or tablet" or "Kitchen screen", A1849's words) (F13, decision 8). A returning (deleted)
  device keeps today's "Add it again to restore its settings" hint. Footer: Back, **Pair**.
- **m5:** a green tick, "{name} is paired", "Staff can log in on it now.", and, when its profile
  prints, "It prints to {printer}, from the {profile} profile." with a **Change its printers** link
  to the device's edit dialog. Footer: **Add another device** (secondary), **Done** (primary)
  (F19).

## Part 4 — the list, the edit dialog and delete (frames m1, m6, m7)

**What a profile supports decides what is shown** (decision 10). A field or column cell for a
printer role, the card reader or switching profiles shows only when the device's profile supports
it: a receipt printer field only for a profile that prints receipts, a cash drawer only for one
that opens the drawer, a card reader only for one that takes cards on a connected reader,
"Profiles staff can switch to" only for one staff sign in on. Never by till-versus-kitchen. The
plan maps each field to the profile setting that governs it, after A1849's regrouping. In the list
a cell the profile does not support reads a muted "—"; in `m5` the printer line shows only when the
profile prints.

- **m1, list (F1):** a printer or card reader the device takes from its profile shows as a muted
  "↳ {name}", as the edit dialog already draws it, with "↳ comes from the device's profile." under
  the table. A supported role with nothing set reads a muted "None". The profile name links to that
  profile. Battery reads "—" for a device that has never reported one (F23). Search, filter and the
  column chooser show only past about 8 devices (F19); the plan fixes the number.
- **m7, phone width (F2):** one row per device instead of the sideways-scrolling table: the name in
  bold, last seen (and battery when reported) on the right, and under it "{profile} · prints to
  {printer} · {card reader}" or "{profile} · kitchen screen". Tapping a row opens it as today.
- **m6, edit:** Name; Device profile showing "{profile} · {kind}"; **Profiles staff can switch to**
  as an ordinary section with the hint "Someone logged in here can switch the device to a ticked
  profile, if they may log in on it." and the shared checkbox at the 44 px row height (F17, F23);
  **Printers and card reader** as one section, no separate "Card reader" heading (F19); **Prep
  station** with the field "Is this till at a prep station?" (No, or a station's name) and the hint
  "If it is, that station's dishes are made right here: they don't print a ticket or show on
  kitchen screens." (F16).
- **Delete (F21, F20):** the kept-history line, `devices.delete_irreversible`, reads "Its history
  and settings are kept. To use it again, add it with Add a device; anyone logged in on it is
  logged out." in normal weight, not as a warning; a toast confirms the delete.
  _2026-12-07 (A1930): the key is now `devices.delete_kept`, drawn through the dialog's plain
  `note`._

## Part 5 — help (F4)

A **Devices** page in the guide (`apps/server/src/guide/en/` and `es/`, like `printers.md`) with
sections "Add a device", "If none of the numbers match", "A device that was deleted" and "What a
device's profile decides", and help bubbles in the dashboard's help mode on Add a device and on the
number step, linked as Printers' are in `apps/dashboard/src/help-guide.ts`.

## Part 6 — print agents say "pair" too (decision 11)

The Printers page and the print agent's own setup page take the same words. Their flow is
unchanged: an agent already keeps asking until **Add an agent** is open
(`apps/print-agent/src/setup-page.ts`), which is what Part 1 gives devices.

- Dashboard (`apps/dashboard/src/i18n/strings.ts`, every locale): `printers.join_review` "Let in"
  becomes **Pair**; `printers.join_dialog_title` becomes "Pair this print agent";
  `printers.join_waiting_title` "Print agents asking to pair"; `printers.join_none` "Nothing asking
  to pair"; `printers.pairing_hint` "New print agents can ask to pair while this dialog is open."
  **Deny**, "Previously denied" and **Add an agent** stay. Spanish "Dar de alta" becomes the
  "Emparejar" family, as for devices.
- Print agent setup page: "Waiting for approval" becomes "Waiting to be paired"; "Match this number
  in the dashboard to accept the agent." becomes "In the dashboard, press Pair next to this agent,
  then tap this number."; "This agent no longer has approval… approve the new join in the
  dashboard" says it is no longer paired and to pair it again. "Join a new network" is about Wi-Fi
  and stays.
- 2026-12-16, A1799: `printers.join_none` ends with a full stop, "Nothing asking to pair."
- 2026-12-06, A1879: the lost-pairing refusal says “This print agent is no longer paired.”
  The watcher applied the owner's [5 December refusal wording decision](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).
  The print agent shows Save when you can edit its box address. If its container fixes the address,
  the page shows the address as read-only.
- Guide (`apps/server/src/guide/en/printers.md` and `es/`): "Let in", "approve" and "approving"
  become the pair words.
- Any test that pins these strings changes with them; nothing else about print agents changes.

## Findings map

F1 Part 4 · F2 Part 4 · F3 The words · F4 Part 5 · F5 Part 3 · F6 Part 1 · F7 Part 2 · F8 Part 2 ·
F9 Part 3 · F10 Part 2 · F11 Part 3 · F12 Part 3 · F13 Part 3 · F14 Part 2 · F15 Part 2 · F16
Part 4 · F17 Part 4 · F18 Part 2 · F19 Parts 3 and 4 · F20 Parts 2, 3 and 4 · F21 Part 4 · F22
Part 2 · F23 Part 4 · F24 Part 3. The detector's three lonely-word line breaks (an edit-dialog hint,
two join hints) go with the new wording; check them in the screenshots.

## Order and dependencies

- Part 1 first, on its own PR: server and till, full review path.
- Parts 2, 3 and 6 can share a PR; Part 4 follows A1849's regrouping of what a profile supports (it
  reads those settings) and A1848 (no sign-in on kitchen screens); Part 5 last.
- Every PR shows screenshots of the changed frames, light and dark, at the frame's width, set
  beside the approved frame with the differences listed.
