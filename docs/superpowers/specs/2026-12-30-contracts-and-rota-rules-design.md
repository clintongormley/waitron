# Contracts, rule profiles, a rota that says why, and hours owed

Date: 2026-12-30. Status: approved by the owner with its drawings, 30 December 2026 ("i think we are good", then "approved. write the plans"). Nothing is built.

It covers two parts that were first planned apart, and that the owner joined on 30 December:

1. **Rules and contracts:** rule profiles, contracts with pay, personal limits, rota warnings, and what the week costs.
2. **Hours owed:** the hours of the month and the year, time off owed and its date, holidays left, and a monthly line for the payroll office with normal hours, extra hours and tips.

**The planner,** a paid Waitron Cloud feature that drafts the rota, gets its own design. The last section but one lists what this one must leave ready for it.

## Why

A manager planning a week has to remember each person's agreement: Ana works 30 hours, not on Tuesdays, with 12 hours between shifts. Waitron already has a rota and a rule checker, but no screen puts a rule or a contract into it. The Rota says "No labour rules to check against".

With this design, the owner enters the rules once, gives each person a contract, and the Rota says which rule a shift breaks, by how much, and whose rule it is. It never stops them. Hours then says who is owed time off, and by when it must be taken.

## What the owner decided

| Decision | When |
| --- | --- |
| A warning never stops a shift or a rota being published | 2 August and 22 October 2026 |
| Pay is for knowing what staff cost, not for working out what each person is owed: "A is right, also we should report tips as well" | 30 December |
| Waitron ships no labour agreements and keeps none up to date: "we need to provide the basic rules that the owner can use to define their own profiles, and they can keep them up to date instead" | 30 December |
| A person can differ from their profile, and the screen shows the profile's figure beside theirs | 30 December |
| A new profile starts with the general figures of Spanish law, and no line on the screen says where they come from: "A, don't show the line" | 30 December |
| Contracts have their own page under Team: "A, but adding a new user should take you to specifying the contract too (and also adding the user to roles)" | 30 December |
| Contracts and hours owed are one design, then the planner | 30 December |
| Somebody who already worked before Waitron starts with their hours so far: "so that we can calculate their remaining hours correctly" | 22 October (A586) and 30 December |
| Hours in a year are worked out: "shouldn't we calculate that?" The agreement's figure can be typed over them, only for the price of an hour: "calculate what we think the right number is from the weekly rate" | 30 December |
| Extra hours are paid, given back as time off, or either | 30 December |
| A month with fewer hours than the contract uses up time off owed by itself. Nobody marks it | 30 December |
| Hours to make up have twelve months, and a person may be 10% over or under in a year, both set in the profile | 30 December |
| How holidays are counted belongs to the country pack | 30 December |
| Waitron pays nobody: hours and holidays are added to a month's payroll, in one window: "the money doesn't come out of Waitron" | 30 December |
| Pay can be typed by the year: "maybe we should allow gross wage per year too" | 30 December |
| Limits and the rules that differ are one list, Custom rules | 30 December |
| A rule for one week can be added from the Rota | 30 December |
| The Rota has two layouts to choose from, by person and by role, on a phone and on a wide screen: "perhaps they need to be two views you can choose from on phone and wide" | 30 December |
| Expected busy days need nothing new: "the staffing is enough for this" | 30 December |
| Cost includes extra pay for nights and public holidays: "this is important to include - otherwise we don't understand the real costs" | 30 December |
| An hour's cost includes its share of paid holidays: "ok, include them - this should be made clear in the calculation" | 30 December |
| When a contract changes during a month, extra hours are worked out for each contract's part, and this ships with the contracts screen | 25 November (A586) |

The third row replaces the ready-made sets of 22 October (A586, and "Labour rules are ready-made sets chosen per person" in `docs/backlog/workforce.md`). The build corrects both entries.

## Goals

- A manager can enter a venue's rules and a person's contract in a few minutes, without a manual.
- Every warning names the person, the day, the amount and whose rule it is.
- A manager can plan without seeing anybody's pay.
- Someone without a contract, and a rule nobody set, cause no false warning and no error.
- A manager, and each person for themselves, can see how much time off is owed, by when, and how it adds up.

## Not in this part

- The planner.
- Two yearly limits: an agreement's most hours in a year (1,783 in Catalonia), and the law's 80 paid extra hours a year. Nothing warns about them yet. The profile now knows the first figure, but uses it only for the price of an hour. The hours a contract asks for still come from its week, so somebody who works 40 hours every week does about 38 hours a year more than Catalonia's agreement allows, and Waitron does not show them as extra. The labour adviser is asked how to count them (L9, part h). How far a person may be over or under their own contract in a year is here ("Most over or under in a year").
- Moving hours between months ahead of time. A quiet month and a busy one balance here, with nothing to plan.
- Payslips. The owner expects Waitron to make them one day, so pay is stored exactly, with its unit and its dates.
- Extra pay for split days, seniority or bonuses other than the yearly payments. The cost on the rota leaves them out.
- Comparing staffing with sales. That is a report, once there is data.
- Staff editing their own limits. They tell the manager.

## What must not happen

- Waitron must not claim that a rota is legal. It says which of the owner's own rules are broken.
- Pay must not reach a person without the right to see it: not on a screen, not in a server answer, not in a search result.
- The reason behind a limit must not become a health or family record.

## Approaches considered

**Where the rules live**

| Way | What it costs | Outcome |
| --- | --- | --- |
| **Profiles the owner defines, given to several people, with differences kept on the person** | Two places to look when a person differs. The screen shows both figures side by side | **Chosen** |
| Every figure on each person | No profiles to learn, but one changed rule means editing everybody | Rejected |
| Ready-made labour agreements kept by Waitron | Least typing, but Waitron would have to follow every province's agreement | Rejected by the owner |

**Where contracts live on screen**

| Way | What it costs | Outcome |
| --- | --- | --- |
| **A Contracts page under Team** | One more page. It shows everybody at a glance, and pay can be hidden as a column | **Chosen by the owner** |
| Inside each person's window in Users | Everything about a person together, but a long window that mixes sign-in with pay | Rejected |

## The screens

The drawings (`~/waitron-campaign-shared/mockups/2026-12-30-contracts-and-rota-rules/`, with `design.md`) decide the look. This section decides what is there. Reuse the shared list, windows, fields, tabs and form buttons; `DESIGN.md` and `docs/developers/shared-pieces.md` win over any sketch here.

### Contracts (new page, Team, after Users)

Two tabs: **Contracts** and **Rule profiles**.

**Contracts** lists everybody who is active or invited, one row each:

| Name | Hours a week | Rule profile | Pay | Custom rules |
| --- | --- | --- | --- | --- |
| Ana Pérez | 30 h | Floor, part time | €12.00 an hour | Cannot work on Tuesdays |
| Diego Molina | 40 h | Kitchen, full time | €1,650.00 a month | — |
| Lucía Fernández | No contract | — | — | — |

- Without the pay right, the Pay column is absent, not blank.
- A contract that starts later shows its start date; one that has ended shows its end date.
- Pressing a row opens the person's contract. Each contract and each profile has its own address; the row, the entry in Users, the entry in a person's menu on the Rota and the name in the Rota's line about missing contracts are real links to it. Users gets an **Open contract…** entry in each row's menu that opens the same window.

**One person's contract** has these cards under one Save. Changes comes last, and is described below.

1. **Contract:** start date, end date (optional), Full time or Part time, hours a week, rule profile.
2. **Pay** (only with the pay right): the gross amount, **an hour**, **a month** or **a year** (the owner asked for the year, 30 December); for monthly pay only, payments a year (a number from 12 to 16, starting at 14; see below); a yearly amount is everything, extra payments included; pay for an extra hour (optional; empty means an ordinary hour, the year's pay ÷ the hours worked in a year, as in step 1 of "How cost is worked out"), always there, because hours given back as time off can still be paid: with such a profile the field reads **Extra hour, if paid**; how much time off each one gives is the profile's, and is not repeated here (owner, 30 December: it "isn't editable, so why do we show it?"); and the person's own social security percentage (optional; empty means the venue's).
3. **Custom rules:** everything that applies only to this person, in one list (owner, 30 December: "should we just combine Limits with that box?"). First their **limits**, the days and times they cannot work or prefer (described below); then the **profile's rules that differ** for them, each with the profile's figure under it, "Floor, part time: 12 h". Each has **Remove**; for a profile's rule that goes back to the profile. **Add rule** opens one small window. Its first field, **Rule**, lists the four kinds of limit and then the profile's rules, and the fields under it follow the choice: days, times and dates, or a figure, or switching the rule off for this person. A rule that has no switch in the profile has none here either. Without a profile only the limits are listed. Empty, the card says "None".

4. **Before Waitron** (only when the contract started before today, and folded once it is filled in): see "Somebody who already worked here".

**Payments a year.** The law gives two extra payments a year, so 14, and lets an agreement spread them over the twelve months, so 12 (Workers' Statute, article 31). Several hospitality agreements give three, so 15: Cantabria 2026–2029, Bizkaia 2025–2027 and Teruel.

The small window for a rule ends in **Done**. Nothing is stored until the contract's own Save. Hours a week accepts parts of an hour, such as 37.5. Time off owed, and the hours to pay or correct ("Hours owed"), are typed as hours and minutes in two number fields, because what is owed is worked out to the minute. The shared number field with − and + steps in whole numbers today and shows only two digits beside a unit: it learns half steps and to fit four digits, here and in Before Waitron. The shared percentage field also leaves a gap before the % sign of an inherited figure, which is closed. Full-time hours in a year is a `wt-price-input` with `fixed-unit`, "h", and no €: it learns to keep any unit beside an inherited figure, not only %, and to group thousands as the language does, 1,821 h in English and 1821 h in Spanish.

A new contract needs a start date, full or part time, and hours. A profile is optional: without one, only the contract's hours, its dates and the person's limits are checked, and extra hours count as paid. For hours owed, the country pack's starting figures count: twelve months to make up hours, 10% over or under in a year, and public holidays use up holiday days. Pay is always optional.

**0 hours a week** means no fixed hours, for casual staff: nothing is an extra hour, and there is no warning about contract hours.

**Changing a contract:** when the terms changed, **Save** opens a small window, **Save changes**, that asks **Applies from**, starting at today. Asked there, the date cannot be missed when the change was further down the long window. When another change is already planned for later, the same window says from when it applies instead, with its hours, its differences and, with the pay right, its pay. That sentence follows the date chosen, and goes when nothing is planned after it. Changing only the limits, the start or the end date, or pressing only **Keep this pay**, asks nothing. Earlier days keep the old terms. A **Changes** card lists the dated terms, newest first, each with its hours, profile and, with the pay right, pay, and marks today's with **Now**. Pressing one opens its own window, named after the days it covers, to correct it; that changes only those days. One that has not started also has **Remove this change**; Cancel on the contract brings it back. A new change starts as a copy of the terms before it, with the person's differences, so an exception is not lost. These windows end in **Done** too, so nothing is stored until the contract's own Save. A contract that has started is ended with a date, never removed.

If somebody without the pay right changes the hours of a person with monthly pay, the pay stays as it was, and people with the right see **Hours changed, check the pay** on that row and on the Pay card. It goes when they save a new pay, or press **Keep this pay** beside it and save.

**Limits** stand first in Custom rules and belong to the person: a new contract does not lose them, and changing one asks no date. The profile's rules that differ belong to the contract's dated terms, so they do ask, and the window for earlier or later dates shows only those, and its Add rule lists only the profile's rules. Each limit says:

- **Cannot work**, **Works only**, **Prefers not to work** or **Prefers to work**;
- which weekdays;
- all day, or from one time to another (15-minute steps; a time after midnight belongs to the evening before, as in Staffing);
- from and until dates, both optional.

**For a short time,** such as "I can't work Tuesday or Wednesday evening next week" (owner, 30 December), the same rule gets both dates. The list then shows them in grey: "Cannot work", "Tuesdays and Wednesdays, 19:00–00:00, 4 – 10 Jan 2027". Once the last day has passed, the rule leaves the card and the count in Contracts by itself; it stays stored, so that a past week on the Rota still shows its warnings.

**From the Rota** (agreed by the owner, 30 December): a **⋮** beside each person's name in the Person layout, on every width, opens **Hours and cost this week…**, **Open contract…** and **Add rule for this week…**. The first shows the person's hours against the contract, time off owed with its dates or hours to make up, and, with the pay right, the lines of their cost; without that right it reads **Hours this week…**. The last opens the same small window over the Rota, with the person's name under its title and both dates filled in with the week on screen; they can be changed. There it lists only the four kinds of limit, because a profile's rule needs the contract's dates, and it ends in **Save**, which stores the rule at once. The Rota then shows any shift the rule breaks. The menu needs the right to manage the rota. It is there for people without a contract too, because a limit belongs to the person. Their window can then be saved with only its custom rules changed, without making a contract. The name itself keeps what it does today: on a phone it adds a shift.

Several limits add up. "Works only" entries combine: mornings from Monday to Thursday plus Friday evenings allows both, and a shift outside all of them warns. "Prefers to work" with times warns only about other times on the days ticked. For whole days it never warns; the person picker shows it as a point in the person's favour.

There is no box for a reason, and no mark for a legal right, such as the hours chosen by a parent on reduced hours. "Cannot work" says enough, and Waitron then holds nothing about health or family.

### Somebody who already worked here

Most venues start with staff who have worked for months or years. The **Before Waitron** card takes four figures:

| Field | What it does |
| --- | --- |
| **Count hours from** | The first day that counts for the month, the year and time off owed. It starts at the person's first clock-in in Waitron, or today if there is none, and never comes before the contract. For a contract that starts after the venue's first clock-in in Waitron, it starts at the contract's first day |
| **Hours worked in 2026 before that** | Only when there is an earlier part of the year (below). In whole hours, added to the year's total, together with what the contract asked for in the same months |
| **Holiday taken in 2026 before that** | Shown with the one above. Calendar days, taken off the holidays left. It is the whole figure: holidays recorded in Waitron before that day are not taken off a second time. Left empty, those recorded in Waitron count |
| **Time off owed as of that day**, and **To be taken by** | What was owed on Count hours from, not today: the first line of what is owed. The date starts as if the hours came from the month before the first day that counts: counting from 1 November, with four months, 28 February. The months are the profile's; with no profile, or one that pays extra hours, the country pack's four. Once hours are typed the date is required and has its red star |

All are optional. There is no box for the hours of the current month: both the contract and the work count from the first day, so a start in the middle of a month does not look like too few hours. Anything owed from before goes in Time off owed as of that day. The year in the two labels is that of Count hours from.

**The earlier part of the year** is the days of the contract from 1 January to the day before Count hours from, in that day's own year. Somebody whose hours count from 1 January, or from the first day of the contract, has none. The two fields for it are then not shown, nothing typed in them counts, and the year is simply "Hours in 2026". Moving the date again before Save brings them back with what was typed.

**The year needs both sides.** With hours typed, the year also counts what the contract asked for from 1 January, or from the contract's start if later, to the day before Count hours from: the same sum as for a month, less the Calendar's public holidays and the holidays typed beside it, or, with that field empty, those recorded in Waitron before that day, rounded once for the whole of it; if the contract changed in that time, each part is worked out with its own hours, the holidays typed are shared between the parts by their calendar days, because their dates are not known, and the sum is rounded. For the same reason, none of the holidays typed is taken to fall on a public holiday. In the person's window it is a grey line of its own under the total, "Before 1 Nov 2026".

> Sofía works 40 hours a week. Before 1 November she worked 1,500 hours and took 26 days of holiday, and there were 9 public holidays. The contract asked for 40 × ((304 − 26) ÷ 7 − 9 ÷ 6) = 1,528 h 34 min, so she starts 28 h 34 min short in the year, not 1,500 hours over.
>
> With 40 hours a week until 31 May (151 days, 6 public holidays) and 30 from 1 June to 31 October (153 days, 3 public holidays), the 26 days of holiday are shared 151 to 153: 40 × ((151 − 26 × 151 ÷ 304) ÷ 7 − 6 ÷ 6) + 30 × ((153 − 26 × 153 ÷ 304) ÷ 7 − 3 ÷ 6) = 1,333 h 42 min.

- **Hours typed, holidays empty:** only the holidays recorded in Waitron before that day are taken off, from the year and from Holidays left. Usually there are none, and Holidays left then shows all of them, so the gap can be seen.
- **Hours empty, with an earlier part of the year:** the year starts on Count hours from, for the work and for the contract, and the card is called "Hours since 1 Nov 2026". From the next January it is "Hours in 2027", like everybody's. Typed holidays still come off the holidays left. An empty field is not the same as 0, which is a real figure.
- **This difference never goes into Time off owed.** Only the hours typed in Time off owed as of that day do.

### Rule profiles (second tab)

At the top, **For the whole venue** holds two settings:

- **Break:** so many minutes in shifts longer than so many hours, and whether it counts as work. It starts at 15 minutes over 6 hours, not counted. Planned hours leave out a break that does not count: a shift of 8 h 15 is 8 hours of work. Two shifts that touch are one for this. A shift shows its break as information, never as a warning. Both numbers are required; 0 minutes means no break. Changing this affects every month that is not closed, and the window says so.
- **Employer's social security** (only with the pay right): a percentage, below under "How cost is worked out".

Under them, a list of profiles with how many people use each, and **Add profile**. A venue starts with none. **Add profile** opens a window with a name and the rules below, already filled in. A rule can be switched off unless the table says otherwise; one that is off is not checked.

| Rule | What it means | A new profile starts with |
| --- | --- | --- |
| Most hours in a day | Planned hours in one business day | 9 h |
| Most hours in a week | Planned hours, Monday to Sunday | 40 h |
| Most extra hours in a week | Planned hours above the contract | 0 h: any extra hour warns |
| Full-time hours in a year | The agreement's yearly hours for a full-timer. Used only for the price of an hour ("How cost is worked out"). This one cannot be switched off | Empty, showing Waitron's own sum after the ↳: 1,821 h |
| Rest between working days | From the last finish to the next day's first start | 12 h |
| Days off each week | One of the patterns below | 1½ days together |
| Most days in a row | Business days with a shift, counted across weeks | Off |
| Most hours in one stretch | The longest stretch of work without a gap | Off |
| Split shifts | Allowed or not; here off means that a split shift warns. If allowed: fewest and most hours in each part, shortest and longest gap between parts, each optional | Allowed, no limits |
| Night work | The night's hours; extra pay for them, as a percentage; and, separately, whether the Rota points out night shifts | 22:00 to 06:00, no extra pay, not pointed out |
| Public holidays | Extra pay for hours worked on one, as a percentage | No extra pay |
| Notice of the rota | Days between publishing, or changing a published shift, and the shift | Off |
| Extra hours | **Paid**, **Time off** or **Either**. For the last two, how many hours off for each, and in how many months they must be taken. This one cannot be switched off | Time off, 1 h for each hour, within 4 months |
| Hours short are made up within | In how many months; after that they lapse. Off: no date | 12 months |
| Most over or under in a year | A percentage of the hours the contract asks for in the year | 10% |
| Holidays a year | Calendar days in Spain. This one cannot be switched off | 30 days |
| Public holidays use up holiday days | Whether a public holiday inside somebody's holiday counts as one of their days | On |

Split shifts, nights and public holidays, and notice start folded, each with one line that says what is switched on.

**What the law says about these extras**

- **Nights:** night work must have its own pay, and the agreement sets how much, unless the wage already allows for nights or time off is given (Workers' Statute, article 36.2). The agreement for Barcelona, Girona and Tarragona has 25%.
- **Public holidays:** somebody who works one and gets no other day off is due at least 75% more for those hours. This is article 47 of Real Decreto 2001/1983, still in force for public holidays, and the Supreme Court's ruling of 18 December 2020 treats it as a floor for agreements. Read in commentaries, not in the official text: [the ruling, by I. Beltrán](https://ignasibeltran.com/2021/01/19/convenio-colectivo-y-remuneracion-por-trabajo-en-festivo-no-compensado-con-dias-de-libranza-sts-18-12-20/). The labour adviser confirms it. That agreement has 40% **and** another day off.
- So when extra hours are **Paid** and the public-holiday extra is off or below 75%, the profile says under the field: "The law asks for 75% more, or another day off." While the section is folded, its line says it in amber: "40% more on public holidays, the law asks for 75%". It never stops the save. The figure and both sentences come from the country pack.
- **Hours over and under:** with no agreement, the business may spread 10% of the year's hours unevenly, and differences «por exceso o por defecto» are balanced within twelve months (article 34.2). Agreements change both: Madrid has 100 hours a year for venues with 50 or more staff, and the province of Valencia 145. Waitron measures something simpler than the law's count: how far a person is from their contract in the year.
- **Public holidays inside a holiday:** the law's 30 days are calendar days (article 38.1), so public holidays inside them count. The Audiencia Nacional held so for call centres on 16 September 2026; read in [a lawyers' summary](https://publicaciones.lexa-go.com/deben-compensarse-dia-adicional-descanso-festivos-que-coincidan-vacaciones-fijadas-dias-naturales), not in the ruling. An agreement can give the day back; then the switch is off.
- **Extra hours:** with no agreement, the law gives them back as time off within four months (article 35.1).

The starting figures come from the country pack, so that general code holds no Spanish figure. They are copied when the profile is made. A later Waitron version never changes a profile.

**How holidays are counted is the country's too** (owner, 30 December: it is "country specific and should be part of the Spanish country pack"). Spain's pack says calendar days: a holiday request counts every day from first to last, and a day of leave lowers a month by a seventh of the week. Another country can count working days, as the United Kingdom does; its pack then says so, with what a day of leave is worth, what a year's pay is divided by for one day (365 in Spain), the words for the days in the windows, and how the switch for public holidays starts. General code asks the pack and never assumes calendar days. The pack also says whether holidays can be added to payroll while somebody still works here. Spain's says no: article 38.1 makes them «no sustituible por compensación económica». The United Kingdom's rule for its first four weeks is the same, except when the job ends ([Working Time Regulations 1998, regulation 13(9)](https://www.legislation.gov.uk/uksi/1998/1833/regulation/13)). Only Spain's is built now.

**Days off patterns**

| Pattern | Kept when |
| --- | --- |
| 2 days together | Two business days in a row have no shift, at least one of them in this week |
| 1½ days together | A gap of at least 36 hours falls at least partly in this week |
| 1 day and another day | Two business days of this week have no shift, together or not |
| 1 day and half a day | One business day of this week has no shift, and another has at most half of "Most hours in a day" (4 h if that rule is off) |

- The same rest never counts for two weeks: Sunday, Monday and Tuesday off is one pair, not two. A gap counts for two weeks only when it is at least 72 hours.
- Days before a contract starts, after it ends, and in a following week with no rota yet count as free. If that week is planned later and breaks the rule, the warning appears then.

**When something changes in the middle of a week,** a weekly rule uses the figures in force on the last day of the week. Contract hours are shared by days when two contracts meet in one week, and count in full in the week a first contract starts.

**Changing a profile** asks **Applies from** after Save, lists its dated changes and lets them be corrected or removed, in the same way as a contract. It says how many people it changes. Days before that date keep the old figures. A profile's first figures also cover every earlier date, so a contract that began years ago has rules. **Delete** opens the shared delete window. It asks first, or, for a profile in use, says only how many people use it. Their names are in Contracts, which can be filtered by profile.

### Adding a person

**Add user** in Users asks for the person's details, access roles and staff roles, under one Save. When it is saved, the contract window opens for that person, with **Save** and **Not now**. Somebody who may add people but not manage the rota does not get that second window.

The person exists as soon as the first window is saved, so a problem in the second loses nothing. Contracts then shows them as **No contract**.

One Save and staff roles in Add user are already being drawn (A2681, points U2 and U3). This part adds only the step to the contract.

### The Rota

**Two layouts, Person and Role** (owner, 30 December). A switch beside **Show**, **Person | Role**, is the same on a phone and on a wide screen. Today Show decides both: Everyone is drawn by person and an area by role. Now they are two choices, and each layout works for everyone or for one area.

- **Role** answers "is every place filled?". A row for each staff role, or on a phone a heading, holds its places and shifts in order of time, with the person's name on each; a place nobody fills stands among them and can be filled there. For everyone, a role that is used in more than one area that week names the area on each card, and **Add shift** in its cell asks for the area. Shifts that fit no place stand in a last row, **Not in a slot**, as today. When no area has staffing needs, the page says so as it does today for one area. A warning about somebody's whole week has no row to stand in here, so it is only in the list behind the number of warnings.
- **Person** answers "what does each person's week look like?". For one area it shows the people with a shift there that week, or who hold a role that area needs, with all their shifts, because a rest is broken by a shift in another area too. A person's hours and cost are always those of their whole week; a day's and the week's cost follow Show. On a phone, the people without a shift on that day come last, under **Not working**.
- **Under a name,** at every width, only what a planner needs at a glance: the week against the contract, "46 / 40 h", with what is over the limit in red beside it, "6 h over"; and, in amber, time off that must be taken within four weeks, "4 h off owed by 31 Jan". Any other warning about their whole week follows in its full sentence, such as "No 2 days off together. Floor, part time." On a phone the hours say "this week", because the page shows one day. The rest is in Hours and cost this week…. Somebody without a contract reads "25 h · No contract".
- Until somebody chooses, Show is Everyone and the layout is Role. After that, each browser keeps its last choice of both, and the page's address holds them too.
- Pressing the number of unfilled places goes to the next one in Role, and to the next day that has one in Person, as today.

**Each warning names its source.** Examples:

- `8 h rest before Wed 09:00. Kitchen, full time: at least 12 h.`
- `1 h over. Contract: 30 h, and up to 6 h extra.`
- `Cannot work on Tuesdays.`
- `Prefers not to work on Sundays.`
- `Contract ends on 31 Jan 2027.`
- `No 2 days off together. Floor, part time.`

Extra hours warn only above what the person may do: above the contract plus "Most extra hours in a week". At 0 h, as in a new profile, and for somebody without a profile, any extra hour warns; switched off, none does, like every other rule. When a week passes both the contract and the profile's most hours in a week, only one warning is shown: the lower of the two limits, or the contract's if they are equal. The person picker and the person's row always show both hours, such as `34 / 30 h`. Under the name, a week over the limit is shortened to "6 h over"; the list of warnings has the whole sentence.

A preference is a warning too, worded as a preference (A587), in the warning colour; a broken rule is in the danger colour. A warning about one shift stands on that shift, and one about the week stands under the person's name in the Person layout. Limits and contract dates warn whether or not the person has a profile. Double booking and approved leave are being built now (A2678): join them to the same list, and do not build them again.

**The person picker** shows the warnings that choosing each person would add, counting the weeks before and after. Today it reads only the week on screen, and misses rest from Sunday to Monday.

**Time off owed** stands in the picker, "9 h off owed, of which 4 h by 31 Jan", and in Hours and cost this week…. Under the name on the Rota it shows only the part that must be taken within four weeks of the week on screen, or whose date has passed, in amber. Somebody with hours to make up has "6 h to make up" in the picker and in that window, in grey. It is not a warning and is not counted as one.

**The number of warnings** at the top can be pressed, and lists them by person. **Publish** shows the same list, then **Publish anyway**, as today. The number, its list and the line about missing contracts follow **Show**: with an area chosen, they are those of the people shown in it, for their whole week. **Publish** covers the whole week whatever **Show** says, because the whole week is published: first the places nobody fills, then the warnings by person, then the people without a contract. The count wording being built in A2672 applies here too.

**Without rules:** the sentence "No labour rules to check against" goes. On a wide screen, in the Role layout, if people on this week's rota have no contract, one line names them, or says how many when there are more than two. A name opens that person's contract; the number opens Contracts. With the pay right, the line adds that they are not in the staff cost. The Person layout says it in their row instead, and at every width the cost's own lines name who is left out. "No warnings" may be said only when something was checked.

**Days are business days,** as in Staffing: work from 00:30 to 02:00 on Saturday belongs to Friday night. The checker uses the calendar date today, so Friday 18:00 to 23:30 followed by 00:30 to 02:00 is reported as one hour of rest. That is corrected here for every rota rule and limit. Worked hours in the monthly record keep the date they use today.

**What the week costs** (only with the pay right): each day and the week show a total in euros, and in the Person layout each person's row shows theirs; on a phone it is in Hours and cost this week…. The day's and the week's cost follow **Show**: with one area chosen, only its shifts are counted. A person's is always that of their whole week, so with an area chosen the people can add up to more than the week. Each figure is rounded once, so the days, or the people, can add up to a few cents more or less than the week. On a phone, which shows one day, the week's cost reads **Staff cost, whole week**, above the day's.

## Hours owed

### How it is counted

The month is the unit. For each month, Waitron compares the hours worked with the hours the contract asks for.

**Hours the contract asks for in a month:** hours a week ÷ 7 for every day of the month, less one of those days for each day of approved leave, less hours a week ÷ 6 for each public holiday in the Calendar. A public holiday that falls on a day of approved leave counts once: otherwise somebody off sick for the whole of December on a 40-hour contract would be owed 20 hours. It counts as a day of leave. The exception is a holiday under a profile where public holidays do not use up holiday days: there it counts as the public holiday, and no day comes off the holidays left. The seventh and the sixth are Spain's, from its country pack. A month's sum never goes below zero; the parts of a contract that changes are added first. Only days inside the contract, and from "Count hours from", are counted, for the hours worked too. A contract that changes during the month is worked out in parts: each part's extra hours, or hours short, count as their own, the earlier part first, with the date of the whole month. The Difference shown is the parts added together. With 0 hours a week, nothing is asked for and nothing is owed.

**31 December 2026, watcher 01:42 (A2691 part 3).** A change of profile alone keeps the same weekly target. Keep the dates of each change for deductions, but compare hours together across adjacent parts of the same contract with the same weekly hours.

**Hours in a year** follow from the same sum: a 40-hour week with 30 days of holiday and 14 public holidays asks for 40 × (335 ÷ 7 − 14 ÷ 6) = 1,821 hours once every holiday is taken, when none of them falls on a public holiday. Nobody has to type it. The profile shows this sum in **Full-time hours in a year**, worked out from the country pack's full-time week, 40 hours, and the profile's own days of holiday, and it follows them until somebody types the agreement's figure (owner, 30 December: "calculate what we think the right number is from the weekly rate"). A person's own year is the sum of its months, each rounded to the minute, so it takes off only the holidays really taken, as the months do. Days not taken are therefore never counted as extra hours.

**More than the contract:** the difference is extra hours.

- **Time off:** the hours are added to what the person is owed, multiplied by the profile's hours off for each. They must be taken by the end of the month that falls the profile's number of months later: from July, by 30 November.
- **Paid:** they go in that month's payroll line.
- **Either:** they count as time off owed until somebody chooses. The person's window asks "Pay 3 h 30 min from November, or give time off?", with **Add to payroll…** and **Keep as time off**. The first opens the window described below, filled in with those hours and their price; adding only part leaves the rest as time off. The second acts at once: the question goes, and Add to payroll… moves below the total. Not choosing therefore leaves the person with what the law gives by itself. Both answers can be changed: hours added to payroll can be removed (below), and hours kept as time off can be added later. When the contract ends without an answer, the question goes and the Contract ended card takes its place.

**Less than the contract:** the hours come off what is owed, the oldest first (owner, 30 December). Nothing has to be marked: a manager gives time off by planning fewer hours. If nothing is owed, the person has hours to make up: "6 h to make up". In the window their card is called **Hours to make up**, shows the month they come from, and says "To be made up by 30 Nov 2027, not taken off pay". Extra hours in a later month fill that first, before anything is added to payroll or owed. They are to be made up within the profile's months, twelve at first: from November 2026, by 30 November 2027. The oldest go first, and what is not made up by its date lapses and leaves the total. Waitron takes nothing off anybody's pay for them, and when the contract ends they lapse too.

> Ana's contract is 30 hours a week, and these months have no public holiday. July asks for 132 h 51 min and she works 144 h 51 min, so she is owed 12 hours, by 30 November. September asks for 128 h 34 min and she works 120 h 34 min. Those 8 hours come off, and 4 are left.

- **A missed shift also uses up time off owed,** unless it was approved leave. **Correct…** puts it right.
- **A public holiday that somebody works** gives extra hours by itself, because the contract asks for less that month. That is the other day off. With extra hours paid, those hours are paid, plus the profile's extra for public holidays.
- **Too far over or under in a year:** when the months' differences since 1 January add up to more than the profile's percentage of the hours the contract asks for in the whole year, "Difference in 2026" turns amber in the list and the window. On a phone it is in the amber line ("Where it shows"). At 10% that is 182 hours for a 40-hour week. It only points it out. Extra hours that were paid are part of the difference.
- **A month heading for short is shown before it closes** (owner, 30 December). Javier is owed 3 h 30 min from November, and December is heading for 1 h 24 min under his contract. When it closes, those come off and 2 h 6 min are left. Until then he is still owed 3 h 30 min, because his last shifts can change, but his window also says "At month end, with December 1 h 24 min short: 2 h 6 min". Somebody with hours to make up, in a month heading for over, gets the same line. The question of Either, and the Add to payroll window, start at 2 h 6 min; a manager can type up to the 3 h 30 min. Otherwise the restaurant would pay for hours that were about to cancel out. When nothing would be left, the question waits until the month closes. A month heading for over changes neither the question nor the window, unless the contract changed in it and one part is short: those hours come off as in any short month. All of this waits until the rota is published to the end of the month: before that the rest of the month is unknown, and it would look far too short.
- **The month under way** never changes what is owed, except the last month of a contract that has ended. Its hours are added when the month closes, three working days after its end unless the venue chose otherwise. Until it closes a month is still under way, so from 1 to 8 January both December and January are. The payroll, and what is about to be used up, are then those of the older one.
- **A later change in a closed month** changes what is owed, and the payroll line of the oldest month still open carries it as an adjustment. The closed month itself stays as it was.
- **Holidays** count calendar days of approved holiday in the calendar year. A contract that covers part of the year gives its share, rounded to the nearest day. Days left show the date to take them by, 31 December, under the total. After it they go into the next year by themselves, and Waitron says so in amber until they are taken or booked: "30 days", and under it "and 3 from 2026" (owner, 30 December: "I think they should carry over automatically, but there should be some kind of warning"). They cannot be paid while somebody still works here, and the EU court ruled in 2018 that they are not lost by themselves unless the employer can show that it told the person and gave them the chance to take them ([press release 165/18](https://curia.europa.eu/jcms/upload/docs/application/pdf/2018-11/cp180165en.pdf)). The oldest days are used first. The first year that can leave any is that of Count hours from. When the holiday taken before that day was left empty and none is recorded, what is left of that year is not known: a grey line says so instead of a number, and none go on until the field is filled in or a manager corrects the days. **Correct…** takes them off, with a reason. The Holidays card is always this year's, with a line for what came from an earlier one. Somebody whose contract ended keeps the days of the year it ended in, and those still left from before, until nothing is left. Approved days still to come are not "taken": they have their own line, **Booked**.
- **When a contract ends,** what is owed and the holidays left are due at once. Until they are added to payroll or corrected, "Contract ended 20 Dec 2026" and the days left show in amber (on a phone, "Contract ended"), and the dates to take time off by go away.
- **What goes to payroll is always hours worked.** When an extra hour gives 1½ hours back, adding 4 hours to payroll takes 6 off what is owed. The window then shows both figures. When the rate is 1 they are the same, and it shows one.

### Where it shows

**Hours** (the new page of A2677, approved by the owner on 30 December) gets two tabs, **Days** and **Totals**. Days is that page as drawn. The button beside the page title belongs to the tab on screen: the working-time export on Days, the payroll download on Totals.

**Totals** has one row for each person who worked or had a contract in the month:

| Name | Worked | Contract | Difference | Difference in 2026 | Time off owed today | Holidays left today | Tips |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Diego Molina | 163 h 6 min | 158 h 6 min | +5 h | +9 h | 9 h | 0 days | €96.40 |

- **The list holds figures and what somebody must settle, nothing else** (owner, 30 December: "remove all of the extra grey lines and save that info for display in a modal"). How a figure is reached is in the person's window.
- For the month under way, the column is **Difference at month end, with the rota**: hours worked, plus those still on the rota, less the contract. A manager sees early that a month will end over or short.
- **Difference in 2026** adds up the months' differences from 1 January, or from the first day that counts, to the end of the month on screen. With hours typed in Before Waitron, the earlier part of the year counts too, so the list, the window and the 10% use one total (owner, 30 December: "we need to show the annual total as well as the monthly total").
- Time off owed and holidays left are always today's, whichever month is on screen, and the column heads say so. With nothing owed, a dash.
- Extra hours and holiday days on that month's payroll stand in the person's window. The month under way has none of its own yet, because its extra hours are settled when it closes, except for somebody who has left; hours from earlier months added to its payroll stand there too.
- **On a phone each person is one short row** (owner, 30 December: "this still feels like too much info on this screen"): the difference at the right, and one grey line with the hours worked, "163 h 6 min worked". For the month under way it adds what is still on the rota, because the difference counts it: "136 h 20 min worked, 16 h on the rota". One amber line follows only when somebody must settle something. While anything is left after a contract ended it says only "Contract ended". Otherwise it has, in this order and only those that apply: "Pay or time off?"; time off owed or hours to make up in their last four weeks, "4 h off owed by 31 Jan" or "6 h to make up by 30 Nov", with the date because it is not the same for everybody; the holidays left in their last four weeks, "5 days of holiday left", those from an earlier year, "3 days of holiday from 2026", or both, "30 days of holiday left, and 3 from 2026"; and the year when it is over the profile's limit, "190 h over in 2026" or "190 h under in 2026". Other dates, the contract's hours, the year, time off owed, tips and extra hours on payroll are in the person's window.
- Holidays left are in amber, with "by 31 Dec 2026" under them, from four weeks before that date. Days from an earlier year are in amber from the start, "and 3 from 2026". Time off owed gets its date in amber in the same way, and so do hours to make up.
- Extra hours on payroll, holiday days on payroll, night hours and hours on public holidays are four more columns, hidden at first, as the table allows.
- Tips are each person's share, as Sales & takings already works it out, only for people who may see it there.
- **Download for payroll (XLSX)** gives the same rows with every column. It has hours and days, and no pay but the tips. For a month that is still open, the button reads **Download for payroll so far (XLSX)**, and the file's first line says so with the day it was made: "December 2026, still open on 30 Dec 2026". On screen all of them are «horas adicionales». The file, in Spanish, names a part-timer's extra hours «horas complementarias» and a full-timer's «horas extraordinarias»: part-timers may not do overtime (article 12.4.c). The accountant's workbook in Sales & takings gets the same sheet.
- A person with no contract has their worked hours and "No contract", as plain text. The row opens their window, which holds only the hours worked this year and **Open contract…**.

**One person's totals.** Pressing a row opens a window with four cards, each showing how it adds up: **the month on screen**, **Time off owed**, month by month, with its dates; **Holidays**, those for the year (or for the part of it under contract), taken and left; and **Hours in 2026**, those worked, those still on the rota, the contract's hours, what is left or over, and in grey the most the profile allows over or under, "Most over or under in a year, 10%: 182 h".

**The month's card** has a line each for the hours worked, those still on the rota, the contract's hours for the whole month, what public holidays took off them, and each kind of leave: "3 public holidays +20 h", "3 days of holiday taken +17 h 9 min", "2 days of leave". A public holiday that counted as leave is counted only there, and a line with nothing in it is left out. The total is the difference. Extra hours and holiday days on that month's payroll, and tips, stand under it. So Diego's December is 136 h 20 min + 16 h − 177 h 9 min + 20 h + 17 h 9 min = +12 h 20 min. Two people with the same contract can have different hours in the same month, and this says why.

A date to take time off or holidays by stands in grey under the total, and in amber from four weeks before it. Holidays from an earlier year have an amber line of their own under the total, "Of which from 2026, 3 days".

The contract's line names what it leaves out: "Contract, without public holidays and 25 days of holiday". Under the total, two grey lines split it: "Until 30 Nov" is the months already closed, and "December, still open" is the one that is not yet in Time off owed. With hours typed in Before Waitron there is a third, above them: "Before 1 Nov 2026". So Diego's 21 h 20 min are the 9 he is owed and 12 h 20 min from December. During the year the total reads **Left to work**, and a grey line says how much of it is holiday still to take.

- **Add to payroll…** puts part or all of what is owed on the payroll of the oldest month still open (owner, 30 December: "the money doesn't come out of Waitron"). Waitron pays nobody. The hours go in that month's payroll download, for whoever prepares the payslips, and come off what is owed at once, the oldest first. Waitron does not know whether they were then paid, so no screen says that they were. A month stays open for the venue's own number of working days after its end (Venue settings, Staff hours, "Working days before the month closes", also reached from **Change** on Hours; three unless changed). So on 4 January the window is still "Add to December's payroll", because that payroll is being prepared; once December closes it is January's. It opens with everything owed filled in, less what that month is heading to use up. With the pay right, it shows the pay for each hour, rounded to the cent, and the gross pay: that rounded price times the hours typed, so that a person can check it. The price is the contract's own for an extra hour or, when that is empty, an ordinary hour: the year's pay ÷ the hours worked in a year, so €1,500.00 × 14 ÷ 1,821 = €11.53. An extra hour may not be paid below that (article 35.1). The Supreme Court worked it out this way on 18 February 2026 and refused 360 days of 8 hours; read in [a summary](https://keyiberboard.com/actualidad/calculo-valor-horas-extraordinarias-salario-anual-jornada/), not in the ruling. A [worked example by Iberley](https://www.iberley.es/practicos/caso-practico-calculo-valor-una-hora-ordinaria-trabajo-7191), pasted by the owner on 30 December, gives the same formula: every pay item that is salary, and the yearly hours of the agreement or the contract. The price is that of today's terms, or of the contract's last day once it has ended. Under the total a grey line says "Estimate, from the pay in the contract", because Waitron does not know supplements that are not in that pay, nor, while the profile's Full-time hours in a year is empty, the yearly hours of the agreement. The hours stand as their own line, "On December's payroll", with **Remove** until December closes. The button is not there when nothing is owed, or while the only hours owed still wait for the answer to Either.
- **When a contract has ended**, hours and holidays are settled in one window (owner, 30 December: "shouldn't we have a single Pay screen for holidays and extra hours?"). While anything is left, a first card, **Contract ended**, says in amber when it ended and what is still owed, with **Add to payroll…**, and the cards below keep only **Correct…**. The window has the hours and the days left, filled in (the days empty when they are not known), a field only for what is left, a line of pay for each, and one gross pay. A holiday day is the pay of a whole year ÷ 365, because holidays are calendar days: €1,500.00 × 14 ÷ 365 = €57.53. The pay is that of the contract's last day. Without pay, or with 0 contract hours and hourly pay, there is no figure for the days, and the payroll office works it out. The days go in that month's payroll download too, in a column of their own. The grey line then also says "Not the whole final settlement", because extra payments and the rest of what is due at the end are the payroll office's. Hours and days each stand as their own line on their card, each with **Remove** until the month closes; removing one brings the Contract ended card back. While somebody still works here the window has no holidays in Spain, where the law does not let them be paid instead of taken (Workers' Statute, article 38.1). The country pack decides it. Extra hours are different: article 35.1 lets the agreement or the contract choose between pay and time off.
- **Correct…**, on Time off owed and on Holidays, sets the figure to another one, with the date for time off and a reason. The field is called **New total**, and a line under it shows what it changes, "+3 h", so that nobody types only the hours to add. The correction stands as its own line, "Corrected 30 Dec 2026", with the reason and who made it in grey. A correction can be corrected, never deleted. For somebody with hours to make up the window is called **Correct hours to make up**: New total is what is still to be made up, 0 for none, and there is no date for time off.

**One person's days,** under the month's total, has a short card, **Time off and holidays**, with time off owed today and holidays left today, and **Open totals**.

**My hours** has the same card and the same window for the person's own figures, without Add to payroll or Correct. Nobody sees another person's.

**The Rota** shows it as above. **Approvals** says on a holiday request how many days would be left.

**Two words in Spanish.** Time off owed is «horas pendientes de librar», never «descanso»: on Hours «Descanso» is already the break in a shift. Its date is always «para librar hasta el …», and today's figures end in «a hoy» or «a día de hoy», because «librar hoy» would read as taking them off today. In Before Waitron, where there is less room, the field is «Horas por librar a esa fecha», and the date under it says «Para librar hasta el». The break is «Descanso» here too, on the Rota and in the setting for the whole venue; today's Rota text «pausa» changes with it.

Year totals pass a thousand hours. The shared text for hours and minutes, `formatDayLength`, learns to group them as Counts in `DESIGN.md` does: 1,826 h in English, 1826 h in Spanish.

**The rota's total on Days** ("Shifts on the rota so far", from A2677) leaves out breaks that do not count as work, and a shift that has not ended. Otherwise somebody who worked every shift looks hours behind.

Seeing the totals needs the right to manage hours or the rota. Adding to payroll and correcting need the right to manage the rota.

## How cost is worked out

An hour of work costs more than the hourly wage, because the person is also paid while on holiday, and the business pays social security on top.

1. **A normal hour.** Take what the person earns in a year and divide it by the hours they work in a year.
   - Monthly pay for a year: monthly pay × payments a year. Yearly pay is used as it is.
   - Hourly pay for a year: hourly pay × contract hours × 365 ÷ 7.
   - Hours worked in a year: the sum under "Hours owed", contract hours × ((365 − holidays a year) ÷ 7 − 14 ÷ 6). The 14 public holidays are the country pack's yearly number, so the cost does not change from year to year. Without a profile, holidays are the country pack's 30 days. With the agreement's figure in the profile, that figure takes the place of this sum: all of it for a full-time contract, and contract hours ÷ 40 of it for a part-time one. So with 1,783 hours, €1,500.00 × 14 is €11.78 an hour instead of €11.53.
   - Somebody with 0 contract hours and hourly pay: the hourly pay, raised by the share of a full-time contract. With monthly or yearly pay they cannot be worked out, and count as left out.
2. **Extra hours** are those planned above the contract in a week, taken from the end of the week. Paid ones cost the extra-hour pay, or a normal hour when it is empty, and so do those that may be either. Ones given back as time off cost a normal hour for each hour given back.
3. **Nights and public holidays** add their percentage of the hourly wage for each hour worked in them. For monthly pay, that wage is the year's pay ÷ (contract hours × 365 ÷ 7). If both apply, both are added. The day off owed for a public holiday is already inside the hours of a year. Public holidays are the venue's own, from the Calendar, and count by business day.
4. **Social security** is a percentage on top of all of it.

A shift uses the terms of its own day. Amounts are added up unrounded, and rounded once for each figure shown. This is an estimate for planning. It is not stored and is not an accounting figure.

**1 January 2027, A2752 (watcher, 01:38).** On the Rota the week is rounded once. The last day with a cost takes the rounding difference so the days add up to the week. See [week-cost.ts](../../../packages/workforce/src/week-cost.ts).

**Example.** Ana earns €12.00 an hour and €15.00 for a paid extra hour. She has 34 planned hours on a 30-hour contract, 4 of them at night with 25% extra. Her profile gives 30 days of holiday a year.

| | |
| --- | --- |
| A normal hour, with its share of holidays: €12.00 × (365 ÷ 7) ÷ (335 ÷ 7 − 14 ÷ 6) | €13.74 |
| 30 normal hours | €412.34 |
| 4 extra hours at €15.00 | €60.00 |
| 4 night hours: 25% of €12.00 | €12.00 |
| Social security, 32.23% | €156.11 |
| **The week** | **€640.45** |

### Showing the calculation

A cost never appears without a way to see how it was reached (owner, 30 December). Both places need the pay right.

**On the Pay card,** under the amount, as it is typed:

> | | |
> | --- | --- |
> | Hourly wage | €12.00 |
> | Paid holidays | €1.74 |
> | Social security, 32.23% | €4.43 |
> | **One hour of work costs** | **€18.17** |

The lines always add up to the total. The total is the exact figure rounded once, and the last line takes any cent of rounding.

**On the Rota,** pressing a person's cost, a day's or the week's opens its lines: normal hours, **Paid holidays** on a line of its own, extra hours, nights, public holidays and social security, each with its hours where it has them. Ana's week:

> | | |
> | --- | --- |
> | 30 h at €12.00 | €360.00 |
> | Paid holidays | €52.34 |
> | 4 h extra at €15.00 | €60.00 |
> | 4 h at night, 25% more | €12.00 |
> | Social security, 32.23% | €156.11 |
> | **Total** | **€640.45** |

- A line that is zero is left out. For several people the night and holiday lines show no percentage, because it can differ. Paid extra hours and those given back have a line each: "4 h extra, paid" and "6 h extra, as time off". In Spanish the second is «que se libran», as in the profile.
- The Pay card and the Rota draw these lines with one new shared piece.
- The hourly wage field says that it is the gross wage before holiday pay, because a wage that already includes it would be counted twice.
- People left out, for having no contract or no pay, are named here.

### The social security percentage

It starts at **32.23%**, a permanent contract in a restaurant in 2027, and comes from the country pack like the other starting figures. The parts:

| Part | Employer pays | Source |
| --- | --- | --- |
| Common contingencies | 23.60% | Orden PJC/297/2026, art. 4 |
| Unemployment, permanent contract | 5.50% (fixed term 6.70%) | The same order |
| Wage guarantee fund | 0.20% | The same order |
| Training | 0.60% | The same order |
| Pension mechanism (MEI) | 0.75% in 2026, **0.83% in 2027**, rising to 1% in 2029 | General Social Security Act, transitional provision 43 |
| Accidents at work, food and drink service (code 56) | 1.50% | The same act, additional provision 61 |
| **Total** | **32.15% in 2026, 32.23% in 2027** (33.43% for a fixed term) | |

The first four are the 2026 figures. The order for 2027 is not published yet. Read on 30 December 2026.

- **A person can have their own percentage,** on the Pay card. Until then the field shows the venue's figure in grey. This covers a fixed-term contract, and an owner or relative who pays their own social security (0%).
- **There is a ceiling, and this design leaves it out.** The percentage applies to pay up to €5,101.20 a month in 2026, and about 4.7% more in 2027. Above it the employer pays only between about 1% and 1.5%. Few restaurant staff earn that, and the person's own percentage can be lowered for one who does.
- **It has no dates.** The cost is not stored, so a new percentage changes the cost shown for past weeks too, and the window says so.
- Waitron does not follow the yearly change. The owner edits the figure, as with every other.

## Who may see and change what

| Right | Gives | Held at first by |
| --- | --- | --- |
| Manage the rota (`schedule.manage`, exists) | Contracts without pay, profiles, limits, warnings | Managers, administrators |
| **See and change pay and staff cost** (new) | The Pay card and column, the social security percentage, cost on the Rota, prices in Add to payroll | Administrators only; the owner can add it to any access role that also manages the rota |

- **An exported configuration** includes contracts today, and managers may export it. Made without the pay right, the file leaves pay out, and the export window says so.
- The server leaves pay out of its answer when the right is missing. Hiding it on the screen is not enough.
- Saving a contract without the pay right keeps the pay already there. This needs its own test: the likely fault is that pay is silently wiped.
- People who can only look at the Rota (`venue.view`) see what they see today, and no limits, warnings from limits, or cost.

## Working hours and month closing

Contracts and rules also feed the monthly working-time summary, which is frozen and linked to the one before it when a month closes. As soon as contracts exist, those summaries fill in, so this part must get them right:

- **Extra hours by part of the month:** use each contract's own span, then add the results, as in A586's two January examples. Both become tests in `pay-period-closure.test.ts`, with no public holidays in their Calendar: the examples leave out 1 and 6 January, which lower the contract's hours here ("Hours owed"). The export shows the separate calculations.
- **Only the net figure is kept for a new closing:** hours worked against contract hours, for each contract's part. Today's summary also prints a day-by-day figure, which compares each day with an average day. For somebody who works four long days it reports overtime they never did. New closings and the export leave it out. Months already closed still read and verify as they were.
- **Approved leave lowers the contract hours** of the month by one seventh of the week for each day, and a public holiday by one sixth. One that falls inside leave counts once ("Hours owed"). Otherwise somebody who has two weeks' holiday and then works two 50-hour weeks shows no extra hours at all.
- **The break stays one setting for the whole venue.** Making it differ by person would touch every place that shows worked hours, and the frozen record.
- A closed month keeps the figures and break setting it was closed with. A contract entered or corrected later never changes it. What is owed is worked out from the hours and contracts as they stand now, so it does follow such a correction.

The Rota and the month can show different extra hours. Weeks of 45, 35, 40 and 40 hours have five extra on the Rota's first week, and none in the month, because the quiet week balances the busy one. That is intended. The month's figure is the one that is owed and goes to the payroll office.

`convenio_config` in `packages/workforce-es` is removed. The break moves to the venue's workforce settings; the reference period, the window for giving hours back, the split-day premium, the yearly cap, `workingDaysPerWeek`, `overtimeModel` and `dailyTargetMinutes` go. The month's sum and the time to give hours back now come from the contract and its profile.

## Data, in outline

The plan decides the exact tables. What they must do:

- **Rule profile:** a name, and dated versions of its figures. A missing figure means "not checked". That is not the same as 0, which is a real figure for "Most extra hours in a week". Full-time hours in a year is the exception: missing means Waitron's own sum.
- **Contract:** `employments` grows: full or part time in place of free text, optional pay with its unit, payments a year, extra-hour pay, own social security percentage, profile, and dated versions of the terms. `pay_rate` stops being required.
- **Differences:** kept apart from the profile's figures, so a changed profile still reaches the rules this person did not change. "Switched off for this person" and "same as the profile" are different states.
- **Limits:** a new table replaces the unused `availability`, which cannot say "cannot" or "prefers" and does not fix which day is 0. Use 0 = Sunday, as Staffing does.
- **One lookup** answers "which rules apply to this person on this date, and where does each come from?". The Rota, the picker, publishing, cost and closing all use it. Nothing else reads the tables to decide a rule.
- **One checker,** `validateRoster`, extended with a source on each result. The picker and the publish answer use it too.
- **Hours owed** is worked out, not stored. Stored are only the choices people make: hours and holidays added to payroll, the answer to Either, corrections with their reason and who made them, and the four figures from before Waitron. All are kept when replaced, never overwritten.
- Profiles, contracts, limits and the percentage travel with a venue's exported configuration, as contracts do today, and are copied to a spare box.
- The copy of a person's data includes their contract, pay, differences and limits.

Generic terms and code go in `packages/workforce`; only the starting figures are Spanish.

## When something goes wrong

- **Two managers change the same contract or profile:** the second save is refused, says somebody changed it meanwhile, and keeps what was typed until **Reload** is pressed, as Edit user does. Save stays coloured, but pressing it again is refused in the same way: it never overwrites the other person's change.
- **A profile change cannot be saved:** nobody's rules change. It is all or nothing.
- **Overlapping contracts for one person** are refused, naming the dates of the other one.
- **Warnings cannot be read:** the Rota still opens and says that the warnings could not be loaded. It never says that there are none.

## How it is tested

- Each rule: one case that keeps it, one that breaks it, one exactly at the limit, and one with the rule off.
- Weeks: Sunday-to-Monday rest, a pair of days off across two weeks, days in a row across a published and a draft week, a shift past midnight, and both clock changes.
- A profile change and a contract change in the middle of a week: each day uses its own terms.
- Pay: every route that returns contracts or cost, called without the right, returns no pay. Saving without the right keeps pay.
- Cost: the worked example above, to the cent, with its lines; the agreement's 1,783 hours in the profile, which make a full-timer's €1,500.00 × 14 €11.78 an hour, and €12.00 an hour on a 30-hour part-time contract €14.04 with holidays; other holidays a year; a night shift past midnight; a public holiday; night and holiday together; a year with no holiday data.
- Month: A586's two examples; a month with approved leave; an old closing still verifies.
- Hours owed: Ana's example above; a rate of 1½ hours, also when added to payroll; hours added to payroll and removed before the month closes, and Remove refused after it; an ended contract with holidays left; oldest first across three months; a short month with nothing owed, then a busy one; a public holiday worked and not worked; one inside a holiday, with the profile's switch on and off, and one inside sick leave; a whole month of leave with three public holidays, which asks for 0 hours and leaves nothing owed; a contract whose only day in a month is a public holiday, also 0; a contract that starts, changes and ends in the middle of a month; "Count hours from" in the middle of a month; Either with no answer; owed 3 h 30 min in a month heading for 1 h 24 min short, which offers 2 h 6 min and, once added to payroll and closed, leaves nothing either way; owed less than the month is short, which asks nothing until it closes; a month heading for over, which changes nothing, and one with two contracts, 2 h short and then 3 h over and paid, where 3 h 30 min start at 1 h 30 min; more hours for payroll than are owed, refused; a change after the month closed.
- Before Waitron: Sofía's example above, to the minute; hours typed without holidays, with none and with 10 days recorded in Waitron before that day; holidays without hours; 0 typed; the second example, with a contract that changed; and none of them changes Time off owed.
- No earlier part of the year: counting from 1 January, and from the contract's first day on 1 June. The two fields are not there, 300 hours typed before the date was moved do not count, and the card is "Hours in 2026". Hours empty and counting from 1 November: "Hours since 1 Nov 2026" in 2026, "Hours in 2027" the year after.
- Hours to make up: filled by a later month before their date; lapsed the day after it; two months with different dates, oldest first; the rule off, so no date; a contract that ends with hours to make up, which takes nothing off the last pay.
- The year's difference: exactly at the percentage, one minute over and one under, both ways; a contract that covers part of the year; the rule off.
- A limit for one week: it warns on its days and hours in that week only, leaves the card and the count once its last day has passed, and still warns when that week is opened later. Added from the Rota, it has the dates of the week on screen, and the Rota shows its warning without a reload.
- A second, made-up country pack that counts holidays in working days and lets them be added to payroll during a contract: general code gives its figures, not Spain's.
- 12 h 20 min added to payroll, and a correction of the same, to the minute.
- Payroll file: hours and holiday days added, each in its column, and gone after Remove; on 4 January the window and the file say December, and after December closes, January; on 4 January Javier's window still starts at 2 h 6 min, and a correction to November goes on December's line.
- No profile: twelve months to make up hours, 10% in a year, and a public holiday inside a holiday uses up a day.
- Pay by the year: €22,400.00 at 40 hours is €12.30 an hour, and costs the same as €1,600.00 × 14.
- One Save with a new limit and a new figure for a profile's rule: the date applies only to the second.
- The ⋮ menu: without the right, for somebody without a contract, and a rule added there and removed from their window without making a contract.
- The Rota's layouts: each with everyone and with one area; a person with shifts in two areas, whose hours, cost and warnings are those of the whole week while the day's and the week's cost count one area; "No 2 days off together" under a name in Person, and only in the list in Role; a role used in two areas, where Add shift asks for the area; a shift that fits no place; an unfilled place in both; the last choice kept in the browser, and an address that asks for another one.
- Holidays left on 31 December: in the next year once, used first, in amber until taken or booked, and taken off with a reason.
- Hours to make up corrected from 6 h to 4 h, and to 0.
- Contract ended: 2 h 30 min and 3 days in one window, €28.83 and €172.59, together €201.42; only hours left, or only days; somebody still employed gets no holidays field; one of the two removed, which brings the card back. 3 days at €1,500.00 a month with 14 payments are €172.59; somebody with €12.00 an hour and 30 hours a week gets €51.43 a day; extra hours paid after the contract ended use its last day's price; no pay, no figure; removed before the month closes.
- The four weeks: amber on 3 December for 31 December, grey on 2 December in the window. On 2 December the list shows the days in the normal colour without the date, and the phone's row leaves them out.
- A person's year is the sum of its months, to the minute, with only the leave really taken: somebody with 5 days of holiday left is not 28 hours over.
- My hours never returns another person's totals.
- Somebody with no contract, no profile or no pay: no error on any screen.
- The demo venue gets two profiles, contracts for everybody but one, two limits and one broken rule, so that every screen can be looked at.

## Order of building

Each step can land by itself and leaves the product whole.

1. The lookup, the tables, the break setting and the monthly summary by contract. No new screen.
2. Rule profiles and Contracts, without pay, with the checks that exist today. The Rota reads them, uses business days, names its sources, and gets its two layouts and the ⋮ menu with Open contract….
3. Personal limits, and Add rule for this week… on the Rota.
4. The new checks: days-off patterns, days in a row, longest stretch, extra hours, notice, contract dates.
5. Pay, the new right, nights, public holidays, social security, and cost on the Rota, with Hours and cost this week… (the hours and the cost).
6. Hours owed: the sum and Before Waitron, then Totals on Hours, one person's window with Add to payroll and Correct…, My hours, the line on the Rota, time off owed in Hours and cost this week…, and the download. It needs the new Hours page (A2677) first.
7. Add user leads on to the contract; staff guide and demo. The guide says how time off is given (by planning fewer hours), how a month's contract hours are reached, and what happens to hours to make up.

Until its step lands, a rule is not on the profile's window: no field does nothing.

Step 1 touches the frozen working-time record and the database, so it gets the full review.

## Left to the builder

- Table and column shapes, route names, and whether a dated version is a new row or a separate table.
- How the Rota fetches the weeks on either side.
- Exact words, within `DESIGN.md` and in all six languages.

## Left ready for the planner

**2026-12-31:** the planner's design is approved: [the rota planner and the year](2026-12-31-rota-planner-design.md). It changes parts of this one: the Rota's weekly check and its words, the sum of hours owed, the window behind a person's hours, and the profile's Hours card.

- What each person is owed and by when, and the hours left in their month and year.
- Extra hours marked as paid or given back, with the rate, and full or part time on each contract: Spain treats a part-timer's extra hours as a separate kind from overtime.
- Each rule can say its source and the amount it is broken by. The planner needs both to explain itself.
- Must or wish on every limit. The planner may break a must when nothing else fills a place, and marks it (owner, 30 December).

Before the first venue goes live, a labour adviser should confirm the eight points in section 3.6 of the research (`docs/handoffs/2026-12-29-rota-research.md`, main checkout only), and nine from this design: counting extra hours by the month, using up time off in a short month, the 75% for public holidays, a public holiday inside somebody's holiday counting as one of the days, hours to make up lapsing after twelve months and never lowering pay, paying a holiday day as a year's pay ÷ 365, and whether a part-timer's extra hours may be given back as time off at all, because article 12.5.i says they are paid as ordinary hours, how the price of an hour is worked out, and whether holidays not taken by 31 December are lost at all. The nine are written down for the adviser as question L9 of `docs/compliance/asesor-laboral-questions.md`. None blocks the build: a different answer changes a figure or how a sum is made, not what the screens are for.

## Settled while the plans were written

Seven plans build this, A2691 to A2697, one for each step above. Two readers checked them against this text and against the code. These points were not in the design the owner approved, or correct it. The owner heard the first four on 30 December and answered the first.

1. **A leaver's last month** counts the day after the contract ends, so that its extra hours can be on the final payslip (owner, 30 December: "Yes, I think so"). A clock-in corrected later still counts: more hours are owed again, or paid when the profile pays them, and fewer go as a change on the payroll of a month still open.
2. **Add contract** («Añadir contrato»), a second button in the Contract card once a contract has an end date: without it nobody could come back. After a gap the new contract starts from nothing, and what is left of the old one is settled apart, at its own price.
3. **Publish** publishes at once when the only thing to say is who has no contract. Otherwise a venue without contracts would get a list of all its staff every week. When the window opens for another reason, it lists them last.
4. **Early in a month,** "Difference at month end, with the rota" reads far short, because the rota is not planned yet.
5. A profile that only past contracts used cannot be deleted either, because past weeks need it.
6. What a closed month gave the payroll office is kept. A later change goes on the next open month, so nobody is paid and also given the time.
7. Counting starts no earlier than the venue's first clock-in, and an earlier date is refused beside its field.
8. The payroll file lands before Add to payroll, so that nobody's hours go "on December's payroll" while there is no file to carry them.
9. The accountant's workbook has a row for each person and each month.
10. The year adds up months that are each rounded to the minute, so the contract's hours in a year can differ by a few minutes from the figures in this text and in the drawings.
11. The demo venue also gets clock-ins, or Totals would be empty.
12. **Words changed after the drawings** (owner, 30 December): on a phone the week's staff cost names under it who is left out; and the question of Either says "the 2 h 6 min left from November" when the month gave more than that. Holidays left go into the next year by themselves, so the button Carry into 2027…, its window and "not carried into 2027" go, and "and 3 from 2026" comes.

## Calls I made, for the owner to check

1. **Night shifts and rota notice are not pointed out at first.** Every dinner shift would otherwise carry a warning, and Spanish law sets no general notice for a rota.
2. **No box for the reason of a limit.** The plan of 29 December showed "care of a child" on the rota; that is private, and the manager does not need it there.
3. **Managers do not see pay until you allow it.** At first only administrators do.
4. **A public holiday takes a day off the hours the contract asks for that month.** Whoever works it therefore gets the hours back, or is paid for them, without anybody marking it.
5. **The break is one setting for the whole venue,** not part of each profile, and is shown on a shift without a warning.
6. **Approved leave lowers the hours a person owes that month,** so that holidays do not hide extra hours. A public holiday inside it counts once. Whether it uses up a day of holiday is the profile's switch.
7. **Extra hours warn only above what the person may do.** A new profile starts at 0 h, so every extra hour warns until you raise it. Casual staff with 0 contract hours never get that warning.
8. **The social security ceiling is left out.**
9. **The date a change starts is asked after Save,** in a small window, and not in the long form. It is one more press, but the date cannot be overlooked.
10. **Extra hours are counted by the month.** A quiet week balances a busy one in the same month.
11. **With Either, extra hours are time off owed until you add them to payroll.** The Rota's cost counts them as paid.
12. **Holidays not taken by 31 December go into the next year by themselves,** in amber until they are taken or booked (owner, 30 December; first drawn with a button).
13. **No warning yet about yearly limits:** an agreement's most hours in a year, and the law's 80 paid extra hours.
14. **What was added to payroll can be removed until its month closes.** After that the payroll office may already have paid it, so only a correction is left.
15. **Each person sees their own time off owed and holidays left** in My hours.
16. **Hours to make up never lower anybody's pay.** After their twelve months, or when the contract ends, they lapse.
17. **A holiday day at the end of a contract is priced at a year's pay ÷ 365,** because holidays are counted in calendar days.
18. **Until a month closes, Add to payroll means that month.** From 1 to 8 January the window still says December, because that payroll is the one being prepared.
19. **Somebody without a rule profile gets the law's general figures for hours owed:** twelve months to make up hours, 10% in a year, and public holidays use up holiday days.
20. **The Rota first opens with everyone, by role.** Today it opens with the first department. By role shows whether every place is filled. After that it opens as that browser last left it.
