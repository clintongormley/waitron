# Dashboard: the shell, people, devices and settings

Logging in, accounts, devices, printers, venue settings, staff and hours, Cloud services after going live, guest emails.

The rules for every screen are in [DESIGN.md](../../DESIGN.md), and so is what `mockups/`, `till/` and
`shots/` stand for (its "Current drawings"). A Pattern named here without a file is in this file or
there; the list at the top of its Patterns says which file holds which. Who decided each point:
[design-decisions.md](../developers/design-decisions.md#dashboard).

## Current drawings

- **Still to do, the recovery pack window and its warning:**
  `~/waitron-campaign-p/designs/a2370-8/pictures/` `09`, `10`, `20`, `20b`, `21`, and `29` in setup.
  Approved 28 December 2026 (recorded 20:08). Undo, the refusals and the phone window have no frame.
- **Shell (sidebar and account menu):** `shots/nav-a1606-1-…` to `-10-…`. Spec:
  `2026-11-26-dashboard-sidebar-and-account-menu-design.md`. Approved 26 Nov.
- **My hours:** `mockups/2026-12-02-built-twice/hX-dash-my-hours-1440.png`. Spec: one-of-each
  round 13. Approved 2 Dec. Fix my hours there is the till's window (see the Till entry), with its
  buttons in the window's footer; no dashboard frame draws it.
- **Account menu, Account settings, password codes:** `mockups/2026-12-11-a2010-account-section/png/`
  `d1`, `d2`, `d2b`, `d3`, `d4`. Spec: `2026-12-11-a2010-account-section-design.md` §5–6. Approved
  11 Dec. Later words win over `shots/nav-a1606-…` for the account menu's rows. `d4` is now the
  required password change after signing in with a temporary password: its card, fields and
  full-width action stand; its Code field and "Check your email" heading are retired (owner, 14 Dec
  2026). `d1`, `d2`, `d2b` and `d3` built in #6169. Later rules win over the pictures: required
  fields take the red star, and Save waits for a change. Each saved passkey has its own line under
  Passkeys: its name in bold, its dates small and grey, and Remove (lane P's reads, cleared by the
  watcher, 16 Dec 2026). The Google row also shows for someone already linked when Google sign-in
  is off, so they can remove it (the watcher, 16 Dec 2026). On the box's own screen the row shows
  only for someone already linked, with Remove; Set up is never offered there (the watcher, 27 Dec
  2026 10:06; A2481, #7498; not an owner decision).
- **Logging in to the Dashboard from outside:** `~/waitron-campaign-p/designs/a2407/pictures/`
  7 and 11, and `~/waitron-campaign-p/designs/a2407-email-code/pictures/` 1 to 7. Approved 26 Dec
  and 28 Dec 2026. In 7 of the second folder, "Send a new temporary password" shows only 11 minutes
  after the last request, and "Enter it in the Password field." is gone (owner, 28 Dec 2026 19:17).
- **Devices and pairing:** `mockups/2026-12-04-devices-pairing/` `d1`–`d5`, `m1`–`m7`, `d2-dark`,
  `m3-dark`. Spec: `2026-12-04-a1851-devices-and-pairing-design.md`. Approved 4 Dec. Later words win
  over the number step's picture: the grey note is gone, leaving "Tap the number {name} is showing."
  (decision 12, 6 Dec).
- **Dashboard lists on a phone:** `mockups/2026-12-07-phone-rows/` right halves of
  `staff-`, `products-`, `printers-` and `floor-plans-today-vs-rows.png`, with Devices `m7`. Spec:
  none; the owner's answer in `desk/done/20261207-1148-p-a1906-phone-rows.md`. Approved 7 Dec.
- **Device profiles:** `mockups/2026-12-04-a1849-device-profiles/` `caps`, `add`, `equip`, `list`,
  `kitchen`. Spec: `2026-12-04-a1849-device-profiles-redesign-design.md`. Approved 4 Dec. The Pass
  switch's words on the Kitchen screen tab: `mockups/2026-12-11-kitchen-boards/png/k11`, spec
  `2026-12-11-a2008-kitchen-boards-design.md` §3.14, approved 11 Dec, built in #6609.
- **A profile's home tab:** `shots/menu-editor-mock-10.png`, `-11.png`. Spec:
  `2026-11-24-device-home-page-design.md`. Approved 24 Nov.
- **Card readers:** `mockups/2026-12-04-a1854-card-readers/` `r1`–`r7`, `r9`–`r14`. Spec:
  `2026-12-04-a1854-card-readers-design.md`. Approved 4 Dec. A reader's one removal action is the last row of its ⋮, red **Delete…**, as on
  Printers and Devices; its confirmation asks "Delete <name>?" with a red **Delete** button
  (owner, 13 Dec, A2036, #5947). Set aside: `r8`, `r5`'s "Pair again…" and "Unpair from SumUp…",
  and `r14`'s test-account switch.
  While a restaurant is being prepared, a paired, switched-on SumUp reader has **Test…**
  («Probar…») after Details, as long as SumUp is connected; the Demo card reader and Stripe readers
  have none. It opens one small window. "Test Bar?" says "This charges €1.00 to the
  card you tap on Bar, then refunds it. SumUp may keep a fee.", and only **Charge €1.00** starts it.
  Then "Tap your card on Bar.", then "Refunding €1.00…"; Close leaves the test running, and Test…
  shows it again. The end is one line with a coloured dot, the facts under it, the time always
  among them, and **Test again…**, which goes back to the question: "Bar works." (green) with Charge
  and Refund; "SumUp has not confirmed the refund." (amber) with Charge and, when there is one,
  SumUp's transaction number; "SumUp has not confirmed the €1.00 charge. If it went through, it has
  not been refunded." (amber), also when nobody tapped and SumUp gave no final answer; or "Nothing
  was charged." (red), with "SumUp could not be reached." after it when that is the cause. Test
  again… is the filled button only after "Nothing was charged."; money that may be gone is never
  called not charged. While the reader is offline, Test… is greyed unless the box holds a running
  or finished test, which it then opens without Test again…; Charge €1.00 is greyed too. With such
  a reader in the list, the page's notice says "Order payments are simulated. Testing a card reader
  charges a real card." instead of "Card payments are simulated. No real card is charged."
  (`~/waitron-campaign-p/designs/a2002-rest/`; owner, 26 Dec 2026 13:07, "Yes, build it
  (Recommended)"; opening a held test offline and the words when nobody taps: the watcher and lane
  P, 26 Dec 2026, not owner decisions; A2002, #7341).
- **Printers, print queue, Add a printer, printer window, calibration, print agents:**
  `mockups/2026-12-01-printers/` `p1`–`p9`, `c1`–`c8`. Spec: `2026-12-01-printers-page-design.md`.
  Approved 1 Dec; `p1`'s columns again 5 Dec, except that the last one reads "Last sent" («Último
  envío»), not "Last printed", for every printer, and the printer's window says "Last sent {time}.":
  Waitron knows that a job was sent, not that paper came out (the watcher, 27 Dec 2026 12:16, A2514,
  #7517; not an owner decision). In that window the whole waiting count, "3 tickets are waiting.", is
  the link to the print queue, with no separate "See them" (owner, 27 Dec 2026 16:38, #7517). On a phone, the shared row of
  "Dashboard lists on a phone" (above) replaces `p3`'s table (10 Dec).
  The Printers tab has a "Venue printers" settings card between the tabs and the attention line, for
  people with Manage hardware: Receipt printer and Invoice printer, side by side on a wide screen and
  stacked on a phone, "None" first, with one Save, as the Payments card saves. The Prints of the
  printer chosen for receipts adds "Dashboard receipts", and of the one chosen for invoices
  "Dashboard invoices": each with "Booking payments" in the wide list and in the printer's window
  (`p8`), and the name alone in a phone row. A printer that prints a department's receipts, chosen
  there or inherited from the venue, adds "Department receipts" («Tickets de departamento») with the
  names of those departments in the wide list and in the printer's window, and the name of the line
  alone in a phone row (lane P's reads, 23 Dec 2026, #6954; not an owner decision). Record a payment
  starts on the printers the Venue printers card names, and staff can choose another.
  The setting: owner, 20 Dec 2026 21:05, relayed by the watcher. Its place and look: lane P's reads, cleared by the watcher
  21 Dec 2026 06:19; not an owner decision (#6674).
  A network receipt printer's address shows its port only when it is not 9100, "Network · 10.0.0.9:19109", in the printer's window and in Add a printer. After Connect finds a printer, the line says only "Printer reachable." («Impresora accesible.»), because Add is in sight. Not an owner decision: the watcher, 27 Dec 2026 09:55; the words after Connect are lane P's read, 27 Dec 2026 (A2504, #7500).
  In Print queue, a kitchen ticket that Waitron keeps trying stays "Queued", with the connection
  failure and the number of tries in small text under it, given once: "Waitron couldn't connect to
  Bar Bluetooth. Tried 6 times." On every other printout, when that line already gives the reason,
  the reason is not repeated under it; a different reason ("No print agent currently sees this
  printer.") keeps its own line, and so does the reason on a job never tried. The window that View
  printout opens gives a failure and a reason for waiting that read the same once, and two
  different reasons a line each, the failure first (lane P's reads, 28 Dec 2026, A2557, #7605; not
  an owner decision). When a printer of any kind (network, USB or Bluetooth) stops
  connecting, every ticket waiting on it gives the reason and counts in the "stuck" notice, and
  offers "Print on another printer" where another printer can take it. A job that a newer copy
  replaced says "Replaced by a newer copy. This job won't be retried.", whether the copy went to the
  same printer, another printer or by email. A kitchen ticket ended by the day close says "The
  business day ended. This job won't be retried." Both show "—" under Failed attempts and have no
  "Print on another printer" button (lane P's reads, cleared by the watcher, 27 Dec 2026 23:14,
  A2541, #7584; not an owner decision).
- **Venue settings and its tabs:** `mockups/2026-11-29-venue-settings-tabs/` `1-business`,
  `2-venue`, `3-languages`, `4-phone-business`; Tips card `mockups/2026-12-04-a1854-card-readers/r14.png`;
  the Payments card's suggested tips `mockups/2026-12-13-tip-rates/` S1–S3 (spec
  `2026-12-13-a2045-tip-rates-design.md`, #5997): each rate's box has the number at its start and
  "%" at its end, and the box at fault is also outlined in red (watcher, 14 Dec 02:18). With
  Offer tips at the till on, Suggested tips carries the star. Pressing Save with all three boxes
  empty turns the name and the three boxes red, with nothing written under them, and puts the
  cursor in the first (lane P, 28 Dec 2026, #7694; not an owner decision).
  The Staff hours card («Horas del personal»), between Payments and Privacy:
  `~/waitron-campaign-p/designs/a2677/pictures/19-month-closing-*`. It has one line, "Working days
  before the month closes", and Edit. Only a person who may manage backups, updates and certificates
  sees it, and only at a venue paid monthly. When the holiday calendar is incomplete, the sentence
  that says so stands under the value and, while editing, above the buttons.
  Spec: `2026-11-29-venue-settings-tabs-design.md`. Approved 29 Nov; Tips 4 Dec; suggested tips
  13 Dec.
  **Who gets the tips** («Quién recibe las propinas») is the last part of the Payments card, under a
  thin line, for people who may configure the venue. Two round choices: "Each waiter keeps their
  own" («Cada camarero, las suyas») and "Shared" («Se reparten»), which shows "By hours" or "Equal"
  («Por horas», «A partes iguales») under it. Then "Who takes part" («Quién participa»), a list to
  tick, and "Applies from" («Se aplica desde»), the day the choice counts from. It is a date field
  while only the first choice has been saved, so that day can still be corrected, and whenever the
  method or the people are being changed; otherwise it is plain text (Inputs / Fields, "A saved value that can
  change only together with another"). While it is the first choice, an earlier day moves the whole
  choice, the method and everybody chosen; after a later change, a day alone cannot be changed.
  With one department the choice stands in the card and uses the card's Save. With
  several, each department is a row under Save, with its choice and the number of people ("By hours
  · 4 people", or "Not chosen"), and opens a compact window with the same fields and its own Save.
  Until somebody has clocked in, "Nobody has clocked in yet." («Nadie ha fichado todavía.») stands
  in place of the choices.
  Once a choice is saved, Add user asks "Takes part in the tips" («Participa en las propinas») with
  a switch, off at first; with several departments, "Takes part in the tips of" is a list of those
  with a choice. Drawings: lane P's `~/waitron-campaign-p/designs/a793/round-2/` `one`, `one-open`,
  `own`, `first`, `many`, `many-window`, `many-own`, `many-unset`, `noclock`, `add-one` and
  `add-many`; Applies from, `~/waitron-campaign-p/designs/a793-4/`. Owner, 26 Dec 2026, 13:42, "yes
  build it" (A793, #7360); Applies from: the watcher, 26 Dec 2026, 16:53 and 18:28, not an owner
  decision (#7377).
- **Languages card and Translations:** `mockups/2026-11-28-languages-split/` `2`–`9`. Spec:
  `2026-11-28-languages-and-translations-design.md` §4. Approved 28 Nov.
- **Appearance:** `mockups/2026-11-29-appearance/` `f1`–`f10`; colour fields
  `mockups/2026-12-02-colour-pickers/` `option-colour-A1.png`, `-A1-phone.png`, `option-colour-D.png`.
  Spec: `2026-11-29-appearance-design.md`; one-of-each round 9. Approved 29 Nov; colours 2 Dec.
  Advanced → Text font upload: `mockups/2026-12-19-a2101-theme-font/` (empty, chosen, preview,
  three refusals and reopened, at 1440 and 390, light and dark, English and Spanish). Approved
  19 Dec 2026. A reopened theme shows the file's name, not the drawn "Uploaded font". A saved font
  that fails to load has no frame: as built, it shows no line (#6460).
- **Staff roles:** `mockups/2026-12-01-staff-roles-works-in/` `list-desktop`,
  `dialog-no-places`. Spec: `2026-12-01-staff-roles-works-in.md`. Approved 1 Dec. Set aside:
  `list-390`; on a phone, Staff roles, Access roles and the Stations tab of Prep stations follow
  "Dashboard lists on a phone", as built in #5819, approved 12 Dec.
- **Team pages, seven additions:** `~/waitron-campaign-p/designs/a2681/pictures/` `1b`–`1d` (Copy
  previous week), `2b`–`2d` (Published and Draft in the Rota's Month), `3b`–`3d` (one Save in Edit
  user), `4b` (Staff roles in Add user), `5b`–`5c` (Staff roles in Users), `6b`–`6e` (a permission
  that needs another), `7b`–`7c` (a role on a phone). Owner, 30 Dec 2026 17:55, "Yes, all seven
  (Recommended)" (A2681). All are built. In
  Users, Staff roles stands after Access roles, in name order with commas, "—" for none, and sorts by
  that text; with the staffing module off there is no column. "Last name, first name" starts hidden
  and can be shown from Customise columns. On a phone the line is access roles · "Staff roles:
  Waiter" · email, leaving out what is empty.
- **Approvals:** `~/waitron-campaign-p/designs/a2676/pictures/`. One page for Hours, Shift swaps, Absences and Finished days, each heading with its number, the earliest day first in the first three. One card for every request: the name or the swap's sentence, the day at the right, the facts with their breaks, the person's words in quotes, the buttons below. Disputed hours say so in amber and read Clocked, Marta proposed, Javier says, Rota. Their buttons are outlined, one per line, the card's full width on a phone and as wide as the longest elsewhere, and say the hours they give: "Keep as clocked, 19:34–23:01" when a finished shift is clocked, "Count no hours" when nothing is, neither when the clock-out is missing; "Take Javier's hours, 19:30–23:45" when he gave other, finished hours; and always "Propose other hours to Javier…". The hours in a button never break across lines. When either side has two shifts, or only a break differs, the buttons give totals instead of times: "Keep as clocked, 7 h 27 min". Keep, Count and Take send at once; Propose opens the editor. On the Dashboard each button's spoken name adds the person and the day, and the message afterwards says what was done: "Hours kept as clocked: Javier Torres, Sat 26 Dec.", "No hours counted: …" or "Hours approved: …", with one full stop also after a shortened month. In the day's window on Hours, History names the manager and the decision, in the words of My hours: "Disputed · Hours kept as clocked by Marta Ruiz." or "Disputed · Marta Ruiz counted no hours.", without "Disputed" when the employee's own hours were the clocked ones; the day keeps only Edit. A later change to that day that both sides agree ends the dispute, and both pages keep the earlier decision with its manager's name, followed by "A newer change replaced this request."; a change still waiting or declined ends nothing. Decline asks first, with an optional reason the employee sees. A finished day an hour or more from the rota, or with 0 minutes, stands first, says so in amber, and is approved only from its own window. Clocked time adds up each clocked shift from its own clock-in to its own clock-out, breaks included, and is compared with the planned shifts. Its number in the menu counts finished days too. (Owner, 30 Dec 2026, "Yes, as drawn (Recommended)"; how the time is compared: the watcher, 30 Dec 2026 17:56, not an owner decision; A2676.) Built so far: the one page, its order, headings and numbers, the swap and absence cards, and Decline's question with its optional reason, up to 500 characters. The label names who will read it: "Reason Lucía will see (optional)", or both people for a swap. Closing the window with a reason typed asks first. When another manager decided first, the window closes, the card goes, and the message names the manager, the decision and the request: the white line when the outcome is the same, with the keyboard on the next request's name; the amber strip when it is not, with the keyboard on that kind's heading, or on the page's title when the heading has gone. In a dispute the outcome is the hours. The keyboard never lands on the next request's Approve. Worker and Date stay below the lists for now. Built too: the facts on the hours cards and the buttons on disputed ones, on the Dashboard and on the till's To approve. A request reads Asks for in bold with its total, Department when one was given, Clocked, Rota. A dispute reads Clocked, the manager's proposal and the employee's version, each with its total when known and none in bold, then Rota. The proposal keeps the times as they stood when it was sent, with anything clocked later; a correction approved later can change only Clocked and the employee's version. Breaks sit under their own shift, except on the Rota row, which shows only the planned times. On every row but Rota, a time range and a total each stay whole; when both do not fit on one line, the total goes under the range. The amber Disputed shows on the Dashboard only, as the till keeps that heading. The box keeps an optional reason with a declined request, and the employee reads it in quotation marks on the till and the Dashboard. In a day of My hours, a declined request shows the employee's own words in quotation marks, then Declined on the next line, followed by the manager's reason when there is one. In My schedule the reason is the last line of a declined swap or absence. A question about a clock-out or missing times that comes back after a decline shows the reason once, also when the request only added a break; where the till draws that question inside the day, the day leaves the declined request out. Both people in a swap read the reason. The till lists a declined swap only while one of its shifts is still ahead; the Dashboard keeps them all. Not built yet: the days far from the rota.
- **Hours:** `~/waitron-campaign-p/designs/a2677/pictures/`. One page for one person or Everyone, one pay period at a time, newest day first. Each shift says in words how it differs from the rota: late and left early from 10 minutes and at any length, "longer" from 10 minutes, "shorter" only for a shift of 0 minutes; a break is never a difference. Amber until the day is approved or the month is closed, then grey; a finished day not approved says "Not approved yet" in grey, as on My hours. Everyone opens with "Only differences" on. Pressing a day opens the window of My hours with the person's name, the difference beside its time (or "shorter" under the total, never beside the break), what is waiting, and History; a request or a dispute is decided on Approvals. Edit on a day where one change of your own still waits for the employee opens with the times and the reason you proposed; a break or shift you added can be removed again, unless the employee asked for a missing time of the same kind. Saving times replaces that change, so the employee has one question for the whole day. A time you put back as recorded, to the minute, is not sent; when that leaves no time to send, Save stays off, even with a department changed. A department changed alone, with the times untouched, saves without a new question, and your change keeps waiting. A time the employee asked for is always sent; kept as recorded, it reads "Proposed time: 18:00 · Manager". Month closing is set in Venue settings › Venue, on the Staff hours card. One small grey line stays under the month: "Month closes 8 Jan 2027 05:00", with Change for whoever may change it, or a padlock and "Month closed 4 Dec 05:00" with no Change. The line always writes the day, never Today or Yesterday, because it stands inside a sentence. With no closing date there is no line. When the holiday calendar is incomplete, the sentence that says so stands under it, small and grey. Replaces the Hours page and Planned vs actual of 2 Dec 2026. (Owner, 30 Dec 2026 17:52, "Yes, as drawn, from 10 minutes (Recommended)"; that a break is never a difference: the watcher, 30 Dec 2026 17:08, not an owner decision; A2677.) Built: the export window's From and To, both days included, in Hours and My hours; the Staff hours card; the closing line; the day's window. Its foot is Close, then Edit and Approve on a finished day not yet approved; Close and Go to Approvals when a request, a dispute or leave waits for a decision; Close and Open My hours on your own day; Close and Edit on any other day, also while a change waits for the employee. Approve and Save close the window, a white line at the foot of the page says so, and the keyboard returns to the day. The arrows step by the venue's pay period, and › is off at the period that holds today. A day with no finished shift has no total. "Not on the rota" marks a finished shift only when that person has a published shift in the same calendar month. Approved leave with nothing clocked shows only its name, muted. Marks follow the times on one line and wrap only when it is full; on a phone each has its own line. Close, Approve and Save return to the same person, period and place in the list. The old address `/planned-actual` opens Hours; somebody who may not see Hours gets their usual first page. Not built yet: "Shifts on the rota so far" still counts unpaid breaks and shifts that have not ended; Cloud's reminder opens the current period.
- **Contracts, Rule profiles, the Rota by person or role, and Hours' Totals tab:** `~/waitron-campaign-shared/mockups/2026-12-30-contracts-and-rota-rules/pictures/`, with `design.md` beside the folder; its other folders are earlier rounds. Spec: `2026-12-30-contracts-and-rota-rules-design.md`. Contracts, a Team page: `01` to `09`, and `14` after Add user. Rule profiles: `10` to `13`. Open contract… in a person's menu in Users: `15`. The Rota with Person | Role, its warnings and its cost: `16` to `23`. Hours' Totals tab, beside Days: `24` to `29b`. The Time off and holidays card on one person's Hours and in My hours: `30` to `32`. No drawing: Add contract, two dates in a limit's grey line, Booked under Taken, and "contract ended" in the cost's list. Built so far: the Rota's Person | Role, without hours over the contract, No contract, a person's menu, the list behind the warning count or the staff cost.
- **Approvals, the shifts an absence affects:** `~/waitron-campaign-p/designs/a2528/pictures/`. Under its first line, an absence request lists the person's shifts that approving removes ("Shifts that will be removed:" / «Turnos que se quitarán:»), then the published ones that stay because they have started ("Already started, stay:" / «Ya empezados, se mantienen:»). Each label has its own form for one shift. Each shift is one line with its day and times, earliest first, small and muted; where the row is too narrow, the times go under the day. All are listed, never "and N more". A shift whose draft and published hours differ has a line for each, and a draft is not marked. A group with no shifts has no label. Set aside: the line that starts with a dot in `1-two-shifts`, `2-none`, `4-all` and `5-two-weeks` in Spanish at 390; the dot stays with the word before it (`phoneRowJoined`) and the date stays whole. (The lists, their words and their look: owner, 27 Dec 2026, "Yes, as drawn (Recommended)". Only published shifts under "Already started", and both sets of hours: the watcher, 27 Dec 2026 18:42; the dot: the watcher, 27 Dec 2026 18:58; not owner decisions; A2528, #7559.)
- **Connecting a live box in place of its preparation box (Cloud services):**
  `mockups/2026-12-23-practice-to-live/` `1-connect-live-*`. Between the business and the buttons,
  the page says what the press ends, then "This can't be undone." in bold on its own line. There is no
  second window, and an ordinary connection shows neither line. Chosen by the owner, 23 Dec 2026
  12:05, "Keep 30 days, words only (Recommended)" (desk
  `done/20261223-0930-b-a2305-1-practice-to-live.md`). Set aside: `1b`, and the words about deleted
  backups in `1`; the final words are the watcher's (A2305, #6939).
- **After going live while connected (Cloud services):** the box moves its Cloud connection over by
  itself, and until then the page is the "Not connected" card with the reports switch. On the main
  box the state line says "Connecting to Waitron Cloud" («Conectando con Waitron Cloud») while the
  box is trying, and "Not connected to Waitron Cloud" once Cloud has refused; under it, "You can
  keep selling." («Puedes seguir vendiendo.»). A refusal is the red line above the buttons, which
  start at the left as Connect to Cloud does; none is filled. A lost request or a key conflict
  offers **Start again**. A plan that belongs to another business, or an account with no active
  owner, offers **Try again** and **Open Waitron Cloud**, never Start again, which would tie the
  live restaurant to the practice business. When Waitron Cloud cannot store the restaurant's
  backups, **Try again** stands alone, because nothing in the account can change that. No sentence
  suggests that somebody else has registered the tax ID. A box that is not the main one keeps "Not
  connected to Waitron Cloud", says that it is not the main box, and has neither the selling
  sentence nor any of these buttons. A failing connection's alert opens this page. A restaurant
  meets this card once Waitron Cloud has switched on going live while connected (A2581). The
  buttons for the plan, the watcher, 28 Dec 2026 23:21; naming the missing owner and the backups,
  the watcher, 23:50; the words and places, lanes J's and P's; not owner decisions (A2581, #7723).
- **The old box after the restaurant goes live on another one (Cloud services):**
  `mockups/2026-12-23-practice-to-live/` `2-old-box-ended-*`. It says that the restaurant sells on
  another box and that Cloud access has ended, with no way to connect again. Shown to the owner in
  A2305's question, 23 Dec 2026 12:05. Set aside: `2b` (#7008).
- **Find a customer:** `~/waitron-campaign/receipts/a2374/built-3/`. Third in the sidebar, with the
  `search` icon. One field, then one table: Customer, Visit, Date, Status, Total. A number typed in
  full comes first, then Coming up, soonest first, then Past, latest first; the two headings show
  only when both have rows. Fifty rows, then Show more. A row opens Edit booking, View details or a
  past booking's facts (576 px wide) over the results. Money paid on a booking shows under its
  visit, as on Bookings. A booking still Booked or Seated, or with any payment, has the ⋮ of
  Bookings at every width; every other row has ›. Bookings has a field that opens this page. Owner,
  23 Dec 2026 15:32: "all of these fields should be searchable from a single text box, using full
  text search"; 24 Dec 2026 13:22: "bo li and li bo should both be searchable" and "it should be a
  single table with search results, and you can click each row to see the details"; 14:03: "we may
  want to search for their orders or bookings or other stuff like that". The look: owner, 24 Dec
  2026 17:37, "Yes, build it (Recommended)" (desk
  `done/20261224-1716-a-a2374-1-find-a-customer.md`). Built in #7216. For administrators, ⋮ beside
  the title holds Copy a customer's data…, which shows the ticks and the selection bar with Download
  ZIP, up to 500 visits at once. Emailed receipts go in as PDFs: owner, 24 Dec 2026 14:03, "yes,
  with receipts". When the copy leaves out a detail that is not known to be the customer's, a plain
  `wt-notice` directly under the bar names it, "Left out of the ZIP: marta@example.com, 612 345
  678." («No incluido en el ZIP: …»), the first three and then "and 4 more"; it stays until the next
  Download ZIP, Cancel or leaving the page. The README in the ZIP says only that something was left
  out (the watcher, 25 Dec 2026 21:12; the words and how long the line stays, lane P's read; not an
  owner decision). `~/waitron-campaign/receipts/a2374/built-5/`. Built in #7239.
- **System > Email, "Guest emails":** `~/waitron-campaign-h/receipts/a2358/drawings-4/` `ready-3`,
  `ready-blank`, `ready-error`, `ready-long`, `ready-es`, `scroll`; the emails are `ready-guest`,
  `ready-default-guest` and `receipt-guest`. Owner, 25 Dec 2026 11:13, "Yes, but make each email
  collapsible." (desk `done/20261224-2302-h-a2358-email-words.md`); as built, 26 Dec 2026 10:35
  (#7247). A card of its own straight after the Mail server card, as wide as it. It shows when the
  venue has its own mail server saved, or on a development box, and never in Demo. It stays hidden
  where email goes through Waitron Cloud, until Cloud carries the words; words already saved are
  kept. Anyone with Manage backups, updates and
  certificates can write them (opening Email also needs Manage staff details), and they come across at go-live (the
  watcher, 26 Dec 2026 02:01 and 02:04; not owner decisions). Under the heading "Guest emails"
  («Correos a clientes», not the drawing's «Correos para clientes»), "Order ready" («Pedido listo»)
  and "Collection receipt" («Recibo de recogida») are each a `wt-disclosure` with a thin line above
  it, closed at first, with no summary line; headings and boxes run the card's full content width. A
  section with an error is open and cannot be closed. Each holds one box for each of its languages,
  labelled "Message · Spanish": the menu's languages for Order ready, the receipt's for Collection
  receipt. Each box is the ordinary tinted field, starts at two lines and grows with the text; the
  label stays small at the top. Under each box, nearer to it than to the next, a row starts with a
  small muted "Insert", then underlined links 16 px apart: Order number and Venue name for Order
  ready; Receipt number, Total and Venue name for the receipt. A link puts its own name in braces at
  the cursor, in the Dashboard's language, such as {order number}, and is faded while that part is in
  the box. A blank Order ready box shows Waitron's words in muted text after the ↳ arrow; a blank
  receipt box shows only its label. A message may not be longer than 300 characters or hold a web
  address, and one for Order ready may not hold a line break. An error is a red label, a red bottom
  line and a small red sentence under the box, above the Insert row, with "1 field is not valid." in
  red above Save. One Save at the right for the whole card, grey until a word changes and while a box
  has an error, otherwise teal; on a phone it stays at the bottom of the screen while the card
  scrolls. No Cancel, no preview and no explaining sentence. Set aside: the always-open sections, and
  the larger logo in the Order ready emails.

### Screens with no approved drawing

**The Dashboard's "Confirm it is you" window** (no frame; owner, 13 Dec 2026, 22:40; Set password, watcher, 13 Dec 2026, 23:47; recorded in lane K's questions for #5965): it opens with its title and the sign-in fields, with no introductory sentence. When the account has no password or passkey, the red line "Your account has no password or passkey." («Tu cuenta no tiene contraseña ni llave de acceso.») sits 16 px under the title, above **Cancel** and **Set password**, in a window of the compact width (`--wt-modal-compact-width`). Set password asks the box for the emailed temporary password while the person is still signed in; its button shows it is busy, and Cancel still works. When the box refuses or cannot be reached, the window and the session stay, and the refusal takes the place of the line about the account, never beside it: "This box cannot send email. The temporary password was not sent." («Este servidor no puede enviar correos. No se ha enviado la contraseña temporal.»), with the same two buttons. At the next press the line about the account comes back until the box answers. When the box accepts, the window closes and, after the unsaved-work check, the person is signed out to the sign-in card's password step, with the same muted line and counting-down link as after "I've forgotten my password" (A code or temporary password from an email); the minute counts from the box's answer, not from when the card appears. Keep editing at that check leaves them signed in with their work, the email already requested (A2390, #7174; not an owner decision). When the person's sign-in details cannot be read, the body says "Your sign-in details could not be loaded." with a **Try again** button, and Continue is greyed; this is not yet the failed-load panel (Couldn't load). Drawn by `apps/dashboard/src/widgets/fresh-sign-in-dialog.ts` and `fresh-sign-in.ts`.

## Patterns

### Signing in for one action, in place (Dashboard)

- **The window's title says who and for what:** "Sign in as an administrator to go back to Preparation". It says "manager" for every right a manager has as delivered, and "administrator" only where no manager has it. The action named is the one pressed. No sentence stands under the title, and "Please log in to continue" and "Remember my email" are left out. The card is as wide as the title. Cancel is at the left.
- **The Email field opens empty,** also on a device that remembers somebody, and the window never changes whom the device remembers.
- **What goes on without a second press,** after signing in with a password or a passkey: a refund, Keep as tip, Check again in an order, a booking's answer, and opening a page, the devices or Box status. Everything else comes back to its page to be pressed again: Table codes and Tax filing keep what was chosen or written, and Validate certificate comes back to its window, with nothing checked yet. Choose what to turn on opens its window, and nothing restarts until Turn on and restart is pressed (lane P's reads, not an owner decision).
- **Google leaves the page:** the person comes back to it signed in, nothing chosen or written is kept, and the action is pressed again.
- **Owner decision:** the title, no sentence under it, the two things left out and Cancel at the left, 28 Dec 2026 (recorded 20:08), `~/waitron-campaign-p/designs/a2370-8/`. The two role words and the action named, the watcher, 29 Dec 2026 03:08 and 03:13; the empty Email, and what goes on and what comes back, the watcher, 29 Dec 2026 03:27. The card's width and the words about Google are lane P's, from the build. Not owner decisions (A2370, #7749).
