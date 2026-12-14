# The kitchen and preparation — detail

The open entries are listed in [the backlog](../backlog.md), under "The kitchen and preparation". This file holds
their full text.

## KDS operations — low priority (A9)

Order routing is built (item→station, station→printer, receipt→printer). Gaps: a routing audit
view (a routing cell keeps no record of who changed it or when — the most useful to close); no
station `type`/`kind`; single-target only (no fan-out or per-modifier rules; period choices came
with A366 slice 4). Venue-made table statuses were retired by A757 slice 2 (2026-10-19); kitchen
statuses are partial — preparation mode is a fixed enum, and a user-definable kitchen-status list
does not exist.

## Task 5 (#750, kitchen, pass and table screen by group; printing problems)

Left open:

- A switched-off printer's printing problem keeps showing until the printer is switched on
  and a Reprint prints there; there is no way to dismiss one.
- Only dishes whose unit does not print on the ticket — sold in Each by the unit's identity
  (`readLinesSoldInEach`), or with no unit recorded on the line — are added together or split;
  a venue-made unit that counts pieces (a "portion"), even one spelled like Each, prints line
  by line, because nothing records a unit's kind (a unit field would need a migration).
- Each new group Ready command moves the party's revision, so a waiter's open table screen meets
  `party.out_of_date` after it and reads again.
- The pass's Ready records no `order_events` row, so who pressed them is
  recorded nowhere readable; a new kind changes that append-only table's check, which is a
  core migration.

## Task 6 (#761, HOLD tickets in advance)

Left open:

- A group's HOLD paper is recorded per station, not per printer
  (`order_group_hold_stations`), so a correction after replacing the station's printer goes to
  the new printer. Reproduced on 2026-11-16 from `8d65e53f22`: HOLD on Grill/pass, then replace
  Grill's printer with Fryer and cancel the requested burger; cancellation went to Fryer, not
  Grill. Existing `kitchen_print_job_lines` links identify the original recipient while an
  original dish survives. An added-portion/removal/cancellation control found no such links for
  the remaining correction-only dish. HOLD CHANGED/CANCELLED jobs carry no dish links.
  The unchanged-printer control retained Grill/pass output; the [A1369 evidence](../superpowers/plans/2026-11-16-held-dish-reprint.md#evidence-and-scope)
  records both reproductions. Recipient routing is kept as built (deferred by the watcher on 2026-11-16, kept by the watcher 2026-11-24, not asked).

## KDS corrections deferred from #191

- **KDS corrections deferred from #191** (owner, 2026-09-01): hold-on-send without courses plus a
  venue disable setting; FP-1's empty-named child-modifier row; a device-scoped collect route. Then
  the low-priority KDS list under
  [KDS operations](../backlog/kitchen.md#kds-operations--low-priority-a9).

## Mark a new dish as urgent

- **Mark a new dish as urgent** (owner, 2026-09-27). A waiter can already send a new dish straight
  to the kitchen ("cook this now, don't hold it") under every release setting; the owner would like
  a way to add urgency to it too, so the kitchen sees it flagged. Nothing like it exists today. Not
  designed: what the flag looks like on the kitchen screen, the pass and a printed ticket, and who
  may set it. A773 assigns requests to cook held work to the waiter.

## Changing sent lines and the kitchen screen (Task 7c, #710, and the kitchen fixes after it)

The till's API client has no general request timeout (only the kitchen refresh and menu-state reads are bounded, at 25 seconds, and a table's round
sends and offer reloads, at 150 seconds). A refusal that lands after the tab is paid, or after a
server switch, shows the ordinary unnamed message.

## Bundle: Held paper followups

1 entry, size M.

- **Loose ends left by service Task 6 (#761, HOLD tickets in advance).**
  [Detail](kitchen.md#task-6-761-hold-tickets-in-advance)

## Decisions and deliberate limits

- Joined parties with matching group numbers can both name the joined tables. The watcher kept this on 2026-11-25. Moving and reseating guests made the proposed split labels wrong. See Lane F `receipts/till-kitchen-small/kitchen-finish-review.md`.
- MOVED slips can use the joined label for a printed HOLD group when bills merge. The watcher kept this on 2026-11-25. See Lane F `receipts/till-kitchen-small/kitchen-finish-review-second.md`.

### A dish that is Ready keeps ageing, and the pass keeps its own late colour (owner, 2026-11-24; A1139, A1250)

The owner: "the ready column is for the waiter, and for the cook to say "hurry up, the food is getting
cold". so leave it as it is". A kitchen card whose dishes are all Ready keeps its minutes and its late
colour. On the pass, a Ready dish's edge colour, the overdue count and the Forgotten mark age from when
the dish was sent (`passItemBand`, `apps/till/src/state/pass-view.ts`), and a late card's edge is
`--wt-color-primary` where the station board's is `--wt-color-warning`.

### A move made from the old station's own screen still gives that station its notice (owner, 2026-10-10; A439)

`moveDishesToStation` (`apps/server/src/station-move.ts`) gives the old station a "moved" notice, and a
correction slip where its ticket printed, whoever moved the dish. The owner kept the self-notice.

### Kitchen paper and screens name stations, never what a station makes (owner, 2026-11-04)

The cue under a course heading reads "Goes with {station names}", not "Goes with kitchen food": "Waitron doesn't know that the other prep station is a kitchen and that the product is food. The wording needs to be more generic."

### A moved dish keeps its kitchen status (owner, 2026-09-01)

A sent dish moved to another bill or table (Merge bills, Move dishes, Split table) keeps its status
on its station's screen and is not sent again: its station gets only a MOVED slip, where it prints
them. A dish whose course group has fired cannot move to another course group, and no dish can move
into a fired one (`group.not_held`). Checked by "a moved dish keeps its kitchen state and is not sent
again" in `apps/server/src/move-merge.test.ts`, and by "refuses to move a line OUT of a fired group"
and "fire the mains, then move a Steak into them" in `apps/server/src/order-group-release.test.ts`.

### A switched-off course uses Fire now (owner, 2026-10-17; C80)

A dish whose course is switched off follows the no-course rule: Fire now, listed first, whether
you send it or move its bill. This replaces the earlier earliest-listed-course rule in the
[table-actions plan](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/plans/2026-09-28-table-actions.md).

### A756. The Kitchen tab split up: a Courses page, a department Service tab and an Every station card

**A756 (owner, 2026-10-16) — the owner approved the mock-ups.** The canvas they
were drawn on is [here](https://claude.ai/artifact/GKV4JTKfn1hpbxxoskbpBT) (owner's account only).

**Changed by A773 (owner, 2026-10-16, the same day).** These replace parts of the mock-ups:

- "Who fires held courses" is dropped, not moved to departments.
- There is no "Every station" card: every station setting is set on each station.
- Stations gain "Waits for the pass", and the Courses page gains "Held until fired".
- "Changes after sending" has three values (A773 revision, owner 2026-10-17): no changes; while
  held; while held or waiting. It decides when a sent dish can be recalled.

See [A773's spec §7](../superpowers/specs/2026-10-16-a773-courses-and-groups-design.md#7-settings--changes-to-a756).
Built by A756 PRs 1–8 (plan [2026-10-18-a756-kitchen-tab-split.md](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-18-a756-kitchen-tab-split.md));
"Waits for the pass" belongs to A773-2.

### Add station sets a station's name, colour, printers and late flags only (A756 PRs 6–8)

This records the built default (plans A756 PRs 6–8), not an owner ruling; kept by the watcher 2026-11-24, not asked.
Every other choice starts at its default and is changed in the station editor: one line for
identical dishes, no held printing, MOVED slips printed, one item at a time on the screen, and
changes allowed while held or waiting.
**2026-10-26 (A797 slice 6):** Add station also sets the Ready warning time, 3 minutes by default.

### Held groups keep the switch "Print held groups in advance" (owner, 2026-10-28; A1062)

The station editor keeps its switch. Picture 10's "Held courses: Print when sent / Print when
fired" dropdown (A773) is not adopted.

### Changes after sending: every part of a dish decides, and removal is not gated (A756 PR 8, 2026-10-24)

**2026-11-11:** [R3-owner](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-r3-owner-retire-recall.md)
retires Recall and moves every sent-dish removal to Cancel item. The station setting still governs
Change dish.

**2026-12-02 (A1762, owner's answer to Change…, Q1/Q3).** "if it hasn't been started then we can
recall it and edit it or even cancel it. if it has been started then we can ask the kitchen if it
is possible to change or cancel it, and make a decision about returning money if they want to
cancel a started dish." The box's recall route (`POST /api/parties/:id/bills/:billId/recall`, PR
3a) takes a sent dish back into New order, so a dish can leave the bill without Cancel item again
(this reverses the 2026-11-11 line above for that route). A fired dish's station gets a RECALLED
slip, and a held dish whose HOLD paper printed gets HOLD CANCELLED. The recall refuses started,
discounted, set-menu, custom, partly cancelled and served dishes and bills holding money; in PR 3a
the kitchen's agreement let it take a started dish back, and since PR 3b nothing does. A started
dish the kitchen agreed to change is changed in place instead, through the sent-dish change
(`PUT /api/working-orders/:id/lines/:lineNo` with `kitchenAgreed: true`). The agreement covers one
station for the whole request (the dish's own; for a dish with no station of its own, such as a
water, the one station holding its started extras); a lower count is still refused, a bill holding
money is refused, and the station's Changes after sending setting still applies. The changed dish's
new ticket at that station is written as started, so Cancel still asks the money question, wherever
the box shows that work started (keeping the time the kitchen started it) or, when the box shows
nothing in the request started at that station, on the agreement as the kitchen's word (timed at
the change); where the box shows some of the request started there, the rest stays as it was. A
dish made at the till stays ready. Removing an extra in that change takes the extra's price off
the bill without the money question (watcher, 2026-12-02 17:16; the owner confirmed it at 17:23:
"Yes, as built").

**2026-12-03 (A1762 PR 4a):** the till's Change… takes a held dish back to New order and opens it
there, asks of a fired dish "Has the kitchen started it?" (Not started yet recalls it, Started opens
the Change dish window), still opens the window for a started dish, and is hidden on a bill holding
money and on discounted, set-menu, own-price and partly cancelled dishes.

**2026-12-05 (A1762 PR 4b):** for a started dish Change… says the kitchen has started it, then
offers The kitchen can change it (the Change dish window, every save sending `kitchenAgreed`) or
Cancel it instead… (Cancel item, not asking again whether preparation started).
**2026-12-06 (A1762 PR 5b-1):** Cancel it instead… now opens the Cancel sheet, still not asking again.

**2026-11-25 (A1080, owner's answer B of 2026-10-25).** If the save encounters "already fired",
it keeps checking the other affected dishes for "already started". Paid, served and already-sent
refusals still stop the save when encountered first. Checks such as paid work, served work and
allowed options can refuse a dish before its started check. An unchanged dish or a quantity
increase on its own leaves the started work alone. When the save keeps all sent quantities and
extras, it checks a new dish's menu version before the in-place edits.

For a change to one dish, the started check comes before the station's changes-after-sending
policy. Since A1382 (owner, 2026-11-07), a bare quantity raise of a started dish is not refused as
started: the extra goes to the kitchen as a new line, and Changes after sending still decides it. Otherwise the dish's own station and the station of each extra routed elsewhere must all
allow the change. A dish with no kitchen record, on it or on any of its extras, can be recalled whatever the
stations allow (A773-1 open
point 4's answer A said so). A "Not allowed" station also refuses changes to a held dish, which the
venue switch allowed through line edits.

**Earlier removal rule (controller, 2026-10-24).** At a "Not allowed" station, removing a waiting
dish or lowering its quantity through an order edit went through as a Void with its notice. The
venue switch had refused it when off. The station setting decided only Recall and changes.

### A756 point 1. Courses have their own page under Products and menus (owner, 2026-10-16)

Courses get their own page under Products and menus, because products name them: a list with drag
handles, Add course, and Delete in each row's menu (courses already delete through
`wt-delete-dialog`).

### A756 point 3. Changes after sending and held-course printing are set per station (owner, 2026-10-16)

The switch exists for a printer-only station, which cannot see a change. A dish is believed to go
to exactly one station (routing is single-target, A9), so one station answers whether an item may
change; check that against the code when PR 8 is picked up. **2026-10-24 (A756 PR 8):** checked — a
dish's own work is at one station, its split-off extras can be at others, and every part must allow
the change (plan PR 8 Decision 1).

### A725. Prep stations: up the sidebar, no Times tab or drag handles, colours that differ, a clearer station editor

**Owner decisions, 2026-10-15; implemented 2026-10-17.**

- Prep stations follows Departments and zones in the sidebar. It has Stations and Routes tabs.
  **2026-11-25:** Supervisors read planned station times in the Calendar's Show picker under the
  watcher's reading of A506-12. Choosing one station also shows its Changes after sending rule
  under the owner's A1079 answer B. The Prep stations page still needs `venue.configure`.
- Station lists use names, with the default station in its alphabetical place and its Default label
  retained. Stations have no hand-set order, reorder route or stored order column. Courses and
  zones keep their own order.
  Implementation choice, 2026-10-17: every station list uses the same Spanish alphabetical
  comparison, including accents and ñ, independently of the interface language.
- A new station without an explicit colour takes the first colour unused by active stations,
  falling back to red when all colours are used. Explicit colours stay as chosen, including
  duplicates. Server creation, provisioning, scripts and imports use this rule. Each station row
  shows its colour square.
- Add and Edit use the shared `wt-colour-chooser`, showing other stations that use a colour.
  The Edit window groups its three late-flag fields in one short row under Late flags (minutes),
  followed by one instruction to leave a field blank to use the venue setting. **2026-10-23 (A756
  PR 5):** the minutes are the station's own and required; the instruction is gone. **2026-10-26
  (A797 slice 6):** a fourth field, Ready warning, follows the three, and the Edit window sets the
  four two to a row.
- The Edit switch reads "Also list the order's dishes from other stations", with "On this station's
  tickets and kitchen screen" beneath it. "Print a slip when sent dishes move table" offers
  "Venue setting: Print" or "Venue setting: Don't print", "Print", and "Don't print". Spanish matches.
  **2026-10-23 (A756 PR 6):** the choice is the station's own: Print or Don't print.
  **2026-11-30 (owner):** it is a switch, on when the station prints the slip.
  **2026-12-14 (A2008 Stations settings):** the related-dish hint now says “On tickets and the
  till’s Station screen.” A kitchen display uses its own Stations choices.
- Configuration bundles use version 4. Older exports must be exported again from a compatible
  source; there is no conversion of station-order settings. **2026-10-19:** A757 slice 2 moved the
  export to version 5. **2026-10-21:** A841 slice 2 moved it to version 6. **2026-10-23:** A756 PR 5 moved it to version 7. **2026-10-24:** A756 PR 8 moved it to version 8. **2026-10-26:** A980 S1a2 moved it to version 9. **2026-11-02:** A1301 S17 moved it to version 10. **2026-11-10:** A1308 4a-i moved it to version 13. **2026-11-10:** A1308 4a-ii moved it to version 15.

- **Whole-order kitchen notes (A743, owner 2026-10-15).** You can give the kitchen one
  instruction above a counter order or a table party's dishes, alongside each dish's own note.
  It appears on kitchen paper and station/pass screens; later edits and removals use acknowledged
  kitchen notices. The shared order-heading region also belongs to A669's table allergy information.
  Implementation choices and checks: [plan](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-15-a743-whole-order-kitchen-note.md).

- **Routes has no Expand/Collapse control, and closing a category closes everything inside it
  (A726, owner 2026-10-15, replacing A656's one Expand/Collapse button).** A closed category shows
  only the rows with a route of their own below it, at any depth, with their path; opening a
  category under a closed parent still lists all its products. Search fills the toolbar's row,
  sharing it with Period where there are periods; on a phone, Period takes its own row below
  Search. The editor calls its fallback Station (Estación) until it holds a period route, then Any
  other time, and after last orders (Resto del día y tras últimos pedidos). Its two route fields share the row evenly, and both station
  fields end together. Clear setting stays red and sits at the left of the editor's bottom row,
  after Cancel; Save is alone on the right — since 2026-10-16 the house rule for every destructive
  action in a form's bottom row ([design-system.md](../developers/design-system.md)).

- **A counter order moved to a table sends its unsent dishes to the kitchen at the move (A660,
  owner 2026-10-15: (C), keep the rule).** A bill entering table service from another service mode
  has its never-sent dishes sent then, as a round is (`adoptZone`, `apps/server/src/move-bill.ts`,
  since #864); five cases in `party-move-bill.test.ts` ("the dishes of an open bill moved between
  service modes") pin it. The owner first chose that the dishes arrive as a held course (A660b),
  then withdrew it after a throwaway patch of that change, measured 2026-10-15, showed three costs:
  the release reminder names only the party's first held course and comes due only once food sent
  ahead of it is served, so a counter order seated at a free table is never reminded about; a
  bill holding a held course cannot move again (`group.held_leaves_party`), so a counter order
  moved to the wrong table could be corrected only by sending its food; and a paid dish could wait
  unsent with nothing prompting anyone, since `finishTable` does not look at held dishes. The same
  run found that holding alone would not do: the dishes need held kitchen items, or the course's
  Send sends nothing.
  _(2026-11-04, A803 slice 4b: a bill holding a held course can now move to another table, with its own held copy; it still cannot move to the counter.)_

- **The till's Join that pushes tables together reads what was sent from the target group's
  tables, as the floor plan's merge does (A704, owner 2026-10-15).** A counter order
  delivered to a table already in the group, whose place becomes the group's name, gets a MOVED
  slip ("From: Table 9 / To: Fiesta"); so does a party seated at one of those tables, only when
  its place changes. Both routes hand `withMovedSlips` the two tables and the target's group
  (`apps/server/src/moved-slips.ts`). The owner turned down keeping the two routes different.

- **The party's name prints on every kitchen ticket, as on MOVED slips (A683, owner 2026-10-14).**
  A named party's tickets read `Order 5 · Ana` / `Pedido 5 · Ana`, so the cook meets the name on
  the first ticket. A merged party's tickets use the name of the party it joined. Tickets for
  unnamed parties and counter orders also label the number, as `Order 5` or `Pedido 5` in the
  kitchen's language (owner, 2026-11-25).

- **A prep station's Times tab draws one track per department that sends it orders (A688, owner
  2026-10-14, mockup 2 of question A2 of A506-12).** A key above the grid names the rows in
  department order ("Rows: Restaurant · Bar"), and hovering a range names its period and
  department. A department with nothing on a date that another department fills draws an empty
  track; a date with nothing at all reads "No orders" once. A station one department feeds keeps
  one track and no key. The owner turned down one bar holding every range (two ranges at the same
  time hid each other) and one bar with a label naming both where times overlap.
  **2026-10-17:** A725 retires that standalone tab. Calendar's Show picker carries the station
  view, using department names even for a single sending department (A722 Part 3, Decision 10).
  _2026-11-15, A1546 slice 1: Calendar uses Closed in place of No orders; station comparisons
  group sender rows under station headings. See the current Calendar contract in
  [2026-11-29-calendar-redesign-design.md](../superpowers/specs/2026-11-29-calendar-redesign-design.md)._
  **2026-11-25:** The owner chose one row with joined hours per station in Calendar. See the
  [current station view](../superpowers/specs/2026-11-29-calendar-redesign-design.md).

- After approval the owner ruled that a dish made at the till is never held and the till lists
  what to make ("Make now").

- **The Routes grid blanks a zone cell only where it repeats the row's own Every zone (A507, owner
  2026-10-11, option A).** A zone cell with nothing set on the row is blank when what it inherits —
  station and period lines — is the row's own Every zone, and otherwise shows the inherited station
  in grey italics. The owner turned down blanking every inherited zone cell (option B): a category
  under one that sends Front Bar to Bar would then read as going to Kitchen from Front Bar.

- **A row's own Every zone beats a parent's setting for one zone (A507, owner 2026-10-11).**
  CLANDESTINA sets Every zone to Kitchen, so its Front Bar goes to Kitchen although Santet Deli Co
  sends Front Bar to Bar. The owner accepted it because the Routes grid makes it visible: CLANDESTINA's
  Front Bar cell is blank under its own Every zone.

- **A routing cell's period lines are written out under its station (A507, owner 2026-10-11,
  option 1)**, one per line in smaller text, in the station's style. The owner turned down a
  "+1 period" marker with the lines on hover (option 2: a scan for one station needs hovering) and
  the lines after the station on one line (option 3: crowds narrow columns).

- **The Routes search differs on purpose from the Products and Menu Structure search (A507, owner
  2026-10-11).** Those list matches flat with inline paths (A461, `menu.md` → _Decisions_);
  the Routes grid shows each match under every category above it, because those rows carry the
  stations being inherited.

- **A product's own routing choice never asks (A507, owner 2026-10-11).** What changes is the
  product clicked, its own variants and the extras that move with it as their dish, which the
  person already chose. It saves at once; a category, All categories or No category choice that
  moves products still opens the "Review route change" notice.

- **Prep station colours and the Routes grid's painting (A584, owner 2026-10-13).** The owner's
  decisions: (1) a station picks its colour from a larger set than the six menu periods use ("offer
  a bigger set than the periods use"); (2) every cell of the Routes grid is coloured, and a cell
  that follows its row's Every zone takes that station's colour but still writes no name; (3) with
  "All periods", each period line under a station gets a dot in the colour of the station it sends
  to; (4) with one period chosen, a cell shows only that period's station, with no "otherwise …"
  line; (5) the Period dropdown sits beside the search and always opens on "All periods", not
  remembered. The station editor board (twelve colours, a used colour still offered with its
  station's name under it, a new station starting on the first unused colour) was shown and not
  objected to. The colour is `kitchen_stations.colour` in the core set (`packages/db`),
  because `kitchen_stations` is core's table; it has no CHECK,
  because a CHECK makes drizzle rebuild `kitchen_stations` and a rebuild deletes its cascading
  children's rows, so the station routes and the configuration import refuse a
  colour outside the twelve, and a stored one outside them draws unpainted. With one period chosen,
  a cell that A507's rule leaves blank is named, in the "differs" style, when its station for the
  period differs from its row's Every zone's saved station for the period. "Always opens on All
  periods" is read as each time the page opens: the choice is the grid's own state, never written to
  the address or to storage. **2026-10-17, A753 point 1:**
  periods gained thirteen colours, retiring decision (1)'s "bigger set than the periods use".
  **2026-10-17, owner's A725/A783 decision:** stations use the same shared palette as periods,
  staff roles and seasons. A725 adopts the current shared list; A783 expands it to sixteen and
  changes the shared chooser layout. The historical twelve-colour board does not set today's palette.
  **2026-10-18, A783:** stations, periods, staff roles and seasons take the sixteen.

- **A prep station set not to print MOVED slips still shows the moved notice on its kitchen screen
  (A650 question C, owner 2026-10-14: the default kept).** The venue's Print MOVED slips switch and
  a station's own MOVED slips choice decide paper only. Plan:
  [2026-10-14-a650-moved-slips-design.md](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-14-a650-moved-slips-design.md) §6.
  **2026-10-23 (A756 PR 6):** the venue switch is gone; the station's own choice decides paper alone.

- **Each is decided by the unit's identity.** The till kept showing the Each unit after the
  owner's 2026-09-28 decision. Paper has shown the count alone since A663 Part 2 (owner,
  2026-10-15). On 2026-11-18 the till adopted the printed layout, including the bare count.

- **A party kitchen-note change prints one slip per affected printer and one notice per station,
  listing its affected bills (owner, 2026-11-06, A1378).** Acknowledging the notice covers every
  underlying bill row. Independent counter orders and other parties stay separate. This replaces
  A807's per-bill presentation; each row retains its original bill attribution.

- **Kitchen paper uses the saved venue zone; a reprint keeps the earliest send and separate reprint
  times (owner, 2026-11-06, A1378).** Whole quantities print without a zero fractional suffix;
  fractions keep their supplied precision. A divider ends a late-send run before an unmarked dish.

- **FIRE marks only station sections whose HOLD paper was recorded (owner, 2026-11-06, A1378).**
  A station getting its first paper stays unmarked on a shared printer's ticket.

- **Correction paper carries the current surviving party's name (owner, 2026-11-06, A1378).**
  Naming, renaming or clearing a party with outstanding printed kitchen work sends one identity
  slip per affected printer, with the old/new names and affected order numbers. Served, collected,
  abandoned, made-here-only and never-printed held work receive no name-change paper. Independent
  counter orders do not take the party's name merely because they are delivered to its table.

- **MOVED uses the station's combined/separate choice (owner, 2026-11-06, A1378).** Identical whole
  portions combine only within their group; measured and printed-as-sold items stay separate.

- **Dishes that arrive in a party get a kitchen group at the receiving party (P16, owner,
  2026-10-17: kept).** Spec §15's "leaves with them outside any group" is read as the side the bill
  leaves; the receiving party groups the dishes (the table actions plan's Task 9, #874).

- **A doneness answer prints as an indented `+` sub-line on the kitchen ticket (owner,
  2026-10-17: fine as built).**

- **A dark kitchen screen raises no dark-screen warning for a dish whose paper ticket for its
  current station printed after it was fired, even in a kitchen that works from the screen; a resend
  to another printer that staff chose counts too (watcher, 2026-11-16 21:51, lane H questions; not
  the owner's; built by #3576).** The plan's words: "completed line/station paper replaces the
  dark-screen warning even for screen-dependent kitchens; a staff-selected alternate-printer resend
  qualifies."
