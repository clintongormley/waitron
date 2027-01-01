# Online table booking

Status: **approved by the owner on 30 December 2026** ("The rest is approved. Build the plan and queue with the watcher").
Plans: [the diary](../plans/2026-12-30-a1013-1-diary-that-counts.md), then [the guest's page](../plans/2026-12-30-a1013-2-guest-page.md).

Note, 30 December 2026: "At the upgrade" (table types) and [Bookings that already exist](#bookings-that-already-exist) are not built, because no old data is converted before Waitron is in production (`CLAUDE.md`, section 3). A venue is set up again instead. So nothing shows "Needs a type" or "Choose a department".
Drawings: `~/waitron-campaign-shared/mockups/2026-12-29-online-booking/` (`all.html` shows every picture; `design.md` explains them). Numbers such as "picture 02" are file names there.

Backlog entry: A1013. This design covers stages 1 and 2 in full and stages 3 and 4 in outline.

This is the second version. The owner went through its drawings in seven steps on 29 December, and what they said is quoted where it decided something. They had seen the first version's settings page the same day and did not approve it:

> "this page is very long and complicated and overwhelming. the profiles for each day are disconnected from the calendar and duplicates a lot of functionality, but badly. i think the main calendar needs Opening Hours | Staffing | Online booking. so we can paint which hours have which profile"

> "redesign all of this
> let's try to keep it simpler, on the table layout side there were way too many options, let's make it work for the 90%, not 99%"

So where a setting would matter to one restaurant in ten, it was left out. [What was left out](#what-was-left-out) lists each one.

What today's code does was **read** on `main` at `0f7549fa9a`; nothing was run except the drawings. File and line numbers are in [Today's code](#todays-code).

## Why

The owner, 29 December 2026:

> "we need to allow people to book tables online […] I think we should have our own booking engine so that it's free."

> "By the booking engine being free, I mean as part of the basic cloud service, not an extra that you have to pay for on top of that."

Guests should be able to book a table at any hour without calling. The venue should be able to trust what is booked: no double bookings, no room full of couples at tables for four, and no work moving names between tables.

### Goals

1. A guest books, changes and cancels a table from a phone, without an account.
2. Waitron never accepts an online booking that the room cannot seat.
3. The venue decides the rules: which parties, which tables, which times, how far ahead, and when staff are asked first.
4. Staff see online and phone bookings in one diary.

### Not goals

- TheFork and OpenTable. The owner, 29 December: "i can't see us adding an integration to them or open table". This replaces A1514's TheFork part and leaves its Google part.
- Keeping bookings in Waitron Cloud. While the box cannot be reached, no booking is taken (D88, A1013).
- Guests choosing an exact table. They choose an area.
- Guest accounts, loyalty, marketing messages, text messages.

### What would make it a failure

- The page offers a table that isn't there, or staff find two parties at one table.
- A venue must fill in a long form before the first booking. Switching it on and painting the hours must be enough to start.
- A request for 5 is refused only because it needs two tables of 4.
- Waitron moves a booking after staff have laid the room.

## Approaches considered

| | How it decides | Good | Bad |
| --- | --- | --- | --- |
| A. Count guests | Most guests at each time, as collection times do | Little to build | Accepts bookings that fit the count but no table |
| B. Give each booking a table for good | The first table that fits | Easy to explain | An early 5 on the table for 8 blocks a later 8 |
| **C. Keep an arrangement that works** | Accepts if every booking can still be seated, moving earlier ones if needed | Fills the room; never overbooks online | The most work, and staff need to see and stop moves |

**The owner chose C** (29 December). Asked "Are you happy for Waitron to move bookings between tables by itself?", they said "yes".

## The stages

Each stage works on its own. The owner agreed the order ("looks good") on 29 December. Profiles have since moved from stage 1 to stage 2, because in this version they rule online bookings only.

1. **The diary can count.** Table types, tables pushed together, and a diary that knows how long each booking lasts and which tables it holds. Staff only.
2. **The guest's page.** Booking, changing, cancelling, areas, booking profiles painted over the week, requests to staff, opening of new dates, pausing, emails, and the link for the venue's Google profile.
3. **Fewer empty tables.** Waiting list, advance payments, "Are you still coming?", saved cards.
4. **Booking inside Google.**

---

# The rules

These are the same for stages 1 and 2, except where a heading names a stage.

## Words

- **Arrival**: when guests are due. **Until**: when the table is needed back.
- **Period**: the department's own Lunch, Dinner, Bar and so on, from its opening hours.
- **Profile**: a named set of rules for online bookings, such as Quiet or Busy.
- **Booking hours**: the hours painted with a profile. Guests can arrive in them.
- **Table type**: tables of one kind, such as "Table for 4".
- **Join**: two or more tables pushed together for one booking.
- **Zone and area** are the same thing: staff screens say "zone", as the Dashboard does; the guest's page says "area". This document says "area".
- **Request**: an online booking that staff must answer. It is not a booking yet, but it holds its tables.

## Table types

The owner asked whether seats should "be configured on the floor plan instead of in bookings", and then:

> "Or have a table type, so when you add 10 of them they're all the same type of table"

A type belongs to a department and holds three things (picture 08):

| Setting | Table for 4 | Meaning |
| --- | --- | --- |
| Name | Table for 4 | |
| Seats | 4 | The most guests, on its own |
| Seats lost per joined side | 1 | How many seats go on a side that touches another table. 0 for a narrow table that seats nobody on that side anyway |

The types are listed on the department's **Floor plans** tab, under the plans (picture 07), with Add table type. In the floor plan editor a table's **Type** stands where Seats stands today (picture 09-floor-plan), and **Add tables** asks for a type instead of seats (picture 09-add-tables). Shape, size and Moveable stay on the table. A table that is different gets its own type; there are no exceptions on single tables.

Starting figure for a type with N seats: lost per joined side 0 for 1 or 2 seats, and 1 for 3 or more. *(My call.)*

A type has no smallest party. The owner: "i'm not sure this is useful. we re-optimise table allocation earlier in the day so people get the most appropriate tables". The limits by zone and party size, and [arranging the room again at every booking](#which-tables-a-booking-gets), do that work.

A new department starts with Table for 2, Table for 4 and Table for 6. The Type list ends with "Add table type…".

At the upgrade, Waitron makes one type for each number of seats in use, named "Table for N", and gives every table its type. A table with no seats, or with 0, has no type. The Floor plans tab lists such tables above the types as "Needs a type", and Waitron never chooses one by itself.

Changing a type changes every table of that type and no booking already made: a booking may stay at its table even if the new figures no longer fit it. A type used by a table cannot be deleted: its Delete… says how many tables use it.

### Pushing tables together

Nothing has to be set. The owner: "why do we have this at all? if a table is movable it can be joined with any other table, no?"

- Waitron may push together any tables of one area that are **Moveable**, the switch each table already has. One table that is not Moveable may be part of the line: it stays where it is, and the others are moved next to it. The owner: "Maybe you can join moveable tables to immoveable tables?" Two tables that are not Moveable are never joined. Nothing keeps other tables away from a table that stays put, such as a round one; staff choose other tables for that booking by hand (told to the owner on 30 December).
- They stand in a line. Each loses its "Seats lost per joined side" for each side that touches another table. A table for 4 seats 3 at an end of the line and 2 in the middle, so two seat 6 and three seat 8. A table for 2 at the end of a line seats 2, so with a table for 4 it seats 5.
- All of them must be laid out in the floor plan due at the arrival time.
- Waitron joins tables only for a party too big for any one free table. It takes tables that already stand side by side on the plan before tables that must be carried.
- The floor plan editor says under Moveable, when it is on: "For a bigger booking, Waitron can join this table to others in this zone." (picture 09-floor-plan). When it is off: "This table stays where it is. For a bigger booking, Waitron can join moveable tables to it." This also shows that **Add joined table** is not needed for that. A reader who saw only the pictures could not tell.

**Tables already joined in a floor plan.** A plan can hold two tables that stand together as one, with its own name and seats. While that plan is in use at the arrival time, they are **one table** with those seats. Its members cannot be booked separately. It keeps its own Seats box, as today, has no type, and is not pushed together with others. The editor's button for making one stays **Add joined table**, as the owner prefers: "permanent" would sound as if they can never be separated. For today, tables that staff have joined or taken away on the till count as they stand now.

## Which tables a booking gets

**A booking holds a place, not a table.** Until 2 hours before arrival, the table shown in the diary is only where the booking sits in the best arrangement so far. The owner: "we re-optimise table allocation earlier in the day so people get the most appropriate tables", and "allocate optimally".

At every booking, change and cancellation, Waitron arranges again all the bookings it may move, and takes the arrangement that has, in this order:

1. the fewest tables in use, counted over all the bookings;
2. the fewest tables that must be carried to stand together;
3. the fewest seats left empty;
4. the fewest bookings moved;
5. floor plan order.

So nobody moves unless the whole room gets better or a new party needs the room. **Example:** a couple was given the table for 8, because every smaller table was taken. When one of the others cancels, the couple goes to the free table for 2 at once, and the table for 8 is open again.

**A closed area.** The calendar can close one area, such as the terrace in winter. Waitron never chooses a table in an area that is closed at the arrival time, for guests or for staff.

Waitron never seats more guests than the seats allow. Staff may, by choosing the table themselves.

**A time is free when** the new booking can have a table while every other booking and request that overlaps it still has one. Waitron may move the others, except:

- a booking whose tables a person chose;
- a booking whose guests have arrived;
- a booking less than 2 hours away, which only staff move;
- a booking for a chosen area moves only within it.

Two bookings overlap when one arrives before the other's *until*, which includes the time to clear the table. Waitron arranges the room when a booking is made, changed or cancelled, when a table becomes unavailable or free again, and when a walk-in takes a table. Guests are not told their table, so a move sends no message.

Waitron takes the best arrangement it finds in the time it has, and never one that leaves a booking without a table it had. If it finds none for the new party in that time, the time counts as not free: Waitron never accepts an online booking without having found a place for it.

### When the room is already wrong

Staff can save a booking that has no table, or two at one table. That must not close the evening to everybody else:

- an existing booking without a table, or in a clash, is left out of the check;
- a new booking must have its own table and must not take one from, or add a clash to, any other;
- a limit staff have already passed refuses only the guests it is about. With 4 couples on the terrace and a limit of 3, another couple is refused the terrace; a party of 4 still gets a table there, and the couple may still book the dining room;
- a table that becomes free goes first to a booking that has none, earliest arrival first. This is allowed at any time, also inside the last two hours: giving a table is not moving one.

### Tables in use now

What happens in the room wins over the plan, for guests who booked and for walk-ins:

- a table is busy while its party is there. It is expected back at its *until*, or for a walk-in after the usual length (while sittings are painted: at the next sitting). After that, it counts as busy for 30 more minutes at each check;
- it is free as soon as the party leaves;
- when staff seat a walk-in on a table held for a booking, that booking moves if it still may. Otherwise the till warns before seating: "Table 7 is booked at 20:30 for Ines Prats." Staff can go on.

*(My call: the 30 minutes and the walk-in's length.)*

> 31 December 2026, watcher at 05:44 and 06:01. During [stage 1, part 7](../plans/2026-12-30-a1013-1-diary-that-counts.md#7--the-room-stays-in-order-and-walk-ins), Seat shows upcoming bookings before seating. A two-hour walk-in only reaches bookings already inside the two-hour limit. Longer stays are covered in [stage 2, part 6a](../plans/2026-12-30-a1013-2-guest-page.md).

## How long a table is kept

One length for everybody, whatever the size of the party. The owner: "Everybody gets the same slot". In stage 1 it is fixed at 2 hours. From stage 2 the profile painted at the arrival time gives it, and 2 hours apply where nothing is painted. It includes clearing the table. Staff can change any booking's *until* by hand.

## Booking hours (stage 2)

The owner: "i think the main calendar needs Opening Hours | Staffing | Online booking. so we can paint which hours have which profile".

The season week editor and the special day editor have a switch, Opening hours | Staffing. It gains a third choice, **Online booking** (picture 05). It paints as Opening hours does, with profiles instead of periods: painting over an hour replaces what was there. Where Opening hours offers Closed, this offers **No bookings**, which takes painted hours away. The opening hours stand shaded behind it, as in Staffing.

- **Painted hours are when guests can arrive.** Both ends count: 13:00–15:00 takes an arrival at 15:00. Where two painted blocks touch, the later one rules that minute. The profile at the arrival time decides everything about the booking.
- Hours without paint take no online bookings. The example leaves Bar unpainted.
- The department must also be open at the arrival time, and nobody can arrive at the moment it closes. Paint outside the opening hours does nothing.
- An arrival after midnight belongs to the evening before: it is painted, listed and paused with that day. The guest's page and emails show the real date too: "Saturday night, 00:15 (Sun 10 Jan)".
- A booking may last past the end of the paint, and past closing.
- **Staff can book any time**, painted or not.
- Each date of a special day follows its season's paint until it is painted, as in Staffing. It can also be left empty: then it takes no online bookings, even if the restaurant is open.
- A block shows its profile's name and its hours, or its sittings. A short block shows only the name.
- A new profile starts with a colour that no profile or period of the department uses.
- A new department has one profile, "Standard", and no paint. Until something is painted, the settings page says "No booking hours are painted yet." beside Paint booking hours, and the guest's page takes no bookings.
- **A season without booking hours** (the owner: "yes", 29 December; picture 01, season). Each season is painted by itself. Once something is painted anywhere, the settings page shows one amber box for the current season and one for the next, if it has no paint: "Spring has no booking hours. Its first dates open on Mon 1 Feb 2027 at 10:00.", with **Paint Spring**, which opens that season's week. For dates already open it says "Spring has no booking hours. Guests can't book from 1 Mar." It shows before the dates open, so that there is time to paint. *(My call: the next season too, not only the dates already open.)* Special days are not counted.
- One profile holds for the whole department at that hour, in every zone (the owner: "it is the same profile for the whole department, not per zone. i think that's ok"). What differs by zone is inside the profile.

**Calendar** gains "Online booking" under **Show**, in Month and Week, with one line for each department (picture 06). Its days then show the painted hours in the profiles' colours, and the key names the profiles. Pressing a day or a season opens the same editors with Online booking chosen. Staffing stays off this list, as the owner decided on 29 November (`2026-11-29-calendar-redesign-design.md`, decision 11).

Changing a profile or the paint never changes a booking already made.

## Profiles (stage 2)

A profile holds everything that differs between a quiet Tuesday and a busy Saturday. The owner: "maybe we need different profiles, eg for quite week nights and busy weekends". Pictures 03 and 04.

| Setting | Choices | Standard profile |
| --- | --- | --- |
| Colour, Name | | An unused colour, "Standard" |
| Arrival times | Any time, or Sittings | Any time |
| Any time: Times every | 15, 30 or 60 min | 30 min |
| Any time: A table is kept for | One length for everybody, 1 to 3 hours | 2 h |
| Any time: Most guests per arrival time | Guests, or No limit | No limit |
| Sittings: Guests arrive at | One time for each sitting | |
| Zones guests can book | One or more | All |
| Largest party | Guests, one number for the profile | The most any table or join takes |
| For each zone: Most bookings at the same time | No limit, None, or 1 to 20, for each party size from 1 to the largest party | No limit |
| For each zone: Tables kept for walk-ins | A number of tables | 0 |
| Staff must accept | Never, Sometimes, Always | Never |

**Any time.** Times start at the beginning of the painted hours and repeat until their end.

**Sittings.** Everybody arrives at the sitting's time. The owner: "it would be limited only by the number of tables". A sitting counts only where it falls inside painted hours, so one profile can hold lunch and dinner sittings. A table is kept until the next sitting that day, in any painted hours. If there is none, it is kept until the next painted hours that do not touch these, or the end of the business day. Staff bookings and walk-ins between two sittings follow the same rule. Such a booking has no *until*: guests read "Table for the rest of the afternoon" or "of the evening", the diary leaves the end time out, and Until is empty in the booking's window.

**Zones and party sizes.** One table with a column for each zone guests can book and a row for each party size, from 1 guest to the largest party. The owner:

> "where do we say if we accept parties of 1 or 2 or 3? and how many of each?"

> "we could keep 2 tables for couples, even though they occupy tables for 4. but we wouldn't want all of the tables for 4 to be occupied by couples. and this feels like it should be controlled by zone (no single person bookings on the terrace, but inside it is fine)"

> "it may be simpler to just have a row from 1..{largest_party}, we can collapse down the display of identical rows"

- **Rows that say the same fold into one**: "3 to 8 guests". Neighbours fold when each zone has the same answer in all of them and that answer is No limit or None; the zones may differ, so "7 to 8 guests: No limit inside, None on the terrace" is one row (picture 03). Rows with a number stay apart, because "3 to 8 guests: 2" would read as 2 bookings in all, when it means 2 of each size. *(My call.)*
- A folded row only shows the words. Its chevron opens it to one row for each size, each with its lists; while it is open, its own row is empty beside its name. With lists on the folded row, a reader took a number there for a total of all the sizes together. The rows do not fold while they are being changed; they fold when the group is closed or the profile is next opened.
- Raising Largest party adds rows. A new row says None where the row above says None, so that a zone kept to small parties stays so, and No limit elsewhere. Lowering it takes the last rows away.
- The number is the most bookings of that size that may hold a table in that zone at any one moment. None means that zone takes no party of that size. It is chosen from a list in words, because on a number box "none" and "no limit" would be one press apart. The next one is offered another zone or another time.
- Bookings, requests and staff bookings all count, in the zone where they sit. A booking on joined tables counts once. A guest who chose "Anywhere" counts where Waitron puts them, and a move to another zone keeps to that zone's limits.
- **Example** (picture 04): the terrace has one table for 2 and four for 4, and takes 3 couples. One has the table for 2 and two have tables for 4, so two tables for 4 stay free for bigger parties.
- **Largest party** and **Parties over** are two points on one scale. With 8 and 6: up to 6 guests are booked at once, 7 or 8 wait for staff, and 9 cannot book online. A zone that should take only smaller parties says None in the rows above that size.
- **Tables kept for walk-ins**: after the new booking, at least that many tables of the zone must still be free throughout its stay. They are any tables, not named ones.
- The limits hold up to the last moment. They are only a ceiling: the guest also needs a real free table.
- **They are not part of the floor plan.** The owner thought of tying profiles to floor plan sets and decided against it: "just because you have a lunch layout doesn't mean it is going to be busy or quiet […] so they do seem to be different things". If a plan has fewer tables than the limits allow, Waitron takes only what the plan can seat.
- A zone taken out of "Zones guests can book" loses its column. Its bookings already made stay.

**Staff must accept: Sometimes.** The booking becomes a request if either reason applies. An empty box shows "Off": that reason never applies.

- Parties over: more than N guests;
- Less notice than: made less than N hours before arrival.

A profile that is painted anywhere cannot be deleted. Its Delete… says where: "Busy is painted in Winter and on 24 Dec. Paint something else there first." (31 December 2026, the watcher: only a season, or a special day still to come, keeps a profile from being deleted, and the reason says only where. The plan has its words.)

> 31 December 2026. The refusal ends after the places and dates. The window offers Close. See the [refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).

### Who these rules bind

Profiles, with their zones and limits, booking hours, notice and opening of dates bind **guests**. Staff may book anything; Waitron only warns them when a table is taken. Bookings that staff make count towards the limits.

## Opening of new dates (stage 2)

The furthest day a guest can book, for the whole department:

- **Every day**: today plus N days.
- **Every week**: on a chosen weekday and time, one more week opens; N weeks are open, counting the current one.
- **Every month**: on a chosen day and time, one more month opens; the next 1, 2 or 3 months are open. Day 29, 30 or 31 means the last day of a shorter month.

The page says when the next dates open, and so do the settings ("All of March opens on Mon 1 Feb 2027 at 10:00."). A special day is not opened early. The daily and weekly choices have such a sentence too (pictures 02-dates). Standard: every day, 60 days.

## Making the booking safely (stage 2)

Times on the page are only a guide. When the guest presses Book table, the box checks everything again and saves in one step, so two guests can never both get the last table. The other sees "21:00 is now full" with the nearest times, and keeps what they typed (picture 23). Where only that area ran out of tables, the page also offers the same time in another area.

Sending the same booking twice, because of a slow connection, makes one booking. Use the method online ordering uses for repeat sending.

While a guest changes a booking, that booking's own tables count as free and its own guests do not count towards any limit, both in the times the page offers and in the check when it is saved. So the guest can move a quarter of an hour, or add a person, at the table already theirs on a full night. The old booking stands until the new one is saved.

If the change would need staff to accept it, the page asks the guest to call, and the old booking stands.

## Requests (stage 2)

- A request holds its tables exactly as a booking does, and waits. The owner: "no, it waits until someone answers".
- **Accept** makes it a booking and emails the guest. **Decline** asks for an optional message, frees the tables and emails the guest.
- The guest can withdraw it. To change it, the guest withdraws it and asks again.
- If its arrival time passes unanswered, it is marked **Missed**, leaves the list of requests, frees its tables and emails the guest "We couldn't confirm your table". The day's diary keeps showing it.
- Two people answering at once: the first answer counts, and the second is told what it was.

## Late guests (stage 2)

"Hold a late table for" (start: 15 min) is told to the guest: "If you're late, we hold your table for 15 minutes." After it, the diary and floor mark the booking **Late**. Waitron never cancels it or gives the table away; staff decide. While it is late its table still counts as taken.

# Stage 1: the diary can count

## Settings

Table types on the Floor plans tab, Type in the floor plan editor and in Add tables, as described under [Table types](#table-types). There is no booking settings page in stage 1. Everything uses the permission that already protects floor plans.

## The diary

Bookings keeps its page, date, search and Add booking. New:

- **List** (pictures 10 and 17): grouped by period, and from stage 2 by sitting where sittings are painted. Each group shows its bookings and guests. Bookings outside every period come under "Other times". Each row shows name, guests, tables and status, and from stage 2 who took the booking. Table names are the names the venue saved, joined with commas.
- **Tables** (picture 11, wide screens only): a row for each table, a column for each half hour, one block for each booking. A choice of period shows Lunch or Dinner; it opens on the current or next one. A booking on joined tables is one block across them. On tables that are not next to each other in the list, it is one block for each, with the same name.
- **What today's page has stays**: each booking's status (Booked, Seated, Completed, No-show, Cancelled), Seat, Complete, Record a payment…, and its payment lines. New: Seat shows only on the booking's own business day. On a phone it is first in the ⋮ menu, as today. On wide screens Seat (Complete, once seated) is the only button left on the row: Record a payment…, No-show, Edit… and Cancel booking, which are buttons today, move into the ⋮ menu, and so do a payment's Refund… and Email….
- **No table**: on the Tables view, an amber row above the first area, only while a booking has none. Two bookings at one table make that table's row taller, one block under the other with an amber edge, and "Table 4 is booked twice".
- **A block** on the Tables view also shows Seated, and from stage 2 Late and the guest's allergies. Pressing it opens the same ⋮ menu as the list (Seat, Record a payment…, No-show, Edit…, Cancel booking). From stage 2, pressing a request opens Decline… and Accept.

### Adding and editing (pictures 12 and 13)

- **Until** is filled in from the [usual length](#how-long-a-table-is-kept) and can be changed. It follows the time until somebody changes it by hand.
- **Table** starts at "Waitron chooses". Once Waitron has chosen, it reads "Waitron chooses: Table 5, Table 6" (picture 12). The list also has "Waitron chooses in Terrace" and so on, one for each area, for a caller who asks for one. Staff may instead choose one or more tables, Moveable or not; seats are a guide, never a limit (A429). So staff put 5 guests at a table for 4 by choosing it.
- **A table that a person chose stays.** Waitron moves only the bookings whose tables it chose. Pressing the tables Waitron chose keeps the booking there, and "Waitron chooses" gives it back. If a table a person chose is later taken away, the booking shows **No table** and Waitron finds it another.
- **Department** shows only when more than one department has tables to book.
- A taken table gives an amber warning naming the other booking, and a button for a free table when there is one. The button that saves then says **Save anyway**. Neither booking is moved, and both rows show "Table 4 is booked twice" in amber until staff move one. Today's line "Also booked: …" stays, for the other bookings that table has that day and that are Booked or Seated, and from stage 2 Requested.
- When Waitron finds no table, the same amber box says "No table is free for 6 at 20:30." Save still works, the row says **No table** in amber, and Waitron gives it a table as soon as one frees.

### Seating

Seat puts the party on every table the booking holds: several tables become one joined party with one bill, as joining on the till does. Today's seating takes one table only, so seating several at once is new work in the shared seating operation. If staff seat a party elsewhere, the booking's tables are freed. Cancelling, no-show and completing free the tables at once.

Which party a paid booking belongs to is A2591's work (on 29 December only a plan, branch `plan/i-a2591-booking-payment`), and booking payments are A2395's and A2178's (#7810, one kind of booking payment named "Advance payment", is on `main` since 29 December). This design changes neither. Its builder reads their state first.

### The floor

The floor map shows a coming booking on every table it holds: the time on the table, and "Reserved 20:30" in the list beside the map. Today it shows one table. From stage 2 it shows a request that waits for an answer in the same way, because its tables are held (picture 18-till-zone: Table 3).

## What the box must newly keep

For a booking: its department, its *until*, one or more tables, and whether a person or Waitron chose them. A booking has no department today; it can only be worked out from its table. For a department: its table types. For a table: its type. Stage 2 adds profiles, the painted hours of each season week and special day, and the settings of the Online booking tab. How to store them is the builder's choice.

### Bookings that already exist

At the upgrade each coming booking gets its table's department, otherwise the only department with tables. If there are several, it shows "Choose a department" in amber until staff do. It gets an *until* 2 hours after its arrival. One with a table keeps it, because a person chose it. One without gets a table if there is one, otherwise shows **No table**. Past bookings are not changed.

## Stage 1 is done when

- Staff can enter the example venue's table types, and the diary can show pictures 11 and 17 without the requests, their count, the ⋮ beside the title, and Booked by.
- When only three tables for 4 are free, they take a party of 8, and a party of 9 gets no table. With one of them not Moveable they still take 8; with two, nobody over 6.
- A table for 2 beside a table for 4 takes 5.
- Ten tables added at once share one type, and changing its seats changes all ten.
- With 5 on the table for 8, and only two other tables free, both for 4 and Moveable, a new party of 8 gets the table for 8 and the 5 move.
- The same case with the 5 at a table a person chose, or closer than two hours, moves nothing and says no table is free.
- A party of 12 saved with no table does not stop a party of 2 from being given a free table.
- A couple at a table for 2 is not moved when another couple books.
- A couple on the table for 8, with every smaller table taken, moves to the table for 2 whose booking is cancelled.
- Two tables joined in the day's floor plan can't be given to two parties.
- A booking past midnight, the two clock-change nights, a table taken off the plan and a day with a different plan are each tested.

---

# Stage 2: the guest's page

## What has to exist first

1. **The public way in from Cloud to an ordinary box.** It is built for online ordering and not switched on for any ordinary box.
2. **The booking addresses in both repositories.** Cloud passes only listed addresses. D88's booking section is still marked "proposed" and has to be agreed with this design.
3. **Email through Cloud for a booking.** Cloud's decision D102 is open. Without it guests get no email, so no private link: **stage 2 does not open to guests until it is answered.** It can be built and tested before then.
4. **Free means free.** Today the box refuses when remote access is not in the venue's plan (`plan_required`). The basic Cloud service must include the booking page.

## The page

It uses the venue's guest page, colours and languages (pictures 20 to 25).

1. **The venue's address** gains "Book a table", with one row for each department that takes bookings. With one department and nothing else on offer, it opens the booking page directly.
2. **Choosing**: guests, day, area, time. Days that are closed or full for that party, in every area, are not among the first seven days shown; in the month they are grey and cannot be pressed. Full times are left out. Sittings say until when the table is theirs. Areas show only when the profile of that time offers more than one that takes the party and has a table, or tables that can be joined, big enough for it. When the chosen area is full, the page offers the other areas that day first, then the nearest days. When a day doesn't take a party that large, it says "There is no availability for 9 or more guests on Sat 16 Jan." The page never explains the venue's limits. The venue's message stands under "Book a table" on every page for choosing, so guests read it before they book; it is not repeated after. Area names are the saved names, with no word added.
3. **Your details**: name, phone, email, allergies, note. The first three are required. "Any allergies?" is answered No or Yes; Yes shows the allergen buttons the ordering page already has. There is no tick; the privacy notice covers them. A venue that has set no privacy page does not ask about allergies.
4. **Booked**, or **Request sent**, each with the address and the phone number. Before a request is sent the page says why: "Bookings for more than 6 guests must be confirmed by our staff. We will get back to you as soon as possible." For short notice it begins "Bookings with less than 2 hours' notice", and for Always, "Bookings". After sending: "We have received your request but it has not been confirmed yet. We will get back to you as soon as possible." It does not say that a table is held. Once a time is chosen the page says until when the table is theirs.
5. **From the email's link**: see, change or cancel a booking; see or withdraw a request.
6. **Cannot book**: just full, too many guests, too late to change, switched off or offline. Each says so in one sentence and offers other times or the phone number.

If no phone number is set, the call button is left out. The switch "Customers can book online" asks for the number first. Turning it off asks first too, as online collection does.

### The private link

Follow online ordering's method, with its own kind of key. It opens one booking, shows nobody else's, works until the end of the day after the visit, and stops working when the guest's details are erased. The page shows no phone, email or allergy, because links get forwarded. Only the page shown straight after booking repeats the email and the allergies. The guest can't correct those there; they call.

### Change and cancel

A change is allowed until the set time before arrival (start: 2 h). After that the page says "This booking can no longer be changed online." and shows the phone number.

Cancelling has no such limit: the owner, "we can always cancel (the restaurant would prefer to know), but you may not get your deposit back". The button stays until staff seat the guests or mark No-show, or the booking's time is over. Cancelling never returns money by itself. When the booking has an advance payment, the question before cancelling adds "You may not get your advance payment back." until stage 3 gives each profile its own time for returning it.

Staff see a change or cancellation in the diary at once.

## Staff

- **Waiting for an answer** (picture 10) has requests for every date, so it stands above the Date field and stays the same whichever date is chosen. Soonest arrival first, with the reason, the tables held, the phone number, allergies and note.
- **The count** of waiting requests is on Bookings in the Dashboard's side menu, and on the menu button on a phone.
- **A request shows its own evening**: a link under its details reads "Dinner on Tue 12 Jan: 8 bookings, 41 guests" and opens that date below, so staff answer knowing how full it is. It counts the bookings of the arrival's period, without the requests still waiting. Where sittings are painted it counts only that sitting: "Today 20:30: 6 bookings, 25 guests". For an arrival outside every period it counts the whole day: "Tue 12 Jan: 8 bookings, 41 guests".
- **On the till** (pictures 18) requests are one row, never a job each: "2 booking requests", and under it "Soonest: today 20:30". It has an amber edge and stands where a waiting department transfer's row stands today: at the top of All zones; in a zone, above the jobs on a wide till and above the map on a phone. On a counter's list it stands there too. With both, the booking row comes second. It goes when no request waits. The owner asked "should alerts just link to the list of booking requests, where you can see them in context?".
- **Bookings on the till** is a new screen, opened by that row or by **More › Bookings**. It is the Dashboard's page with the same parts: the requests with Decline… and Accept, Date, List and Tables on a wide till, Add booking, the day's bookings with Seat and their ⋮ menu, and Pause in the ⋮ menu of the top bar. While requests wait, Bookings stands under "Waiting for you" in More with the amber count, and the count is added to the one on More itself; otherwise it is an ordinary row there. Seat is as tall as the till's other row buttons (44 px). There is no Find a customer box: that page stays in the Dashboard. Today's till can find one booking, change it and cancel it, but has no list of a day.
- The row, the screen and the count are only for people who may manage bookings (`booking.manage`).
- **Booked by** shows Online or Staff.
- The booking window gains email, language and allergies. An email typed by staff gets the same emails.
- **Pause online bookings for today** (pictures 15 and 16) is in the ⋮ menu beside the page title. An amber strip says so, with "Resume online bookings"; the menu then holds only that too. To stop for longer, a manager switches off "Customers can book online". "Today" means arrivals on the current business day, whatever date the diary shows, and ends by itself with that day. Bookings already made stay, and guests can still cancel. A change to a paused day is refused.

## The Online booking tab

**Departments › Restaurant › Online booking** is a new tab after Table service and, where it shows, Online table orders (that tab, #7729, is hidden until guests can order, so the pictures leave it out). It shows when the department has an area with tables, and uses the permission that already protects the department's settings. Pictures 01 and 02.

- **Customers can book online**: off until the venue switches it on.
- **Booking profiles**: each with its colour and arrival times. A profile opens under the same title and tabs, as a period does. **Add profile**, and **Paint booking hours**, which opens the current season's week with Online booking chosen.
- Three cards, folded, each showing its values:
  - **When new dates open**: see [Opening of new dates](#opening-of-new-dates-stage-2);
  - **Time limits**: Last moment to book (60 min before), Last moment to change (2 h before), Hold a late table for (15 min);
  - **Booking page**: Message, and the page's link and QR code.

**Zones guests can book** is in the profile, not here. The owner, on the first drawing: "i'm not sure that "zones guests can book" is right on this page. it may be part of the calendar painting". An online booking gets tables only in those areas, also when Waitron moves it. "Waitron chooses" keeps to them for staff bookings too, unless staff name another area; where nothing is painted it uses every area.

The link is the one to paste into the venue's own Google profile as its booking link; the guide says how. That needs no agreement with Google.

## Emails

In the guest's language, with the venue's name, sent through the existing guest email path (picture 19).

| Email | When |
| --- | --- |
| Your table is booked | Confirmed at once, accepted, or changed ("Your booking has changed") |
| We have your request | A request is sent |
| We can't take your booking | Declined, with the staff's message. |
| We couldn't confirm your table | Nobody answered before the arrival time |
| Your booking is cancelled | Cancelled by the guest or by staff |
| See you tomorrow | At 10:00 the day before. Not sent if booked after that, or if the arrival has passed when the box returns |

If an email cannot be delivered, the booking stands and the diary's row says "Email not delivered". Declining a request whose guest has no working email shows the phone number to call.

## Guests' details

- Name, phone, email, language and note follow the rules bookings have today.
- An allergy may be health data. It is kept as the allergens Waitron already lists, never as free text, in its own field. There is no tick, and it is not erased after the visit. The owner: "we may need to keep them for longer than that in case of lawsuits. that can just be part of our privacy notice, it doesn't need a specific opt in". It is kept as long as the allergies staff note at a table, a time A664 will set. *(Our own [research](../../compliance/research/2026-11-06-adviser-privacy.md#q48) found that using allergies needs the guest's explicit consent, and that keeping them afterwards in case of a claim is still an open question. On 31 December 2026 the owner chose to go on with our best guess and ask the adviser afterwards: choosing Yes and the allergens, with the privacy notice linked below, is enough. See [the decision](../plans/2026-12-30-a1013-2-guest-page.md#privacy-decision).)*
- No marketing tick.
- Staff say nothing first before typing an allergy a guest tells them: also our best guess, to ask the adviser about afterwards.

## Limits on use

The limits that already protect online ordering apply. False bookings remain possible, since an email address is not checked before booking. Advance payments in stage 3 are the real answer. How to slow one sender down is the builder's choice.

## Stage 2 is done when

- Two guests pressing Book table together for the last table: one booking, and one "is now full".
- With the box off, the page shows the phone number and nothing is saved anywhere.
- Every rule in the profile table refuses, limits or asks, each proved by its own test through the public address.
- Painting Lunch and Dinner and leaving Bar unpainted offers no time in Bar; an arrival at the painted end is offered and the next one is not; a special day painted differently, and one that is closed, are each tested.
- A guest with one booking's link cannot read or change another.
- On a night with no free table and every limit reached, a guest can still move their own booking by a quarter of an hour, and add a guest who fits at their table.
- A guest can cancel after the last moment to change.
- Two requests make one row on the till, which opens Bookings; answering both removes the row and the count; a person who may not manage bookings sees none of them, and the server refuses them.
- The six staff languages and every guest language the menu offers are complete.

---

# Stage 3, in outline

Its own design comes later. What the owner has already decided:

- **Waiting list.** A freed table is offered to guests who fit, one at a time in order, each with a time to accept. Closer than a set time (example: 3 h) everybody who fits is told at once, and the first to accept has it. The venue sets both times.
- **Advance payment** («Pago a cuenta»), one kind only, used towards the bill. Each profile says whether it is needed, for which parties, how much for each guest, and until when cancelling returns it. For a request it is taken only once staff accept. This replaces "prepayment refunded on arrival" in A1013.
- **Saved card, charged only for a no-show.** SumUp's guide describes saving a card and charging it later without the guest. No way to hold an amount was found in its published interface. The venue carries the risk of a disputed charge.
- **"Are you still coming?"** in the reminder.

The accountant still has to confirm how a kept advance payment is invoiced.

# Stage 4, in outline

Booking inside Google. Google's form asks for five restaurants that have agreed to take part. Google must be sent free times and be answered in about a second, while D88 says Cloud keeps no bookings: that has to be settled first. No charge was found on Google's pages, and none of them says outright that it is free.

---

# Limits the builder must keep

- Tax rules, invoices and booking payments are not touched.
- The box decides. Cloud passes requests through and keeps no booking, request or free time.
- Build nothing on a Waitron "location".
- Every read and write by id checks the booking's department. **This is new work:** today the Dashboard's booking routes check only the permission, and the till checks the area only when the booking has a table.
- A standby box refuses to write; the guest's page then shows the phone number.
- Working out a day's times must feel instant on the restaurant's box: under half a second for 60 tables and 150 bookings that day, measured on the box.
- Reuse shared pieces (`docs/developers/shared-pieces.md`). New pieces: the table timeline, the picture of joined tables, and the count beside Bookings in the side menu and on the phone's menu button. Booking hours reuse the opening hours grid and the frame that both painters share. The switch needs a third choice: today it holds exactly two. The amber strips are `wt-banner`. The request card follows `pairingRequestCard`.

# What was left out

Each of these was in the first version. None can be set; the last column says what happens instead.

| Left out | Instead |
| --- | --- |
| Separate figures for a table at an end and in the middle | One figure, Seats lost per joined side |
| Most guests squeezed in, and the Squeeze onto Table 7 button | Staff choose the table by hand |
| Single tables that differ from their size | A type of their own |
| Correcting the figure of one join | The figure is always worked out |
| Saying which tables can be joined | Any Moveable tables of one area, and at most one that is not |
| A limit for each table type and party size | A limit for each zone and party size |
| Limits that end close to the time | They hold up to the last moment; staff can book anybody |
| Asking staff once N tables are booked | Ask for big parties or short notice, or always |
| Smallest party, on a profile or a table type | None for that size, by zone; and Waitron arranges the room again at every booking |
| A length for each party size; time to clear | One length for everybody, clearing included |
| Last arrival before closing | The end of the painted hours |
| Until when Waitron may change tables | Always 2 hours before arrival |
| A switch for letting customers choose a zone | They are asked when they can book more than one |
| Pausing online bookings for all dates | Switch off "Customers can book online" |
| A guest's change that waits for staff | The guest calls |
| Times every 5, 10, 20 or 45 minutes | 15, 30 or 60 |
| Profile for each day; the list of special days | Painting |
| A table that is not booked online | Zones guests can book, in the profile |
| Don't move this booking, and its label | A table chosen by a person stays; the booking's window says who chose |
| "Not taken" on a profile | Leave the hours unpainted |

# Decisions I made

The owner was given these, and the list above, on 29 December, and approved them on 30 December.

1. Painted hours are when guests can arrive, and both ends count. (The owner said "yes" to arrival; both ends counting is mine.)
2. Hours without paint take no online bookings, and staff can still book then.
3. The limits for party sizes hold up to the last moment. You had said "yes" to smaller parties taking bigger tables close to the time; I told you this would drop it for online bookings.
4. Waitron stops moving bookings 2 hours before arrival, and this cannot be changed.
5. A table that a person chose is not moved by Waitron. All others may change table at any booking, change or cancellation, so that the room stays well filled.
6. The online rules bind guests, never staff.
7. A walk-in's table counts as busy for the usual length, then for 30 more minutes at a time.
8. A late booking is marked, never cancelled by Waitron.
9. Pause is for today only. A change that would need staff to accept it is made by phone.
10. The reminder goes at 10:00 the day before and is always sent.
11. Allergies are chosen with the ordering page's allergen buttons, not typed. Anything else goes in the note.
12. No table by table view on a phone, on the Dashboard or the till.
13. A guest can withdraw a request but not change it, and is told if nobody answered in time. The restaurant itself gets no email about a request; the row on the till and the counts on the till and Dashboard tell staff.
14. Starting figures for table types and the Standard profile, as listed above.
15. On a computer, only Seat (Complete, once seated) stays as a button on a booking's row; today's other buttons move into its ⋮ menu. Seat shows only on the booking's own day; today it shows on any day.
16. Profiles moved from stage 1 to stage 2.
17. Calendar's Show gains Online booking but not Staffing, which stays under Team › Rota as you decided on 29 November. The switch in the editors has all three.
18. The best arrangement is the one with the fewest tables in use, then the fewest tables to carry, then the fewest empty seats. At most one table that is not Moveable can be part of a line.
19. In a profile's table, only rows with the same words, No limit or None, fold into one; rows with a number stay apart. One Largest party for the whole profile, not one for each zone.

# Today's code

Read on `main` at `0f7549fa9a`.

| What | Where |
| --- | --- |
| A booking has one optional table and no length, email, language or source, and needs a staff creator | `packages/bookings/src/schema/bookings.ts:32-79` |
| Coming bookings on the floor | `packages/bookings/src/floor.ts` |
| Bookings on the till, `booking.manage`: read, change and cancel one booking. The list of a day, adding, accepting, declining and pausing are new | `apps/server/src/till-booking-api.ts:86-166` |
| The waiting department transfer's row, whose place the requests' row takes | `apps/till/src/screens/floor-job-list.ts`, `transferJobs` |
| The till's More menu, "Waiting for you" | `apps/till/src/widgets/floor-menu-layers.ts` |
| A booking read by its id alone | `packages/bookings/src/bookings.ts:334-337` |
| Tables joined in a saved floor plan | `packages/db/src/schema/floor-plans.ts:141-143`, `apps/server/src/parties.ts` |
| A table's seats are saved once for all plans | `packages/db/src/schema/floor-plans.ts`, `floor_plan_tables` |
| Seats and Add tables in the floor plan editor | `apps/dashboard/src/screens/floor-plan-table-panel.ts`, `floor-plan-add-tables.ts` |
| The switch Opening hours, Staffing | `packages/venue-service/src/dashboard/painter-parts.ts` |
| Painting roles over a season week and a special day | `packages/staffing/src/dashboard/staffing-season-painter.ts`, `staffing-special-day-painter.ts` |
| Calendar's Show list and key | `packages/venue-service/src/dashboard/calendar-show.ts`, `calendar-key.ts` |
| Seating takes one table | `packages/module/src/module.ts`, `CoreServices.seatTable` |
| Status, Seat, Complete and payment lines on today's page | `packages/bookings/src/dashboard/bookings-screen.ts` |
| Which tables are laid out on a date | `apps/server/src/booking-floor-layout.ts` |
| A removed table leaves its bookings | `packages/bookings/src/table-removal.ts` |
| Hours, periods, seasons, special days | `packages/venue-service/src/day-resolver.ts` |
| The closest model: times, limit, full list, pause | `packages/venue-service/src/collection-times.ts`, `collection-settings.ts` |
| The private link for an order | `apps/server/src/collection-key.ts` |
| The public listener and its limits | `apps/server/src/customer-menu-public.ts` |
| Ordering is on only when the server is given a `guestOrder` setting | `apps/server/src/boot.ts:3946-3961` |
