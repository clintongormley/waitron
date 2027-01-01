# The rota planner and the year

Date: 2026-12-31. Status: approved by the owner, 31 December 2026 ("yes", to "do you approve the twelve choices in my previous message, and with them the whole design?"); the staff page ("Telling the staff") was approved after it, the same day. Nothing is built. It is built as A2737 (setup and cleanup time), A2738 (the year) and A588 (the planner). The drawings are in the campaign's shared mock-ups folder, `2026-12-31-rota-planner`; they are not in this repository.

Two parts that work together, and one small addition to Staffing needs (Setup and cleanup time):

1. **The year** (free, on the box): the hours the staffing needs in each season against the hours the staff have, and how much of their year each person has worked, with a warning when the year's allowance is used up.
2. **The planner** (paid, in Waitron Cloud): it works out each person's weekly hours for every season so that the year comes out even, and drafts the rota for 1 to 12 weeks in up to three versions, with a price on each trade-off.

It builds on [contracts, rule profiles and hours owed](2026-12-30-contracts-and-rota-rules-design.md) (A2691 to A2697, being built) and on [Staffing and the Rota](2026-10-13-a585-staffing-and-rota-design.md). It repeats neither.

## Why

A manager has to fill every place, keep everybody's contract, rules and wishes, and not spend more than needed, all in their head. Summer needs more hours than winter, so a week that looks right by itself can use up hours that August needs.

The owner, 29 December: "run it through an optimizer to come up with the optimal solution. And it's quite possible that the optimal solution won't be legal because the rules are just crazy. So then we need to provide options and say, well, you could do this or this or this instead."

## What the owner decided

| Decision | When |
| --- | --- |
| The planner is a paid Cloud feature that uses Google's OR-Tools. The rules, and the reasons a rota breaks them, are in the main product | 22 October and 29 December 2026 |
| It may break a "must" rule by itself when nothing else fills the place, and marks it | 30 December |
| The staffing painted for each season says how many people are needed. No forecast of busy days | 30 December |
| Staff come before money: "I'd say we prioritise staff first, because otherwise they leave, then money" | 31 December |
| Several versions to compare: "if we provide alternatives then the manager can weigh the differences" | 31 December |
| "i like the idea of putting a monetary value on the tradeoffs" | 31 December |
| The manager plans again after adding rules: "the owner may want to iterate on it, adding rules before running the next" | 31 December |
| Prices need the right to see pay. Planning again must not feel rationed | 31 December |
| The rota is balanced over the year: "we can use more hours in summer that the staff then get back over christmas. also take extras with later time off into account" | 31 December |
| The year is a page the manager sees and can change | 31 December |
| Targets are worked out by themselves, not typed or accepted: "this should be automated" | 31 December |
| The whole yearly 10% can be used, 182 hours for 40 a week. The other rules keep a week sensible | 31 December |
| Those hours are given back: "it is a max of 182 hours of unpaid extras that are compensated with time off" | 31 December |
| Up to 80 of the 182 can be paid and the rest given back: "we could pay 80 of them and just give back the other 102" | 31 December |
| A warning near and over 80 paid extra hours a year, "and make the 80 number configurable in the rules" | 31 December |
| A free warning when a part-timer goes over their own limit: "yes" | 31 December |
| "we should have generically useful rules in core, and spain-specific rules in the country pack" | 31 December |
| Two dates: "12 is correct for the 182. 4 months is correct for the extras given back" | 31 December |
| Free: the check on the year's hours and how many are left. Paid: how to use them, so the targets | 31 December |
| "exposing the data is free, optimising/making sense of the data is paid", "because the optimiser runs on cloud - that's the gap" | 31 December |
| The planner fills the shifts as painted. Changed times are only a suggestion | 31 December |
| 1 to 12 weeks at a time: "maybe one to 12/3 months?" | 31 December |
| Every wish has a switch, for this plan only, also one that costs a slot or a rule; sharing late closes and weekends evenly can be switched off for the venue; who likes to close does so first | 31 December |
| A painted shift can say what is done before opening or after closing, such as bringing the terrace in. Staff see it, and the planner never cuts it: "yes" | 31 December |
| Suggestions from past sales, and comparing kinds of contract, come after the planner, with the reports. The planner is built so that it can answer "what if" | 31 December |

## Goals

- A manager gets a usable rota for a week in seconds, and understands why it looks as it does.
- They can compare versions, change something, and plan again as often as they like.
- A shortage that no rota can solve shows months ahead.
- The planner and the Rota never disagree about a rule or a price.

## Not in this part

- Suggested staffing from past sales, comparing kinds of contract, and anything written by a language model.
- Publishing by itself. A person always presses Publish.
- Booking anybody's holidays.
- Offering open shifts to staff on the till.
- Moving people between venues.
- Two people who must, or must not, work together, and a senior on each shift. The contracts design has no such rules yet.

## What must not happen

- A plan must not change a published week, a shift the manager kept, or a shift another person has just added.
- Pay must not reach a person without the right to see it: not as a price, a total, or a field in the server's answer.
- Waitron must not say that a rota is legal, or that something is impossible, unless that was proven.
- No staff name leaves the box for this feature.
- A failure in Cloud must not touch the rota that is there, or stop anybody planning by hand.

## Approaches considered

**How the work reaches Cloud**

- **Hand over and collect (chosen; told to the owner, who agreed the flow).** The box submits a job, asks for its state and collects the result, as Translate all does. The same way serves one week and twelve, a closed page loses nothing, and Cloud's worker, retention and allowance code already has this shape. It costs a little waiting between questions, so the box asks every five seconds, the most Cloud's contract allows today.
- **Ask and wait on one request.** Simpler for one week. A long plan would run into request time limits, and closing the page would lose it.
- **Both.** The best feel for one week, but two paths to build and keep correct.

**Who turns the rules into a problem for the solver**

- **Cloud knows the rota's rules by name (chosen).** The box sends "at least 12 hours between shifts, a must". Cloud can then say which kind of rule gave way, and let one kind at a time give way to find other choices.
- **The box sends a nameless mathematical problem.** Cloud would be simpler, but every change to the solving would need a new release on every box, and Cloud could not explain anything.

Either way the rules exist twice, in Waitron and in the solver. So **the box has the last word**: it checks and prices every version with the Rota's own code before showing it.

**Which solver package.** Google's own Python package, in a container of its own. Ports for JavaScript exist on npm, but they are made by other people.

## The year

A third choice on the Rota's switch: **Week | Month | Year**. The stepper moves by calendar year. Everybody who may manage the rota sees it.

**The columns are the seasons still ahead, in date order,** each with its dates, and their sum. The season under way counts from today, "3 – 31 May". Months gone by are left out, because nothing about them can be changed and hours really worked would mix with hours in contracts. A year still to come shows all of its seasons; a year that is over shows only the lower part. A season that spans New Year is two columns. A season's start on 1 June splits the week it falls in by day, not by week.

**The upper part: Hours required and contracted** (the owner's names, 31 December: "Required vs Contracted?"), for each staff role and in total.

- **Required** is the painted staffing of every day in the period, special days included, less breaks where breaks do not count, exactly as the Rota counts a shift.
- **Contracted** is the contract hours of the people who hold the role, with "less holiday allowance" in grey under it: the days of holiday they still have for the rest of the year are off, booked or not. They go through the sum used for hours owed (`contractHours`), which already takes off approved leave and public holidays; they are not taken off again. With the planner, its targets take the place of the contract's week, so a shortage shrinks as hours move into the season; the table under it shows them, and no words are needed for that.
- **Holidays nobody has booked yet** are taken off too, where the staff have the most hours to spare. There is no line for them here: the days are in the lower part, for each person. Nothing is booked.
- **Somebody with two roles is counted once.** Their hours go to the role that is short. The total can therefore be trusted, and one more person is asked for only when nobody has the hours.
- The difference is amber when hours are missing: "320 h short".

**The lower part: Each person's year,** one row for each person, free like the upper part. Every figure with a slash is used / total, as on the Rota (owner, 31 December: "use "156/182" rather than "of"", "can't we combine the two extra hours columns?"). It uses the sums of hours owed.

| Column | Example | What it is |
| --- | --- | --- |
| Contract hours worked | 605 / 1,821 h | Contract hours worked since 1 January, without extra hours, of the contract's hours in the year |
| Extra hours | 26 / 182 h | Extra hours worked since 1 January, of the person's own limit: for full time those to be given back, for part time the yearly limit, a share of the contract's hours before last year's holidays come off |
| Time off owed | 44 h, "18 h by 31 May" | What is still to be given back, last year's included. "—" for somebody who is paid extra hours; for somebody who may be either, what is not on payroll yet. Somebody with hours to make up has "27 h to make up" here, in grey |
| Holidays booked | 14 / 30 + 4 days | Days booked or taken, of the year's days, and days carried over from last year |

Amber and red as described below. On a phone each person is a card with these four lines.

**The yearly allowance** (owner, 31 December: "we need to be able to take advantage of the full 182 hours, not just the week. that said, other rules like consecutive hours worked etc will prevent us from allowing crazy hours"). The profile already has "Most over or under in a year", 10% at first. It becomes what decides whether a busy week is allowed. **It is the most hours a person can work above the contract in a year without being paid for them, and every one of them is given back as time off** (owner, 31 December):

- **No limit of its own for a week.** While a person has hours left to move, a week above the contract does not warn: "46 / 40 h · 6 h extra" in grey, and the window behind it says "32 / 182 h" under Extra hours this year.
- **That window has four parts, each with a heading,** and every total stands under its parts (owner, 31 December: "it also isn't clear at first clange if the 182h are included in the 206h / Each section probably needs a header"). This changes the window approved on 30 December; its cost lines stay as they are.

  ```
  This week
    Planned                          46 h
    Contract                         40 h
    Extra, over the limit             6 h      in red; "Extra" in the usual colour when it is allowed
  Extra hours this year
    Worked and planned         188 / 182 h
  Time off owed
    Was due by 31 May                18 h      in red
    By 31 Jan 2028                    6 h
    By 30 Sep 2028, month by month  182 h
    Total                           206 h
  Cost this week
    …
    Staff cost                    €811.89
  ```

  The dates stand in order, the late ones first. A part with nothing in it is left out. Extra hours this year has a second line, "Paid 74 / 80 h", for a full-timer with paid extra hours in the year. A line is amber within four weeks of its date, or from nine tenths of its limit, and red after the date or over the limit. The shared `wt-sum-lines` has no coloured line and always draws a total; the build adds both to it. With the planner, This week also has "The planner aims for". For part time, This week also has "Extra hours in the contract, up to 6 h". Without the right to see pay there is no Cost this week
- **It warns when the allowance is used up:** "188 extra hours to give back this year. Kitchen, full time: up to 182 h." The check looks at the whole year, with the rota planned so far.
- **What keeps a week sensible** is every other rule: hours in a day, hours in one stretch, rest between days, days off, days in a row, nights. With the starting figures, five days come to at most 45 hours.
- **"Most hours in a week" starts switched off** in a new profile, in place of 40. The law's 40 hours are an average over the year (article 34.1). An owner whose agreement has a weekly limit switches it on, and then it warns as today: the province of Valencia has 50.
- **"Most extra hours in a week"** (in the new card "Most in a week") **stays at 0 h,** and counts only hours that are extra: for somebody with a yearly allowance, those beyond it; for everybody else, any hour above the contract, as today. So a part-timer still gets a warning at the first hour over, and a full-timer does not in a busy week.
- **One word on every screen: extra hours.** In the Year one column, "Extra hours", for everybody; where the kinds must be told apart, "Extra hours to give back", "Paid extra hours" and "Extra hours, part time". Never "moved", "unpaid" or "additional" in English; Spanish keeps the law's own names, such as «horas complementarias». This text says "moved" and "additional" only to explain the sums.
- **Under a name the Rota always shows the contract's hours,** with one of two words after them. Above the contract but allowed, by the yearly allowance or the contract's own extra hours: grey, "24 / 20 h · 4 h extra". Beyond what is allowed: red, "40 / 30 h · 4 h over the limit". The window behind says how much is allowed: "Extra hours in the contract, up to 6 h". This replaces the "6 h over" of the contracts design, which could not be worked out from the two figures beside it.
- **What counts as moved** is the hours above the contract in the months that end above it, added up over the year. Each hour moved leaves one month and enters another, so it is counted once. The difference the Totals page shows can be smaller, because quiet months cancel busy ones there. How the law counts it is labour question L10 (d).
- **They have twelve months to be given back**, hour for hour, by the end of the month a year later: from June 2027, by 30 June 2028. It is the profile's figure for hours to make up, which now covers both directions, as article 34.2 does.
- **The profile's window says so, in four cards in place of one** (owner, 31 December: "y"). The rules and figures are the same; a profile can be given to anybody, so every card always shows, and each applies to the contracts its heading names:

  | Card | Lines |
  | --- | --- |
  | **Hours** | Most hours in a day, 9 h; Most hours in a week, off; Full-time hours in a year, ↳ 1,821 h |
  | **Extra hours**, with "Full time: only after the 182 h a year below" in grey under the heading, because it goes for the whole card | Most in a week, 0 h; Extra hours are Paid, Time off or Either; Time off for each extra hour, 1 h; To be taken within, 4 months |
  | **Full time, in a year** | First, given back as time off: up to 10%, "182 h" (today "Most over or under in a year"; it also limits hours short, as today); Given back within, 12 months (today "Hours short are made up within"); Most paid extra hours, 80 h |
  | **Part time, in a year** | Most extra hours, 30% of the contract |
- **The year's hours above the contract fill the allowance first. Only those beyond it are extra hours,** and then the profile's Extra hours decides as today: paid, given back within four months, or either. A month that passes the limit is split between the two. Under Either, the question "Pay, or give time off?" is asked only about the hours beyond it. Time off uses up whatever is due first, as today.
- **Hours that are late stay visible.** In the four weeks before their date they are amber, "18 h off owed by 31 May"; after it red, "18 h were due by 31 May" in the Year and "Was due by 31 May, 18 h" in the window behind the person's hours, until they are given back or added to payroll. It is not a warning on a shift, and is not counted with the broken rules of a week.
- **Hours that could not be given back are paid.** After their date, or when the contract ends, they stay owed until a manager uses **Add to payroll…**, which exists. They are then paid as extra hours. A manager can pay part and give back the rest, such as 80 h paid and 102 h as time off, and before the date too. The planner never counts on it: it plans the time off.
- **Paid extra hours are not part of it.** Hours added to payroll leave the count. They have a limit of their own, next.
- A part-timer, and somebody whose profile pays extra hours, has no allowance unless it is switched on for them; their weekly limits work as today, and the yearly limits below apply. Time off for a part-timer's extra hours may not be allowed (L9, part g; L10, part g).

**Most paid extra hours in a year** (owner, 31 December) is a new rule in the profile: 80 h at first, from the country pack, and it can be changed or switched off like the others.

- **What counts:** extra hours on the payroll of the year's months, and extra hours beyond the allowance that were not given back by their date. The law leaves out only those given back within four months (article 35.2).
- **It warns from nine tenths of the figure, and again above it:** "74 / 80 h paid this year", then "92 h paid this year. Kitchen, full time: up to 80 h." It stands in the window of Add to payroll… before the hours are added, and in the person's hours. For somebody whose profile pays extra hours, the Rota warns when a planned shift would pass it. Like every rule it stops nothing.
- **A contract for part of the year** has its share of the figure, as the law says: 40 h from 1 July.
- **It does not follow the contract's hours a week.** It is for contracts marked Full time, whatever their hours: a full-timer on 37.5 h has the whole 80. Part time means fewer hours than a comparable full-timer (article 12.1), and a part-timer may work no extra hours except in an emergency (12.4.c). Their additional hours are another kind, with the limit that follows.

**Most additional hours, part time** (owner, 31 December) is the second new rule: 30% of the contract's hours in the year at first, from the country pack, changed or switched off like the others (article 12.5.c; the collective agreement can raise it to 60%).

- **What counts:** a part-timer's hours above the contract, planned and worked, in the year. The warning starts at nine tenths, as above: "248 / 273 extra hours this year" in amber, then "212 extra hours this year. Kitchen, part time: up to 205 h." in red. It stands under the name on the Rota and in the person's hours, and in the Year's table as "212 / 205 h".
- **Reaching full time warns too:** "Part time, but 180 h in July. Full time is 177 h." It compares a month with a full-timer's month. Article 12.4.c forbids it.
- Offered hours that the person may refuse have 15% of their own (12.5.g). Waitron does not know which hours were agreed and which offered, so a venue that uses both types a higher figure.

**What is general, and what is Spain's** (owner, 31 December). General code knows kinds of rule that any country could use, with no figure, law or country in it. The country pack says which of them apply, to whom, how much, and in what words. The rule profiles already work this way.

| General code | Spain's pack |
| --- | --- |
| A limit on hours above the contract: how much (hours, or a share of the contract), in which period, for full time, part time or both, and which hours count | Three of them: 10% a year unpaid and 80 h a year paid for full time; 30% a year for part time |
| Hours above the contract can be given back by a date, in months | 12 months inside the 10%, 4 months beyond it |
| Part-time hours that reach a full-timer's | That this warns, and the month as the period |
| Whether a limit shrinks for part of a year, and which hours it leaves out | Both the 80 h and the 182 h shrink; hours given back within four months are left out |
| The Year, targets, the planner, prices, ways out, cleanup time | The names of the kinds of hours, such as «horas complementarias», and every sentence that names a law |
| A page that says how the rota is planned | That staff must be told in writing, and the text about it |

- **A new Spanish limit of these shapes is a line in Spain's pack,** with nothing to change in general code. One of a new shape adds the shape to general code, without a figure.
- **A country without a pack** has every kind of rule, switched off, for the owner to fill in.
- **Cloud gets the limits, not the country:** each person's figures and dates for the weeks asked. The planner has no Spanish code.

This changes two things from the contracts design that are built: the Rota's weekly check (A2691, part 4a), and the sum of hours owed (A2696), which gives every extra hour the profile's four months. A month in **Time off owed** can now have two lines, each with its date.

**Weekly targets are the planner's** (paid; owner: "suggestions for how we use the extra hours is part of the planner"). With the planner, the page has one more table between the two, **Hours a week the planner aims for**: a row for each person and a figure for every season, the hours a week that make the year come out even. It has the same columns as the upper part, so only what is ahead. One Save serves the table. The shared number field cannot show a worked-out value after ↳ today; the build adds that to the shared piece. The planner works them out by itself, nobody has to ask or accept. A manager can type over one, and the others adjust. Without the planner the table is not there.

Example, 40 hours a week, without holidays, in a venue whose seasons start on those dates. 65 of the 182 hours are moved:

| Period | Weekly target | Running balance |
| --- | --- | --- |
| January to March | 37.5 h | 32.5 h short |
| April and May | 40 h | 32.5 h short |
| June to August | 45 h | 32.5 h over |
| September | 40 h | 32.5 h over |
| October to December | 37.5 h | even |

- **More hours in the seasons that need more in a person's roles, fewer in the others,** within the allowance and every other rule, so that the year ends even: under an hour either way. If every season needs the same, the target is the contract's week. The uneven weeks are spread fairly between people.
- **Dates count, not only the sum.** Hours moved, over or short, have twelve months; extra hours beyond the allowance have four. The labour adviser is asked to confirm both (L10, parts a and b). The targets keep to those dates. When they cannot, or a typed figure prevents it, the person's row is amber with the date: "18 h off owed by 31 Oct".
- **They follow what happens.** The balance runs from today: months gone by are already in what the person is owed or has to make up. So a busier June lowers the targets after it, and a change in staffing, contracts or leave does too. They are worked out again when somebody opens the Year or presses Plan, if something they depend on has changed. Published weeks are not touched.
- **A typed target belongs to one person, one year and one season's column.** It moves with the season when its dates change, and goes when the season is deleted, which the delete window says. Emptying the field brings the planner's figure back. If two people save the page at once, the second is refused, as with a contract.
- **In a week with leave or a public holiday** the target comes down as contract hours do: one seventh of the week for a day of leave, one sixth for a public holiday. A week that two seasons share is weighted by days, as when a contract changes.
- **The target stands in the Year and in the window behind a person's hours,** "The planner aims for 37 h 30 min", not under the name: two people with the same contract would otherwise show different figures, and nobody could add up the extra hours. Being under or over a target never warns.

**Leave shows on the Rota** (free). Today an approved holiday leaves a person's days blank, so "0 / 30 h" looks like a mistake. The day says "On leave" in grey, without the kind of leave, to everybody who sees the Rota, in both the draft and a plan. A shift on such a day warns as today.

**Without a staffing need or without contracts** the page says which is missing, with a link to it, and shows what it can.

## Setup and cleanup time

A painted shift can already run past closing, because staffing does not follow the opening hours. What it cannot say is what that time is for. Two optional parts are added to a painted block, in Staffing needs:

```
Waiter × 1     19:00–01:00
Cleanup time   1 h   Bring the terrace in
```

- **Setup time** is at the start of the shift and **Cleanup time** at its end. Each has a length, in quarters of an hour, and a short note. Both are inside the shift's times and add nothing to them. Together they cannot be longer than the shift.
- **The length starts from the hours Waitron already knows** (the owner, 31 December: "for prep stations we already have something like closing work, where we have last orders. perhaps that should be integrated"). Cleanup time starts as the part of the shift after a prep station's last orders, or after a department closes; setup time as the part before its first service. The figure is inherited: grey after ↳, and it follows when last orders or the opening hours change. A length typed over it stays, 0 for none.
  - A cook until 00:00, with the kitchen's last orders at 22:30: ↳ 1 h 30 min. The manager may type 1 h, because the last dishes take half an hour.
  - A shift that ends before last orders has none. With several services in a day, the last one counts.
  - Last orders stay where they are, in Periods, for each station. They say when the kitchen stops taking dishes, not when its staff go home, so the two are linked and not merged.
  - The service times behind the staffing blocks show a station that stops *after* its period, but not one that stops *before* it: `readPlannedServiceGuides` skips negative minutes (`packages/venue-service/src/planned-service-guides.ts`). This sum needs both, and the faint hours should show the earlier stop too.
- They apply to everybody in the block. When only one of two waiters stays, that one has a block of their own.
- **The shift takes them from its place** when somebody is put on it, and keeps them, because repainting never changes a shift. They can be changed in the shift's own window, and go along with Copy previous week and Change this week.
- **Without a note, nothing shows** on the Rota or to staff; the planner still knows the time is after service.
- **Who sees a note:** the Rota's card, in grey, "Cleanup time 00:00–01:00 · Bring the terrace in", with its times so that nobody adds it to the shift; and each person on their own shifts, on the till and in My schedule.
- **The names are the owner's** (31 December: "Perhaps "Setup time" or "Prep time" and "Cleanup time"?"). Setup, not Prep, because Waitron has prep stations.
- **In a shift's window** both can be changed, with the same fields as in the painted block.
- They are ordinary work: paid, counted in the hours, the cost and the year.
- **The planner never cuts them.** A way out with changed times keeps the cleanup time with whoever is last, and never starts somebody after the setup time.
- The later suggestions from sales leave this time out when they judge how busy a shift was.

This is free, and needs nothing from Cloud.

## Planning

**Plan…** stands beside Publish week, and beside Copy previous week when that shows. Publish week stays the only teal button. It opens a small window:

- **Weeks:** 1 to 12, starting with the week on screen, with the dates they cover. It starts at 1.
- **Keep the shifts already there:** a switch, on at first. Off, the planner may replace the shifts of those weeks' drafts. It shows only if there are any. Switched off, a line says what goes and when: "When you use a version, it replaces 14 shifts, 9 of them added by Marta." A shift with an open swap is always kept, because replacing it would delete the request.
- **Share late closes evenly** and **Share Saturdays and Sundays evenly:** two switches, both on at first, remembered for the venue (owner, 31 December: "yes"). Off, the planner does not count them, and they have no line under the versions.
- **Plan.** If there is a plan already, the window says whose it is and what it covers, and that pressing Plan discards it.

Published weeks among them are left as they are, and the window names them. To plan one, press Change this week first, as today.

**What the planner treats as fixed**

- approved leave;
- one place at a time for each person;
- only people who hold the place's role;
- only people with a contract on that day; the others are named, as the Rota does today;
- kept and published shifts, and the weeks on either side.

**What it weighs, in this order.** A later step never costs an earlier one.

1. Fill every place.
2. Break as few rules as possible, and by as little as possible: 11 hours of rest in place of 12 is better than 8, and one broken rule may be better than two only if it is not much worse. The rule profiles' and the contracts' rules give way first, and what a person "cannot" work last.
3. Give each person their weekly target, or their contract's hours, and time off owed before its date. **A week within 4 hours of the figure counts as reached,** as long as the plan as a whole, and the dates for time off, still come out. Otherwise this step alone would decide almost every shift, and the versions would be nearly the same. It is not a licence to break a rule: hours above a part-timer's contract are still a warning.
4. Staff: their wishes; late closes, Saturdays and Sundays shared in proportion to each person's hours; and the days they usually work.
5. Money.

Steps 1 and 2 are the owner's "it may break a must to fill a place". A must is therefore never broken for a wish or for money, except for a wish that a person switches on ("The price of a trade-off").

**Somebody who likes to close does so first** (owner, 31 December: "could we also say "javier likes the night shift"?"). A contract can already say "Prefers to work" with days and times. If those times cover a late close, or the days are Saturday or Sunday, that person gets these shifts first, as far as hours, rest and the other rules allow. Several such people share them evenly, and the rest is shared evenly among everybody else, who are the only ones counted for whether it is even.

**Sharing fairly needs memory.** Late closes and weekends count the eight weeks before the plan: the published rota, or the draft for a week ahead that has only that. A late close is a shift that ends within an hour of the last one in its area that day, so it does not depend on how the staffing is painted now.

**People without pay** are planned like anybody else. The planner takes the average hour of the others with their role, so that they do not look free and get every shift. The cost shown leaves them out and names them, as the Rota does. If nobody has pay, there is no money to weigh and the planner keeps extra hours down instead.

### The versions

| Version | How it is found |
| --- | --- |
| **Best for staff** | The order above |
| **Lowest cost** | Steps 4 and 5 change places |
| **In between** | The best for staff that costs no more than halfway between the two |

- Each shows its cost, how many slots are filled (the Rota's word on the screen for a place), how many rules it breaks, and how many wishes it keeps.
- **The Rota counts in the same words as the versions,** with or without a plan: "2 rules broken · 1 wish not kept" in place of "3 warnings", so the two can be compared. The first part is red with the warning sign, the second amber; "No rules broken" is grey and has no sign. On a phone a day with a broken rule has a red dot, one with an empty slot an amber dot as today, and one with both the red; hours over a week's limit mark the day named under Broken rules.
- **A slot that is covered only in part** is counted by itself: "44 of 46 slots filled, 1 in part".
- **The chosen version's figures include the changes made by hand,** so its cost is always the cost over the grid. Use this version includes them too. The other versions keep their own figures.
- Two versions that are nearly the same are shown as one. "Nearly" means the same number of filled places and broken rules, and less than €20 apart for each planned week, or less than an hour without the right to see pay. If only one is left there is no choice to make, and the page says so: "The lowest cost is nearly the same."
- **Best for staff opens first.** It is shown as soon as it is ready, and the others join it.
- The usual grid shows the chosen version, in Person or Role, for the week on screen. The stepper goes through the planned weeks. Costs above are for the whole plan, and say so when it has more than one week.

### The price of a trade-off

Under the versions, for the one chosen, stands one list in two groups, **Wishes** and **Sharing**, each with "Cost, each by itself" over its figures ("Extra hours, each by itself" without the right to see pay). Every line has a switch. On: the version keeps it, and the figure is what leaving it out would save. Off: it does not, and the figure is what keeping it would take, "€4.73 more". The dearest first in each group.

```
Wishes                                    Cost, each by itself
  [on]  Pau has Friday evening free                       €55
  [off] Diego has Sunday free              1 more empty slot
  >     3 more kept, at no cost
Sharing
  [on]  Late closes shared evenly                        €121
        Javier 3, Lucía 2, Marta 2, Pau 1
  [on]  Saturdays and Sundays shared evenly                €0
```

**In Lowest cost and In between** the wishes that Best for staff keeps and this version does not are in the same list, off. A line is worded as the wish, so that on and off always mean the same: "Javier has Thursday evening free", off, "€4.73 more"; under it, in grey, what happens now: "Works 19:00–23:00". Late closes shared less evenly than in Best for staff are off. The names are of the roles where more than one person can be last, with the role in front, "Waiters: Javier 3, Lucía 2"; where only one person can close there is nothing to share.

- **The Wishes group adds up to the count in the version's tile.** Wishes kept at no cost are one line, "3 more kept, at no cost", which opens to show them, each with its switch. In a plan of several weeks a wish that comes back every week is one line with one switch, "Marta has Sundays free · 11 of 12 weeks", and the count is of weeks, as in the tile; a week in which the person is on leave counts as kept (owner, 31 December: "do we not get to see them?").
- **A wish that no version keeps has a switch too** (owner: "I think it should still be togglable. At least the owner can see the result"). In place of a price it says what keeping it would take: "1 more empty slot", "1 more broken rule", with the change in cost under it. Once it is on, the line says what it takes now, "1 empty slot", "€67.10 less". The line of what changed says "1 shift removed", and in the Role layout the empty slot says "was Diego Molina". A wish that a person switches on is a must for this plan: the planner keeps it even if a slot stays empty or a rule breaks, and shows both as usual. Only approved leave and being in two places at once cannot be overruled; no wish asks for that.
- **Broken rules and empty slots, Wishes and Sharing each fold away** under their heading (owner: "We should have a way to collapse them"), with the shared `wt-disclosure`. The heading keeps the count: "Wishes · 4 of 5 kept", "Sharing · 1 of 2", "Broken rules and empty slots · 3". They are open at first; what somebody folds stays folded on that device.
- **The Sharing group has a line for each kind of sharing that is switched on in the Plan window,** also when it costs nothing. Sharing is not a wish and is not in the count.

**A line about sharing names who works them** in that version, in grey under it: "Waiters: Javier 4, Lucía 4, Marta 2, Pau 2". The numbers are for this plan; whether it is even counts the eight weeks before too. Without that, nobody can judge what switching it off does.

- **The figure of a switch that is on is what leaving out only that would save; of one that is off, what keeping only that would cost.** Both are what planning again would really give: every other wish that is kept now stays kept, late closes stay as evenly shared, and a shift moves only as described under "Changing it". It is not worked out by starting afresh without the wish: in the drawings' first example that gave €12.72, and leaving it out then saved more than €120. So a line with a price always changes something, by what it says; one at €0.00 may only move shifts. One line can save more than changing to In between. It is not a share of the total, and the lines need not add up to the difference between two versions, so no total stands above them and the heading says "each by itself".
- At most five lines with a price in each group. More are behind a count, "3 more".
- Every price comes from the box, with the Rota's own cost of a week, so it includes nights, public holidays and time off to be given back.
- **Without the right to see pay** there are no euros. A plan made by somebody without it is built on hours alone: Lowest cost is replaced by **Fewest extra hours**, and the lines say "4 h extra" and are sorted and cut by hours. Otherwise comparing versions would show who is cheaper. When a plan was made with prices, somebody without the right sees only Best for staff, without any figure in euros. The server decides this for each reader, not for the plan.

### Changing it and planning again

- **A shift is changed by pressing its card,** as on the Rota: the same window, with person, area, role and times.
- **Every shift in a plan has a pin,** a button at the top right of its card (owner, 31 December: "can't we just have a grey/teal togglable pin instead?"). Grey outline: the shift may move. Teal and filled: it is kept when planning again. One press changes it. Its name, for a pointer that rests on it and for a screen reader, is "Keep when planning again". There is no switch in the window and no word on the card. Its spoken name adds the person, the day and the time. Changing a shift by hand, or choosing an alternative, turns its pin on; it can be turned off again. An empty slot has one too: it is on after Delete or "Leave it empty", and then the slot stays empty when planning again. The pins and Alternatives… are grey and cannot be pressed while the planner runs and when the plan is out of date. On a narrow card the 44 px the house asks for covers the top right half; the rest of the card opens the window. The pins are there only while a plan is open. Shifts are not dragged; that is left for later (owner, 31 December: "yes").
- **Add rule for this week…** and **Open contract…** are in the person's ⋮ menu, as on the Rota.
- **Each wish has a switch,** on while the wish is kept (owner, 31 December: "maybe a toggle would work better instead of give up / keep it"). Off, that wish is left out of this plan only; the wish itself stays, and the next plan starts with it on. The line stays with its switch off, also after planning again, so it can be switched on again until the plan is gone. 
- **Wishes the version does not keep have one too, off** (owner, 31 December: "maybe there should be switches here, to say "i don't want to give this up after all""). Beside it stands what keeping that one thing would cost, "€4.73 more". On, the version becomes the cheapest one that keeps it. For a wish that Best for staff keeps, the answer is at worst Best for staff.
- **A switch works at once** (owner, 31 December: "i wonder if it will be confusing to switch a toggle on but then have nothing change until you click Plan"). There is no Plan again to press. The answer for the first switch is already there, however long the plan, because its price was found by planning that way: the box keeps that rota with the price and shows it immediately. The other versions and the new prices follow. For a second switch, or when shifts were changed by hand in between, the planner runs again by itself: "Planning…" stands at the top of the panel, the versions, the figures and the rota stay as they were until the new ones are there, with the figure of that switch in grey and Use this version grey; one more switch, also the same one back, replaces the run under way, so there is no Stop. Changes that wait are taken along. Then the same line as after Plan again says what changed, with **Back to the plan before**. If Cloud cannot be reached, the switch goes back and the floating refusal box says so, as when Plan again on the page fails (`DESIGN.md`, for a place without a row of buttons). In the Plan window the refusal line does. These runs are part of the plan and use no allowance.
- **A switch counts for the whole plan, in every version.** It shows whether the chosen version keeps the wish; until somebody touches it, each version decides for itself.
- **Changes that the rest of the week should answer wait,** and Plan again counts them: a shift changed, added to a slot or deleted by hand, an alternative chosen, a rule added. "Plan again · 1 change", and one line says which: "1 change: Kitchen, Thu from 13:00". **A pin by itself is not a change:** it only matters the next time, so it is not counted and Use this version stays the main button. Nothing moves until Plan again is pressed, or until a switch is changed, which takes the changes along.
- **Everything else stays as still as possible:** a shift moves only when that fills a place, breaks fewer rules, evens somebody's hours, keeps a wish, or saves more than about €12 for each shift that moves (half an hour, without the right to see pay). If a moved shift counted for more than that, switching off a wish would change nothing.
- Afterwards one line says what happened, "4 shifts changed, €23 less", and every shift that has another person or other times than before is marked until the next plan, so the marks add up to that number. **Back to the plan before** undoes one step. The page says who planned last, and when.

**While a plan is on the screen** its panel stands above the week, and Publish week, Plan… and Add shift are not there. **Back to the rota** leaves it without losing it, and one line on the Rota opens it again. **Use this version** is the main button until changes wait; then Plan again is.

**Use this version** writes the chosen version into the weeks' drafts. From there everything is as it is now: change a shift, publish a week. The pins, the switches of the wishes and Alternatives… act on the plan, never on the Rota. The version in use is marked, and another can still be used in its place until somebody changes those weeks by hand. After that, Plan again starts from the rota as it is. The plan goes when its last week is published or somebody discards it.

One plan at a time for a venue, seen by everybody who may manage the rota. If somebody changes the rota, a contract, a rule, the staffing or leave after the plan was made, the page says so and offers Plan again. Use this version, the switches, the pins and Alternatives… are then grey, and refused, because they would undo that person's work.

### When something had to give

The planner fills a place by breaking a rule when it must. **Broken rules and empty slots** is therefore the first thing under the versions, before the prices: one line for each broken rule and each empty place, with **Alternatives…** at its end. With more than five, the rest are behind a count. The same is on the grid:

- **A broken rule** is the Rota's own red warning on the shift, and is counted. Its window has **Alternatives…** too.
- **An empty place** is the Rota's own dashed card. It stays empty only when nobody with that role is free, because everybody is on leave or already at work, or when a person decided it: a wish switched on, "Leave it empty", or a deleted shift. The line says which, "Empty, so that Diego Molina has Sunday free". Fill opens the ways out, above the usual list of people.
- **The Rota's own list, "2 rules broken · 1 wish not kept":** pressing a line opens its shift, in every venue, with or without the planner (A2784). A venue with the planner has more on those lines: a broken rule has **Alternatives…**, and a wish has its switch, which makes it count as a rule. Pressing either plans the week again. A venue without the planner never sees a control that needs it. (Owner, 1 January 2027: "it would be good to have the option next to each line to say "no, this rule/wish must be applied, we can't ignore it"", then "go to the shift now, switch later. also, we will need both options for those on free or paid accounts".)

```
Kitchen, Thu 12:00–16:00
Within their rules, your kitchen staff can work 80 h this week. You need 84 h.

  Ana works the shift, 4 h over the limit, paid  €58   Chosen
  Ana starts at 13:00, 3 h over, paid            €43   12:00–13:00 stays empty
  Leave it empty                                 €0
```

- **Every way out with extra hours says how they are compensated** (owner, 31 December: "y"): "paid" or "given back as time off", as the person's profile and the yearly allowance decide. For somebody whose extra hours may be either, the line has both prices, "€65 if given back", "€90 if paid"; the choice itself stays at the end of the month, and the plan's cost counts them as paid, as the Rota does. An hour given back costs a normal hour, counted in the week it is worked and not again in the week it is taken.
- **Somebody without the slot's role** is said by the role they have: "Pau works the shift. Waiter, not Kitchen."
- Two to four ways out, the smallest change first, each of a different kind: more hours for somebody, less rest, days off apart, a day they cannot work, changed times, somebody without the role, leave it empty.
- **The sentence about hours** compares the painted hours of that role in the week with the most of them its people can work without breaking a rule, kept shifts included. It counts the hours left in the yearly allowance, and somebody with two roles only once. It shows only when that sum is proven and hours are what is missing.
- When a kind was tried and does not help, and a manager would naturally try it, the window says so: "Splitting somebody's days off would not help." It is said only when proven.
- Choosing one changes that shift at once and keeps it, with its pin. The rest of the plan does not move until Plan again, or a switch.

### Waiting, and what can go wrong

| What happens | What the person sees |
| --- | --- |
| The first plan, or Plan again, is working | "Planning…" in place of the versions, with Stop. The rota under it is the draft as it was. "You can leave this page" stands beside it; the plan is there on coming back |
| Time ran out | "Best rota found so far." Never "impossible" |
| Cloud cannot be reached from the Plan window | What failed, on the refusal line, and Try again. The rota is as it was |
| The venue is not connected to Cloud, the service is off, or consent is missing | The same three states, and links, as Translate all |
| The allowance is used up | That it is used up, and when it starts again |
| Cloud does not know a rule this box has | The rule is named: "Not taken into account: …". The box's own check still warns about it |
| Nobody has a contract, or nothing is painted | Plan… opens, and says which is missing, with a link |

## Between the box and Cloud

The job and its answers are stored on the box too, with what hours cost. They stay out of the exported configuration.

**Five signed actions,** as for translation: submit, status, collect, release and abandon. One thing is new: collect can give a version that is ready while the others are still being worked out. Translation's refuses until the job is done. Cloud's integration contract is the one place that states their shape, limits and errors.

**The job carries:** the days and places to fill; the shifts that are fixed; and for each person a number made up for that job, the roles they hold, contract hours, target, balance and its dates, rules and limits with must or wish, what each kind of hour costs, leave as dates without its kind, their usual days, the extra hours they have done this year, and the counts of late closes and weekends. Also the kind of answer wanted: targets, a rota, or ways out for one place.

**It does not carry** names, contact details, the kind of leave, the reason for a limit, or anything about guests or sales. It is still personal data, because the box can match the numbers to people. The data map (A980) and Cloud's data register get an entry before it is switched on.

**Cloud keeps a job** until the box releases it, or for 24 hours after it finished, as with translation. It keeps no staff data to learn from.

**Consent:** the owner's, once for each venue, beside the one for translation in the Cloud account.

**Allowance:** one press of Plan or Plan again is one run, however many times the solver works for it. Ways out and prices are part of it. The figure is set so high that a manager trying things out does not meet it.

**What if:** the job describes its people and places completely, and nothing in it has to exist in the venue. The later comparison of contracts can therefore send invented people without a new format.

**What the box does with the answer.** It refuses a version with a place, person or time that was not in the job, somebody on leave or in two places, or a changed fixed shift. It then runs the Rota's checker and cost on it. A rule that Cloud says was kept and the box finds broken shows as a warning like any other, and is written to the log, because it means the two disagree.

## How long it takes

Measured on 31 December with OR-Tools 9.15, invented staff (60% floor, 40% kitchen, 20 to 40 hours), places worth about 90% of the contract hours, and a busier first half. Each run had 5 threads of an Apple laptop, three runs side by side. "Empty" is places nobody fills, out of all places.

| 12 weeks | First rota | All at once, 18 s | A week at a time, 10 to 15 s | All at once, 60 s | A week at a time, 60 s |
| --- | --- | --- | --- | --- | --- |
| 10 staff, 816 places | 0.1 s | 8 empty | 8 empty | not run | not run |
| 30 staff, 2,362 places | 0.3 s | 35 empty | 40 empty | not run | not run |
| 60 staff, 4,509 places | 1.0 s | 171 empty | 310 empty | 125 empty | 121 empty |

So 12 weeks is possible, but a large venue needs a minute or more for each version. In no case was the best rota proven, and how many of the empty places could have been filled is not known. Two versions more, prices and ways out each need further solving, which was not measured. One week for 10 to 60 staff was measured on 29 December: a first rota in under a second, and the best one proven in 0.1 to 34 seconds for 10 and 30 staff.

These are invented staff on one laptop. Real figures come from the first build step, and set the time limits. A plan of up to four weeks is solved as one; a longer one in steps that carry the late closes, balances and rest forward, if that is still the better way on Cloud's own machines.

## Telling the staff

Since 5 October 2026 an employer must tell staff in writing when an automatic system helps decide their hours, with its criteria and rules (Real Decreto 723/2026, article 3.2.k). **How we plan the rota**, a link in the Plan window, opens a page to print or save as a PDF. It is written as the restaurant talking to its staff, in short plain sentences, and in each language afresh, not translated word for word (owner, 31 December, on a first version: "The text is very LLM … plus including stuff that we don't care about"; on this one, seen as drawn: "y"; two sentences were reworded after that with the same meaning, the second half of point 3 and the waiters' 80 hours, and the owner was told). It names nobody and says nothing about Cloud. The labour adviser confirms it; the question is added to `docs/compliance/asesor-laboral-questions.md`.

> **How we plan the rota**
>
> A computer program helps us plan the rota. It suggests one, and a manager checks it, changes what's needed and publishes it.
>
> **What matters most, in this order**
>
> 1. **Enough people on every shift.** We normally give you shifts in your own job, and never while you're on leave.
> 2. **The rules below, and the times you can't work.** If there's no other way to cover a shift, we may have to bend a rule, as little as possible. The times you can't work are the last thing we'd touch.
> 3. **Your contract hours.** You may work more in busy weeks and less in quiet ones. If we owe you time off, you get it before it's due. If you owe us hours, we put those in the rota too.
> 4. **What you've asked for, and a fair share.** We share out late finishes and weekends: the more hours you work, the more of them you do. If you like working them, you get them first. You keep your usual days when we can.
> 5. **Cost.** If two rotas are equally good for the team, we take the cheaper one. A manager can also choose a cheaper rota that keeps fewer wishes or shares things out less evenly, but not one that breaks more rules.
>
> A manager can decide differently for one rota, for example to give somebody a day off even if we'll be one person short.
>
> **What the program knows about you**
>
> - Your job, your contract hours and what they cost.
> - The days you're on leave, but not why.
> - When you can't work, would rather not, or like to work, and your usual days.
> - The extra hours you've done, and any hours we owe you or you owe us.
> - Your late finishes and weekends over the last eight weeks.
>
> If your contract says something different from the rules below, your contract counts.
>
> **The rules: kitchen, full time**
>
> - You work 9 hours a day at most.
> - You get at least 12 hours off between one day and the next.
> - You get a day and a half off together every week.
> - We give back your first 182 extra hours of the year as time off, within 12 months of working them.
> - We try not to go over 182. If we do, we give those back within 4 months.
> - Instead of time off, a manager may agree to pay you for up to 80 extra hours a year.
>
> **The rules: kitchen, part time**
>
> - You work 9 hours a day at most.
> - You get at least 12 hours off between one day and the next.
> - You get a day and a half off together every week.
> - You don't work more than your contract hours in a week unless your contract allows it.
> - Over the year, you work at most 30% more than your contract hours.
> - We pay you for your extra hours.
>
> **The rules: waiters, full time**
>
> - You work 9 hours a day at most.
> - You get at least 12 hours off between one day and the next.
> - You get a day and a half off together every week.
> - We give back your first 182 extra hours of the year as time off, within 12 months of working them.
> - We try not to go over 182. If we do, we pay you for those, or give them back within 4 months.
> - Instead of time off, a manager may agree to pay you for up to 80 extra hours a year.
>
> **The rules: waiters, part time**
>
> - You work 9 hours a day at most.
> - You get at least 12 hours off between one day and the next.
> - You get a day and a half off together every week.
> - You don't work more than your contract hours in a week unless your contract allows it.
> - Over the year, you work at most 30% more than your contract hours.
> - We pay you for your extra hours, or give them back as time off within 4 months.

There is a complete list of rules for each profile in use, also where lists repeat each other, so that each person looks in one place (owner, 31 December). Each rule that is switched on has its sentence and figure. The Spanish text is in labour question L11. A kind of sharing that is switched off in the Plan window is left out of point 4.

## Who may do what

| Right | Gives |
| --- | --- |
| Manage the rota (`schedule.manage`) | The year, targets, Plan, versions in hours, Use this version |
| See and change pay and staff cost | Prices as well |
| Look at the Rota (`venue.view`) | What they see today. No year, no plan |

## How it is tested

- **The two sides agree.** Thousands of made-up weeks are planned, and the box's checker must find no broken rule that the solver did not report. This is the most important test.
- The order holds: a wish never empties a place unless a person switched it on, money never breaks a must, a kept shift never moves.
- Switches: one alone shows at once and matches what planning again gives; two quickly after each other end in one rota with both; Cloud lost in between puts the switch back.
- Sharing: each switch off, both off; one person who prefers evenings, two, and more late closes than they may work; a wish switched off is on again in the next plan.
- Prices: switching one line off, or on, and planning again changes the cost by what the line said, in cases small enough to prove the best answer. People without pay do not get more shifts than the rest.
- Pay: with the right missing, no answer from the server holds an amount, an order or a cut-off that comes from money.
- The year: a season over New Year, two people sharing a role, holidays not booked, a contract that starts in May, the example above, which ends under an hour from even; every made-up year stays inside the allowance and ends even when it can; and somebody who starts June with nothing to make up: the hours inside the allowance fall due by 30 June of the next year, those beyond it by 31 October, and the month that passes the limit has both. With hours left, a 45-hour week does not warn, also with "Most extra hours in a week" at 0 h; the week that uses up the last of them does; for a part-timer an hour over still does. A year half gone does not count its closed months twice.
- Paid extra hours: 71 h do not warn, 72 h do, 80 h are not over and a minute more is; a figure other than 80; the rule off; a contract from 1 July; 80 h of 182 paid and 102 left as time off.
- Part time: 30% of the year, just under and over; a month that reaches full time; the 80 h rule does not apply to them, nor this one to a full-timer.
- A made-up second country pack with other limits, figures and periods gives its own warnings and none of Spain's; with no pack, nothing warns until the owner fills in a figure.
- A shift with an open swap survives every plan.
- Switching a line that has a price changes the plan. The wishes listed add up to the count. A plan made again without any change moves nothing.
- Leave: the day says so in the draft and in a plan, its kind is in no answer to somebody without the right to see it, and nobody on leave is planned.
- A plan made stale by each kind of change. Use this version is refused, and the other person's shift is still there.
- A job that is cut off at each step: box restarted, Cloud restarted, answer collected twice.
- A box newer than Cloud, and older.
- A night shift, and a week when the clocks change.
- Cleanup time follows a station's last orders, before and after the end of its period, until a length is typed; and a department's closing time.
- Cleanup time: a shift keeps its own after the staffing is repainted; no changed time ever cuts it; copied weeks have it.
- Every screen in six languages, light and dark, at 1280 and 390 wide.

## Order of building

1. **Setup and cleanup time,** then **the year,** with each person's year, the yearly allowance, the limits on paid extra and additional hours in the Rota's check, and the two dates in the sum of hours owed. Both free, useful by themselves, and without Cloud.
2. **The service in Cloud:** contract, job store, solver, and the test that both sides agree. Measured on Cloud's own machines.
3. **Plan, one version, Use this version,** for 1 to 4 weeks.
4. **Three versions, prices, and planning again.**
5. **Ways out.**
6. **Weekly targets, and plans of up to 12 weeks.**
7. **How we plan the rota,** the data map, the staff guide and the demo. The service is switched on after this step.

Steps 3 to 5 reach restaurants together: a plan that cannot be questioned or changed is not what the owner asked for.

It needs A2691 to A2696 first. In step 1, cleanup time needs none of them, and the year needs only the contracts and the hours owed sum, which are merged.

## Left to the builder

- Table, column and route names; the wire format's field names; how the solver weighs the steps, as long as the order holds.
- How prices and ways out are searched for within the time limit.
- Exact words, within `DESIGN.md`, in all six languages.

## Choices made while designing, approved by the owner on 31 December

1. The year is a view of the Rota, not a new page in the menu.
2. Holidays nobody has booked are counted in the quiet periods. The upper part shows only what is still ahead.
3. A target never warns. A week above the contract does not either, until the year's allowance is used up. "Most hours in a week" starts switched off.
4. Part-timers, and people whose extra hours are paid, have no yearly allowance unless it is switched on for them.
5. Hours moved are counted once: those above the contract, in the months that end above it. Paid ones leave the count. The allowance fills first, also with hours nobody planned, such as staying late; only what goes beyond it is an extra hour. Paid extra hours count in the year of the payroll they are on, and the warning starts at nine tenths.
6. People without a contract are left out of a plan, and named.
7. A price is what that one thing costs by itself, so the lines need not add up.
8. A late close is a shift that ends within an hour of the last one in its area that day. Weekends are Saturday and Sunday. Eight weeks are remembered.
9. People keep their usual days when nothing else decides.
10. One plan at a time for a venue.
11. What each hour costs is sent to Cloud, without names, because the planner cannot save money without it.
12. A manager without the right to see pay gets versions built on hours, not on money.
13. Shifts with an open swap are never replaced.
14. Setup and cleanup time are inside the shift's times, for everybody in the block, and a shift keeps its own when the staffing is repainted.

15. The planner treats a week within 4 hours of the target as reached, two versions less than €20 a week apart as one, and moves a shift only to save more than about €12. The three figures are set again when it runs on real weeks.
16. How much a rule is broken counts, not only how many are.
17. The Rota says "On leave" on a person's days, for everybody who sees it, without the kind of leave.
18. The Rota's words change: "4 h extra" or "4 h over the limit" in place of "4 h over", "2 rules broken · 1 wish not kept" in place of "3 warnings", and one word, extra hours, for all kinds. Hours stay "46 / 40 h", as approved on 30 December; `docs/design/dashboard.md` asks for "46 h / 40 h", so the build changes that rule. The target is not under the name.
19. Planning again after a switch uses no allowance, and another switch replaces the run under way. Hours that may be paid or given back count as paid.
20. A shift changed by hand in a plan is kept when planning again, unless its pin is turned off.
21. A pin alone does not ask for planning again. A wish somebody switches on goes before slots and rules, for that plan.
22. "Most extra hours in a week" stays at 0 h and, for full-timers, counts only what goes beyond the yearly allowance. The profile's Hours card becomes four, with some new names.

The owner agreed to 6, 8 (eight weeks, and sharing late closes and weekends) and 11 on 31 December.
