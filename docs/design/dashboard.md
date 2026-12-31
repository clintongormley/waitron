# Dashboard: the shell, people and settings

Logging in, accounts, venue settings, staff and hours, Cloud services after going live, guest emails. For devices, printers, the alerts bell and Diagnostics, see [dashboard-devices.md](dashboard-devices.md).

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
- **Dashboard lists on a phone:** `mockups/2026-12-07-phone-rows/` right halves of
  `staff-`, `products-`, `printers-` and `floor-plans-today-vs-rows.png`, with Devices `m7`. Spec:
  none; the owner's answer in `desk/done/20261207-1148-p-a1906-phone-rows.md`. Approved 7 Dec.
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
- **Hours:** `~/waitron-campaign-p/designs/a2677/pictures/`. One page for one person or Everyone, one pay period at a time, newest day first. Each shift says in words how it differs from the rota: late and left early from 10 minutes and at any length, "longer" from 10 minutes, "shorter" only for a shift of 0 minutes; a break is never a difference. Amber until the day is approved or the month is closed, then grey; a finished day not approved says "Not approved yet" in grey, as on My hours. Everyone opens with "Only differences" on. Pressing a day opens the window of My hours with the person's name, the difference beside its time (or "shorter" under the total, never beside the break), what is waiting, and History; a request or a dispute is decided on Approvals. Edit on a day where one change of your own still waits for the employee opens with the times and the reason you proposed; a break or shift you added can be removed again, unless the employee asked for a missing time of the same kind. Saving times replaces that change, so the employee has one question for the whole day. A time you put back as recorded, to the minute, is not sent; when that leaves no time to send, Save stays off, even with a department changed. A department changed alone, with the times untouched, saves without a new question, and your change keeps waiting. A time the employee asked for is always sent; kept as recorded, it reads "Proposed time: 18:00 · Manager". While your own change waits, its "Waiting for {name}" box has an outlined "Withdraw change" 12 px under its words, only on the day the change belongs to. Another manager's change has no button. It acts at once, with no question and no reason; only the pressed button spins. The window then closes, the line at the foot of the page says "Change withdrawn: {name}, {day}.", and the keyboard returns to the day. The recorded times stay, the employee's question goes, and an earlier version of your change does not come back. If the change answered the employee's request or disagreement, that waits for a decision again. A department changed on a clocked shift stays changed. History keeps the change, and under its reason, in the same entry, says "Withdrawn · {name} · 6 Jan 10:10". The employee's day says "Marta withdrew a change to 10:00–19:00." («Marta retiró un cambio a las 10:00–19:00.»), without the reason. Month closing is set in Venue settings › Venue, on the Staff hours card. One small grey line stays under the month: "Month closes 8 Jan 2027 05:00", with Change for whoever may change it, or a padlock and "Month closed 4 Dec 05:00" with no Change. The line always writes the day, never Today or Yesterday, because it stands inside a sentence. With no closing date there is no line. When the holiday calendar is incomplete, the sentence that says so stands under it, small and grey. Replaces the Hours page and Planned vs actual of 2 Dec 2026. (Owner, 30 Dec 2026 17:52, "Yes, as drawn, from 10 minutes (Recommended)"; that a break is never a difference: the watcher, 30 Dec 2026 17:08, not an owner decision; A2677.) Built: the export window's From and To, both days included, in Hours and My hours; the Staff hours card; the closing line; the day's window. Its foot is Close, then Edit and Approve on a finished day not yet approved; Close and Go to Approvals when a request, a dispute or leave waits for a decision; Close and Open My hours on your own day; Close and Edit on any other day, also while a change waits for the employee. Approve and Save close the window, a white line at the foot of the page says so, and the keyboard returns to the day. The arrows step by the venue's pay period, and › is off at the period that holds today. A day with no finished shift has no total. "Not on the rota" marks a finished shift only when that person has a published shift in the same calendar month. Approved leave with nothing clocked shows only its name, muted. Marks follow the times on one line and wrap only when it is full; on a phone each has its own line. Close, Approve and Save return to the same person, period and place in the list. The old address `/planned-actual` opens Hours; somebody who may not see Hours gets their usual first page. "Shifts on the rota so far" leaves out breaks that do not count as work and shifts that have not ended. Not built yet: Cloud's reminder opens the current period.
- **Contracts, Rule profiles, the Rota by person or role, and Hours' Totals tab:** `~/waitron-campaign-shared/mockups/2026-12-30-contracts-and-rota-rules/pictures/`, with `design.md` beside the folder; its other folders are earlier rounds. Spec: `2026-12-30-contracts-and-rota-rules-design.md`. Contracts, a Team page: `01` to `09`, and `14` after Add user. Rule profiles: `10` to `13`. Open contract… in a person's menu in Users: `15`. The Rota with Person | Role, its warnings and its cost: `16` to `23`. Hours' Totals tab, beside Days: `24` to `29b`. The Time off and holidays card on one person's Hours and in My hours: `30` to `32`. No drawing: Add contract, which stands last in the Contract card while an end date is filled in and no other contract starts on or after this one, and empties the card for a contract starting the day after; Start date and End date in the window for other days, only on the first row of another contract; two dates in a limit's grey line, Booked under Taken, and "contract ended" in the cost's list. Built so far: Contracts, in the Team menu after Users, with its two tabs, the contract window with its custom rules, and Open contract… in Users, without pay or Before Waitron. A rule profile holds the most hours in a day and in a week, the most extra hours in a week, the rest between working days, split shifts, days off each week and the most days in a row; For the whole venue holds only the break. The Rota's Person | Role, with its warnings and the list behind their number, No contract, the line about missing contracts and a person's menu that holds only Open contract…, without the staff cost. Hours' Totals tab: one row for each person, by name, one month at a time, with › off in the current month and the closing line of Days under the month. Somebody who may manage the rota but not correct hours sees Totals alone, without tabs. The tabs need a pay period of one calendar month. Contract is the month's hours after public holidays and leave, so hours worked, plus those on the rota, less Contract, give the difference. "No contract" is only for somebody without one in that month; with a contract but nothing to compare, Contract and the difference are a dash. Time off and holidays are today's, whichever month is shown. Amber: time off, hours to make up and holidays from 28 days before their date, with the date under the figure; holidays from an earlier year, the newest first; and the year's difference past the profile's limit. A date, a length of time and "No contract" never break across lines. Tips show only to somebody who may both see and export reports. Four columns are hidden at first: extra hours on payroll, holiday days on payroll, night hours, and hours on public holidays. On a phone: the difference at the right, one grey line with the hours worked and, in the current month, those on the rota, and one amber line only when something must be settled. Not built yet: the person's window, and with it the row's link and ›; "Pay or time off?"; "Contract ended"; the payroll download.
- **Approvals, the shifts an absence affects:** `~/waitron-campaign-p/designs/a2528/pictures/`. Under its first line, an absence request lists the person's shifts that approving removes ("Shifts that will be removed:" / «Turnos que se quitarán:»), then the published ones that stay because they have started ("Already started, stay:" / «Ya empezados, se mantienen:»). Each label has its own form for one shift. Each shift is one line with its day and times, earliest first, small and muted; where the row is too narrow, the times go under the day. All are listed, never "and N more". A shift whose draft and published hours differ has a line for each, and a draft is not marked. A group with no shifts has no label. Set aside: the line that starts with a dot in `1-two-shifts`, `2-none`, `4-all` and `5-two-weeks` in Spanish at 390; the dot stays with the word before it (`phoneRowJoined`) and the date stays whole. (The lists, their words and their look: owner, 27 Dec 2026, "Yes, as drawn (Recommended)". Only published shifts under "Already started", and both sets of hours: the watcher, 27 Dec 2026 18:42; the dot: the watcher, 27 Dec 2026 18:58; not owner decisions; A2528, #7559.)
- **Connecting a live box in place of its preparation box (Cloud services):**
  `mockups/2026-12-23-practice-to-live/` `1-connect-live-*`. Between the venue and the buttons,
  the page says what the press ends, then "This can't be undone." in bold on its own line. There is no
  second window, and an ordinary connection shows neither line. Chosen by the owner, 23 Dec 2026
  12:05, "Keep 30 days, words only (Recommended)" (desk
  `done/20261223-0930-b-a2305-1-practice-to-live.md`). Set aside: `1b`, and the words about deleted
  backups in `1`; the final words are the watcher's (A2305, #6939).
- **Cloud services, the business and the venue:** connecting a venue, reconnecting a restored box and
  Recover a Cloud owner account show "Business" («Negocio») with the legal name, then "Venue"
  («Local») with the venue's own name, in the label words of Venue settings. The page never says
  "organisation" and never shows a shared name for a person's businesses. A restored box shows
  Previous installation first. Recovery shows Cloud account first and Request expires last, with the
  ID under the email and under each name. A row with nothing to show is left out.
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

### The contract after Add user (Dashboard)

Drawing: `14` of the Contracts and Rota entry above.

Once a new user is saved, their contract opens over Users, for somebody who may manage the rota while the workforce module is on. It is the ordinary contract window, with **Not now** in place of Cancel. Not now and Escape ask before they throw away what was typed. Closing or saving returns to Users, with focus on Add user, or on the page heading when there is no such button. The invitation's result shows on Users once the window closes. The window does not open when Add user stays open, or when the email belongs to a disabled user. Nothing shows while the contract loads, until after 5 seconds "Contract for" with the person's name, **Not now** and "Still waiting for the box…" stand above the table; a failure shows the name, Not now and the failed-load panel there, "This contract could not be opened." When neither Users nor the contract can reach the box, that one panel speaks for both. Not now, Add user, a search or any press in the list gives up a contract that has not opened yet. For somebody who no longer exists, the address is cleared and Users says "This person is no longer available.", with no Try again.

### The Rota (Dashboard)

Drawings: `16`, `16b` and `16d` to `17b`, and `20` to `22` for the warnings, of the Contracts and Rota entry above.

- **Which view:** **Person | Role**, the pick-one bar, stands beside Show at every width, except during the setup steps. Until somebody chooses, the Rota opens on Everyone by Role; the browser then keeps the last choice of both. An address that names an area or a layout wins and does not change what is kept. Back returns to the view that was on screen before a choice.
- **Role:** each staff role with a place or shift that week in the area shown, or in any area for Everyone, has a row, in name order, even when its only places fall on a closed day; on a phone, each role with a card that day has a heading. While no area has staffing needs, every staff role has a row in Everyone on a wide screen, also after shifts are added. A role's shifts and unfilled places stand together by start, then end, then the person's name, with an unfilled place last among equal times. A role used in more than one area that week names the area in grey after the time and the name or Fill, before any warning. Shifts from the week before or after, and shifts with no area or a removed one, stand last, under **Not in a slot**.
- **Person:** each person has their shifts, each with its area and staff role, named once when both have the same name. For one area it lists whoever has a shift there that week or holds a staff role needed there, even when its only places fall on a closed day, with their shifts in every area and their whole week's hours. Under the name stand the hours and any warning about the week, not the staff roles. For whoever can manage the rota, somebody with no contract on any day of that week reads "25 h · No contract" («25 h · Sin contrato»), in grey; on a phone, "25 h this week · No contract". "No contract" never breaks across lines. A shift in no slot says so on its card. On a phone the hours end in "this week", and people without a shift that day come last, under a grey **Not working**.
- **A person's menu:** in Person, ⋮ stands beside each name at every width, for whoever can manage the rota, also on a published week and for people without a contract. It holds Open contract…, with the same icon and words as in Users, a link to that person's contract. On a wide screen the menu opens to the right from the button's left edge; on a phone it lines up with the button's right edge. On a phone the button stays inside the row, at the right of the name and hours, and + Add shift keeps the row's full width. On a phone, while the week can be edited, the name still adds a shift. Back returns to the same week, Show and layout.
- **Missing contracts:** in Role on a wide screen, for whoever can manage the rota, one line above the grid names the people shown who have planned time that week and no contract: "Sofía Navarro has no contract.", or two names. With more it says "4 people have no contract." A name opens that person's contract, and the number opens Contracts. The line follows Show. It does not stand in Person or on a phone.
- **No staffing needs:** an area without them shows a box that says so, in both layouts; its Everyone button opens Everyone by Person. Everyone shows its own box only in Role.
- **Warnings:** the number of warnings is the same in both layouts. In Everyone it counts every warning, also those of somebody whose account is no longer active. For one area it covers the people Person lists, for their whole week. Publish covers everyone.
- **Shifts and places:** while a week can be edited, **+ Add shift** shows in every row, or on a phone once for the day in Role and under each name in Person, as a dashed box at least 44 px high. While a place is being filled, the grid stays as drawn and cannot be pressed. Shift cards are at least 44 px high with text of at least 12 px. A shift beyond what is needed says **not needed**. An unfilled place says **Fill** while the week can be edited and **Unfilled** («Sin cubrir») when it is published or the person cannot edit.
- **Days:** the day's heading carries Month's filled **Today** mark and a special day's name; the phone's row of days marks today's number. A special day says **Closed** only when the whole venue is closed. On that day shifts already given stay, and neither Week nor Month counts or offers its unfilled places. A week closed throughout keeps its day headings and never asks for staffing to be set. Any other day says **Closed** when no department opens and the area shown has no places. Planned and contracted hours follow Durations on both sides: `16 h 30 min / 40 h`.
- **The Rota's warnings:** giving a shift to somebody on approved leave, or already on a shift at that time, asks once in a compact window, "Give Laia this shift?" («¿Asignar este turno a Laia?»). It names the shift by day, area, staff role and time, then the clash: "On leave that day." or "Already working 09:00–14:00 · Kitchen." Cancel is at the left, and Fill or Save in teal at the right. It never refuses. A saved shift asks again only when its person or a time changes; a change that also withdraws a swap says so in the same window. Both clashing cards say why in red: "also working 09:00–14:00 · Kitchen", or "on leave". On a phone, a day with a clash has the amber dot even when every place is filled.
  - **Words:** a warning about a rule says the amount and whose rule it is: "10 h rest before Sat 09:00. Floor, full time: at least 12 h.", "6 h over. Contract: 40 h.", "2 h 30 min over. Contract: 30 h, and up to 6 h extra." A person's own rule is called "Custom rule". A 0 h contract gives no warning about contract hours. In the lists and when choosing a person, a rest warning about a shift outside the week shown gives its date: "before Mon 7 Dec 09:00".
  - **What a person cannot work or prefers not to:** a shift that breaks a personal rule says so in red on its card: "Cannot work on Tuesdays." («No puede trabajar los martes.»). One that goes against a preference says so in amber, below the red ones: "Prefers not to work on Sundays." («Prefiere no trabajar los domingos.»). Publish and the list behind the number show the same sentences in the same colours and order under the person's name, each once however many shifts it is about, and the number counts it once for that person. Every card keeps its own.
  - **Where they stand:** a warning about a shift is red on its card. One about a day's hours is red under that day's cards in Person, and on the person's cards that day in Role. One about the week follows the hours under the name in Person, "46 h / 40 h · 6 h over", with only "6 h over" in red; in Role it is only in the list. Hours are always grey, also above the contract. On a phone they stand before + Add shift.
  - **The number:** the week's bar shows how many warnings there are, leave and double bookings included, as a red button that opens them by person, in name order. Each person's list gives the week first, then the other rules by day, then leave and double bookings. Split shifts, leave and double bookings start with the shift's day, time and area. The list stays open while the week is read again, and closes when no warning is left or the warnings cannot be read. With none, the bar says "No warnings" in grey, only when somebody shown has a shift and a contract that week. Otherwise, and while warnings are loading or could not be read, it shows no number.
  - **Choosing a person or an open place:** what the choice would break is red under the person, and hours over the limit are red under the place. Until the rules have loaded, or when they could not be read, no warning about a rule shows, and the choice still works.
  - **Publish:** a compact window covers the whole week whatever Show says. First come the unfilled, partly uncovered and not needed places, in amber under their counts, each with its day, time, area, staff role and person where there is one. Then come the warnings by person, in red with preferences in amber, then who has a shift but no contract, in grey. Back to the rota is at the left, and Publish anyway in teal at the right. With nothing to list, or only missing contracts, there is no window, and one press publishes. A special day on which the whole venue is closed has no unfilled places; a shift somebody still holds that day keeps its counts.
  - **Former staff** keep their name on their cards in Role, in the list and in Publish. With an area chosen, their cards show no warning.
  - **Breaks:** a shift longer than the venue's break limit says "15 min break" in grey, after the area and staff role in Person and on its own line in Role, whether or not the break counts as work. Planned hours leave out a break that does not.

### Custom rules (Contracts)

Drawings: `02`, `03b` and `06` of the Contracts and Rota entry above.

- **The card** always shows, also without a contract or a rule profile; empty, it says "None". First come the days and times the person cannot work or prefers, by first weekday from Monday, then by start time: the kind in bold, and in grey its days, times and dates. Then the profile's rules that differ. Each row has Remove, whose spoken name says the whole rule with its dates. A rule whose last day has passed is not shown or counted.
- **Add rule** lists Cannot work, Works only, Prefers not to work and Prefers to work, then the profile's rules. For the first four: Days as pills from Monday, All day, on at first, then Start time and End time when it is off, and From date and Until date, both optional. The fields stand one above the other. Changing the kind keeps what was entered.
- **Done checks the rule** and marks the field that is wrong, with the reason under it. Without a day, "No day chosen." stands under the pills. Times go in 15-minute steps, and the start and the end must differ. A rule may end when the next business day starts, but not later: "The end is after 05:00, when the business day starts." Until date may be today, but not earlier, and not before From date. A half-typed time or date is marked, never dropped.
- **Saving:** these four kinds belong to the person and hold without asking Applies from, which is asked only when the contract's terms changed. The window for other dates shows and offers only the profile's rules.
- **In the list,** Custom rules shows the first of the card's rows as a sentence, with its times and dates when it has them, and counts the rest: "Cannot work on Tuesdays, 12:00–17:00 +2", "Prefers to work on Fridays, 1 – 7 Mar 2027". A time range never splits over two lines.

### Days off and days in a row

- **In a rule profile:** under Rest and days off, each has a switch. Days off each week is a dropdown: "2 days together", "1½ days together", "1 day and another day", "1 day and half a day". Most days in a row takes 1 to 14 whole days, says "1 day" at 1, and starts empty when the profile has no figure. Switched off, a rule shows no field. Both can be a custom rule in a contract, where the limit is written with its unit: "Most days in a row: 6 days".
- **In the list of profiles:** the column Days off each week says "Not checked" when the rule is off. On a phone the grey line ends with the same words: "40 h a week · 12 h rest · 1½ days together".
- **On the Rota:** both are red and name the profile, or "Custom rule". "No 2 days off together. Bar." is about the week: it stands with the person's name and hours in Person, and in Role only in Publish. "8 days in a row. Bar: at most 6." stands on the first shift past the limit in that week and counts the whole run.
- **In Publish:** a run's warning starts with its shift: "Tue 1 Dec · 09:00–17:00 · Kitchen · 8 days in a row. Bar: at most 6."
- **Choosing a person:** a days-off warning about another week starts with that week's dates: "7 – 13 Dec 2026 · No 2 days off together. Bar." When two weeks lose their days off, each has its own line and both start with their dates. A run is said once.
- **Across weeks:** each week needs a rest of its own; one pair of days off never serves two weeks. A week with nothing planned counts as free.

### Couldn't load

- **Business-day start** — Business-day start's clock preview shows its failure as this panel inside the window, under the time field and above the window's divider, with the panel's Try again in place of a separate retry button.
- **Overview** — Overview shows one panel for its two reads (the day's sales and the orders taking too long), under its heading and the day's date line, 12 px above the figures. It says "Can't reach the box." when either read could not reach it; otherwise it names the first that failed, sales first ("Sales could not be loaded." «No se pudieron cargar las ventas.»; "Orders taking too long could not be loaded." «No se pudieron cargar los pedidos que tardan demasiado.»). Its Try again repeats only the failed reads. What has loaded stays at full strength, and when one read recovers the panel names the one still failing. Orders taking too long is not drawn while its read has failed.
- **Email** — On Email, every read that cannot reach the box (the mail server settings, the daily report settings, the guest emails, the inbox, the failed deliveries and the open message) shares one "Can't reach the box." panel directly under the page heading, above the guide link, and its Try again repeats only those reads; a read that fails for another reason keeps its own panel where its content would be. While that panel speaks for them, the Mail server card is not drawn unless it already shows settings or its editor is open, the inbox is not drawn, and Couldn't deliver is not drawn when it has no rows, unless it holds the result of Resume sending. The daily report keeps its heading and introduction while that panel speaks for it, and the Guest emails card its heading alone. When the mail server settings fail for another reason, their card says "The mail server settings could not be loaded.".
- **Cloud services** — On Cloud services, every read that cannot reach the box (the status, the recovery requests, the plan, the emergency-start details and who can start) shares one "Can't reach the box." panel under the page heading, as wide as the card and 12 px above it, and its Try again repeats only those reads. The section headings, links and buttons stay, except those of a card Cloud has said it does not offer, which stays away (Loading). Any other failure is a panel in its own section, 12 px under its heading or button; the status's is at the top of the card. When the status has never loaded, its panel stands alone under the heading. The sentence that Cloud may not provide emergency hosting shows only when Cloud answers that the details are unavailable.
- **Account settings** — Account settings shows one panel for a failed read of the person's profile or of the Google settings, whatever the reason. While the profile has not been read, it stands under the window's title where the tabs and rows will be, as wide as the rows, with Close and a greyed Edit in the foot. When only the Google settings fail, it sits under the title above the tabs, and the rest of the window stays usable. While a smaller window opened from Account settings is open (Change password, Change PIN, the authenticator steps, Remove passkey), the panel is at the top of that window instead, under its title, as wide as its fields and 16 px above the first; closing that window puts it back in Account settings. It says "Can't reach the box." when either read could not reach it, otherwise "Your profile could not be loaded." («No se ha podido cargar tu perfil.») or "Google settings could not be loaded." («No se ha podido cargar la configuración de Google.»), naming the profile first. Its Try again repeats only the reads that failed and keeps any half-typed password or open removal.
- **Attendance export** — The attendance export window shows a failed read of its options under its title, 16 px above From and as wide as the fields.
- **Edit person** — In Edit person, a failed read of the languages, access roles or staff roles shows its panel under the field it fills. When several cannot reach the box, one panel under the first of those fields speaks for all of them, and its Try again repeats each. The rest of the form stays usable. "No access role" is left out until the roles have loaded. Add user does the same for its staff roles: the field stays, switched off, with the panel under it, and Save works without it.
- **Staffing month and roles** — Staffing month shows its one panel under the month controls and Show, 12 px under them and 12 px above the calendar, with the days at full strength. Staff roles shows it inside the table when no list has loaded, and 12 px above the toolbar when rows are kept, with the rows at full strength. While the staff role window is open, the page's panel moves into the window, under its title and 16 px above Name, and speaks for the page's failed reads and the window's own. The typed draft stays at full strength. Try again repeats only the reads that failed.
- **The break in the rota rules** — When someone else changed the venue's break being edited, the conflict stays on the red line and Reload stays. Only a reload that then fails adds the panel, at the end of the window's content.
- **Rota** — The Rota shows one panel for the week and its warnings, under the week controls and Show, 12 px under them and 12 px above the grid, with the grid at full strength. It says "Can't reach the box." when either read cannot reach the box; otherwise it names the week if it failed, otherwise it says "The warnings could not be loaded." Its Try again reads the week again, with its warnings, when the week failed, and otherwise only the warnings. Publish stays disabled until both reads have loaded, including after a failed refresh of a week already on screen. While Publish's window is open, the page's panel moves into the window, under its title and above the warnings, and Publish week stays disabled until both reads load. The open-slots menu and the slot picker show no panel of their own.
- **Business** — Venue settings › Business shows one "Can't reach the box." panel under the tabs when the business details, the AEAT certificate or both cannot reach the box, and its Try again reads again only those that could not. A section the panel speaks for is not drawn: the Business card, or the AEAT certificate card including its heading. A section that loaded stays drawn under the panel, and an install or check window already open stays open. When the box refuses the certificate's read for another reason, the AEAT certificate card shows its own panel under its heading in place of its details, and hides the details, Replace certificate or Install certificate, and Validate certificate until a read succeeds.
- **Email lists** — On Email the inbox's panel sits under the delivery line, above Refresh inbox and the messages; the failed deliveries' own panel sits under Couldn't deliver, above any rows it already has, and Retry email stays usable.
- **My hours** — On My hours the one panel sits 20 px under the period controls and 16 px above the Worked panel; while a day or Check your times is open, that window shows it under its heading instead.
- **Hours** — On Hours the one panel sits under the person and the period, 16 px above the total or the Only differences switch, and speaks for the people, the hours and the export choices. While a day is open, its window shows the panel under its heading instead, and leaves out the export choices. When the hours have not been read, the closing line is left out and ‹, › and Export are off. When the export choices have not been read, Export is left out.
- **Approvals** — On Approvals the one panel sits under the page heading, above the first list, and speaks for its four lists and a day opened with Edit; its Try again reopens that day, and when the lists also failed, one Try again repeats both. While the Dashboard's correction window is open, a failed check of a sent change shows in that window instead, 16 px under its title bar and above Shift 1, and the draft is kept.
- **Find a customer** — On Find a customer, tables that could not be loaded when Seat is pressed, and a linked booking that could not be loaded, show one panel under the search field, 12 px above the results, which stay at full strength; it is brought into view when it appears. If the search failed too, the same panel names it, and with no results to keep nothing stands under the panel. Try again repeats only the reads that failed, and a new search removes the panel.

### List rows

- **A built-in access role that shares its name with a custom one:** Access roles marks the built-in
  role with the shared grey Built in badge, as Themes does: beside the name in the wide table, and
  first on the line under the name on a phone, before People ("Integrat · Persones: Ana, Marc").
  Where a role's name is plain text (the Add user and Edit user pickers, the Users role filter, the
  roles in a Users row, the role's own page heading, and the invitation and role-change emails the
  box sends itself), the word follows the name in brackets, in lower case in every language, while
  the badge keeps its capital: "Personal (integrat)". An email goes by the reader's language and by
  the venue's roles at the moment it is sent. Users
  sorts Access roles by the name shown, so "Responsable" comes before "Responsable (integrat)". The
  role menu's label joins its two parts with a spaced dash in every language ("Rols d’accés — què
  pot fer"). The custom role keeps its plain name, and a built-in role with no clash is
  not marked. The wide name and badge are drawn by `listNameWithBadge`
  (`apps/dashboard/src/widgets/list-name-badge.ts`), which Themes and Units share.
- **Decision:** the watcher, 15 Dec 2026, not an owner decision (A2066, #6128); the lower-case word, the sort and the dash, the watcher, 20 Dec 2026 05:27 and 05:33, built in #6528, not an owner decision; the box's own emails, the watcher, 22 Dec 2026 09:43, built in #6803, not an owner decision ([receipts](../developers/design-decisions.md#list-rows)).
- **Staff roles, Access roles and Prep stations on a phone:** a staff role's or station's colour
  square stays before its name. Each detail is named by its wide column heading and a colon, and
  details are joined by " · "; a label stays beside the first word of its value, so a line may end
  in " ·" (`phoneRowLabelled`). Staff roles shows Works in and People; Access roles
  shows People. People lists up to five names, then "plus 2 more", or just "No people", without the
  label, when nobody holds the role. An access role's own page lists everyone. On Access roles, a
  person without both Manage staff details and Manage staff permissions sees the number instead of
  names, also when it is 0 ("People: 0") (the watcher, 30 Dec 2026). When somebody else changed the
  access role being edited, Reload stands in the bottom row beside Cancel, under the red line (lane
  P, 30 Dec 2026; A2680, #7949; not owner decisions). Prep stations shows Tickets printed on and Shown
  on, and Held at the pass only when it is Yes; each screen's name links to its device, at the
  text's own height, separated by commas. Today's note, such as "Closed for today → Grill", is a
  grey line of its own under the details, as a printer's note is.
- **Owner decision:** 12 Dec 2026 ([receipts](../developers/design-decisions.md#list-rows)).

### Button row and pinned footer

- **One Save in Edit user (Dashboard):** one Save covers the details, access roles and staff roles, and saves all of them or none. It is off until something changes. When somebody else changed one of the role lists meanwhile, or a chosen role no longer exists, the red line stays and Reload stands after Cancel, at the left. Reload reads only that list again, drops only what was changed in it and keeps the other changes. The keyboard then goes to the window's heading, or to Try again when the list could not be read.
