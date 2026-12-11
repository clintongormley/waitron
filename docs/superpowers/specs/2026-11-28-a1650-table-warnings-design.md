# Tables warn when nothing happens; courses say once whether they wait

Status: approved by the owner on 2026-11-28 ("go"), from the frames in §4 and this text. Backlog
entry A1650. It replaces parts of the A1526 meal-flow design (approved 2026-11-14) and the service
steps of A757 §8: see §8. It changes one row of the till redesign's job table (§5.3).

## 1. Why

An Impeccable critique of the dashboard's Courses page on 2026-11-28 scored it 24 out of 40
(`.impeccable/critique/2026-11-28T15-50-23Z__apps-dashboard-src-screens-courses-screen-ts.md` in the
main checkout, not committed). Its two worst findings:

- **A new course is silently held at every table.** The server stores a department's course setting
  only when it differs from "held, remind after 10 minutes"
  (`packages/venue-service/src/release-reminders.ts:66-68`), and the till holds any course whose
  zone is not listed as firing it now (`apps/till/src/state/draft-place.ts:30`). The Courses page,
  where a course is made, shows none of this.
- **One decision lives on two screens with two ways of saving.** Order is set on Courses, which
  saves each change; Fire now / Hold and the reminder are set per department on its Tables tab,
  which needs Save (`packages/venue-service/src/dashboard/department-settings.ts:1279-1305`).

Working through where the setting should live, the owner stepped back from the whole meal timeline:

> "This is feeling too complex, and any waiter worth their salt knows what to do here. So what is it
> that we're trying to achieve? We want to make sure that customers aren't forgotten, and that
> milestones are hit on time … But this feels like there is way too much process. This will add to
> the waiter's work, rather than making it easier for them. I think we need to turn this around,
> and warn when nothing happens rather than informing them that something should happen."

Today the floor shows each service step (Set up, Take order, Dessert?, Coffee or bill?, Another
drink?) as a chip with a **Done** button that the waiter taps to clear it
(`apps/till/src/widgets/step-chip.ts`). That is the process the owner wants gone.

## 2. Decisions (owner, 2026-11-28)

Each in the owner's words where they gave them.

1. **Warn when nothing happens, instead of listing what should happen.** Three warnings, each
   clearing itself once the thing happens: "warn if orders haven't been taken 5 minutes after
   seating", "warn if held courses haven't been sent {n} minutes after the previous course has been
   served", "warn if nothing has happened for {n} minutes". Warning 2 "is auto cancelled if it has
   already happened".
2. **Service steps go**, with their Done taps and the Tables-tab timeline (follows from 1).
3. **Fire now / Hold is one setting per course for the whole venue, on the Courses page:** "move this
   to the courses page, not per department. just one setting". The minutes for warning 2 sit with
   it: "we can keep the time to send after previous course in the main courses page".
4. **One dropdown per course** combining both, rather than a Fire now / Hold switch plus a reminder
   box (frame `bopen.png`, answered "B"). Its words say what the minutes count from, because "a 10
   minute reminder, what does that mean? on the original page, it is {n} minutes after the previous
   course is served".
5. **"Mains finished" can only mean mains marked served, plus time** ("agreed").
6. **Waiters mark courses served, in one tap:** "they should mark things served, which could be a
   single tap for an entire course".
7. **What resets the quiet-table clock:** any order sent, any dish marked served, the bill asked for,
   or a payment; opening the table on a till without sending does not ("yes").
8. **Paying ends quiet-table warnings; asking for the bill does not:** "not getting the bill, but
   paying should switch it off".
9. **The minutes for warnings 1 and 3 are set per department**, on its Tables tab (picked "Per
   department (Recommended)").
10. **A department with no table zones shows no Tables tab** (picked "Hide it (Recommended)" in the
    critique's questions).
11. **The Spanish "orden de plato" stays** (picked "Keep 'orden de plato'").
12. **Course data:** "we can drop the bread course"; "bread is part of the setup, drinks happen first
    and then repeatedly … coffee and digestives" fire now. Desserts stay held (decision 17).
13. **Every warning can be snoozed for 5 minutes** (picked "Snooze on all three (Recommended)"):
    optional, never required. The chip comes back if still nothing has happened.
14. **Any order placed counts as the order taken**, held or not: "it counts".
15. **A held course waits only behind earlier courses still to come** (picked "Hold only behind
    earlier (Recommended)"), after the owner expected that a table ordering "only mains … would be
    sent immediately, they wouldn't be held". Today it is held (§6).
16. **The till's existing per-group Serve all is enough** (picked "Per group is enough
    (Recommended)").
17. **Desserts stay held in the Spain preset and the demo** (picked "Hold Desserts too"), so a dessert
    chosen up front with the starters waits behind the mains; one ordered later goes at once under 15.

Rejected on the way, so a later session does not reopen them: Fire now / Hold per department (asked
twice; settled by 3), a timeline where steps are dragged between course lines (dropped with 2),
grouping fire-now courses into one line (dropped with 2), one column per department on Courses
(settled by 3).

## 3. Approaches considered

- **A. Keep the service steps; move only the course settings to Courses.** The critique's first
  recommendation. It fixes the two findings but keeps every Done tap. Rejected by decision 1.
- **B. A drag-to-place meal timeline per department, with course settings inside it.** Drawn as
  `tables2.png` to `tables4.png`. The owner found it "too complex". Rejected.
- **C. Warnings on silence, course settings once per venue (chosen).** The waiter does nothing new:
  marking dishes served, which the held-course warning needs, is already one tap per group.

## 3a. How it gets built (Claude's call)

- Fire now / Hold and its minutes go back onto the course itself (`kitchen_courses`), where
  `held_until_fired` lived before A1526 moved it (A1526 spec, "Move `kitchen_courses.held_until_fired`
  … to department/course settings", commit 06c2e7e22e). The Courses page edits them with the
  page's existing save-on-change, like reordering.
- The two department minutes go on `departments`, edited on the Tables tab with its existing draft
  and Save.
- The three warnings are new kinds of table signal (`packages/shared/src/table-signals.ts`),
  worked out on the server from facts it already stores, and drawn with the till's existing chips.

## 4. The frames

In `~/waitron-campaign-shared/mockups/2026-11-28-courses-fire-hold/` (not committed). The approved
frames come from `courses-final.html`:

| Frame | What it shows |
| --- | --- |
| `list.png` | Courses, desktop, light: the dropdown column, and a new course being added with its default showing |
| `open.png` | Courses with Mains' dropdown open, showing every choice |
| `phone.png` | Courses at 390 px |
| `tables.png` | A department's Tables tab: the two warning timings and Needs clearing |

`courses.html` and its other PNGs (`a`, `b`, `bopen`, `two`, `tables`–`tables4`) are the earlier
rounds, kept only as the record of what was rejected. A frame is drawn in light only; the build is
checked in both themes. No frame shows the till: its warnings reuse today's chips (§5.3).

## 5. How it looks

### 5.1 Courses page (`list.png`, `open.png`, `phone.png`)

- **Header:** title **Courses**, then a one-line description under it in muted text: "The order dishes
  are served in, and which courses wait at a table until a waiter sends them." **Add course** stays
  the primary button at the trailing edge.
- **The list** stays one card, a `wt-data-table`-style table with these columns, left to right:
  1. the drag grip (as today);
  2. **Name**: plain text. Clicking it renames in place, as today;
  3. **When ordered at a table**, with a `wt-help-tooltip` (help mode only) beside the heading. Each
     cell holds one field-primitive select, about 440 px wide on a desktop, filled like every other
     form field, with the chosen choice's words and a chevron at its end;
  4. **Products**: right-aligned count of products using the course;
  5. the ⋮ row menu (Rename, Customer-facing names, Delete), pinned at the end, as today.
- **The choices** in the select, in this order (`open.png`):
  - **Fire now**
  - a muted group label: **Hold until a waiter sends it, and warn if it isn't sent**
  - **Hold · warn as soon as earlier courses are served**
  - **Hold · warn if not sent {n} min after earlier courses are served**, for 5, 10, 15, 20 and 30
  - **Hold · no warning**

  A stored minute value not in that list is offered as an extra choice in its place, as today's
  reminder select does (`department-settings.ts:731-733`).
- **Adding a course** (`list.png`, "Digestives"): the new row shows the name field and the
  select, set to **Fire now**. The select can be changed before the name is saved, and the two are
  saved together.
- **Phone, 390 px** (`phone.png`): each course is one block. The first line has the grip, the name,
  the products count (muted) and ⋮. The select fills the second line, wrapping its words onto two
  lines when it must. Above the card sits a small muted line: "When ordered at a table" with the
  help tooltip, and "Products" at the trailing edge.
- No teal on the rows. Teal stays on **Add course** and focus (DESIGN.md, the One Teal Rule).

### 5.2 Department → Tables tab (`tables.png`)

The meal timeline is gone. The tab holds, top to bottom:

- **Group label "Warnings on the floor plan"**, followed by the hint "A table is flagged only when
  nothing has happened. Courses held for later warn on their own; set that in Courses." "Courses" is
  a link to the Courses page.
- **No order yet**: label, a hint "Flag a table when nothing has been sent this long after the party
  sits down.", and a select at the trailing edge labelled "After", offering Off, 2, 5, 10 and 15
  minutes. The default is 5.
- **Quiet table**: label, a hint "Flag a table when nothing has been sent, served, asked for or paid
  this long. Stops once the bill is paid.", and an "After" select offering Off, 10, 15, 20, 30, 45
  and 60 minutes. The default is 20.
- **Group label "After the party leaves"**, then the existing **Needs clearing** switch with its
  hint, unchanged.

A department with no table zones has no Tables tab (decision 10).

### 5.3 Till floor and table

**The till redesign's job words win.** TILL-REDESIGN-1 pass 2
([§9.2](2026-11-26-till-handheld-redesign-design.md#92-the-map-comes-first-and-each-table-shows-its-job))
shows each table's state as a job with how long it has waited. In its table of states, this design
replaces the **Service step** row with two rows and changes when **Time to fire** appears:

| State | Job word (English) | Job word (Spanish) |
| --- | --- | --- |
| Time to fire (warning 2) | Fire the {course} · {m} min, as the redesign has it | Marchar {course} · {m} min |
| No order yet (warning 1) | Take the order · {m} min | Tomar nota · {m} min |
| Quiet table (warning 3) | Check the table · {m} min | Pasar por la mesa · {m} min |

Wherever this document says **Send {course}**, **No order yet** or **Quiet for {m} min** about the
till, those job words are what a waiter reads. Until the redesign's floor lands, the chips below
carry the same words.

- **Send {course}** (the redesign's "Fire the mains") is today's "Time to fire" with a new trigger. It keeps that
  state's place in the floor map's order (`apps/till/src/state/table-precedence.ts:9-24`: `fire`,
  above `bill`), its amber fill and pulse (`floor-look.ts`), and its row on the table screen with
  **Fire** and **Remind me in 5 min** / **Clear snooze** (`sent-orders.ts:596-622`). What changes is
  only when it appears (§6) and its words.
- **No order yet** and **Quiet for {m} min** take the place service steps hold today in that order
  (`step`, below `bill`), with the step chip's layout (`step-chip.ts`: icon, name, how long it has
  waited) but painted in the warning amber rather than the step chip's teal, and with **Snooze 5 min**
  where the step chip had **Done**. A snoozed chip comes back 5 minutes later if nothing has happened.
- The amber, its icon and the waited time follow today's waiting band. No red stage is added.
- **The held-dishes countdown chip stays** (`heldChip`, `signal-chips.ts:88`), counting down to the
  moment **Send {course}** appears.
- **Marking served is unchanged:** each heading of sent dishes already has **Serve all**
  (`sent-orders.ts:509-525`, added in #1897), one per group sent together. The guide's
  `table-service.md:527` gets corrected to say so.

## 6. Behaviour

All three are worked out on the server from stored facts. A warning appears only after its time
has passed, and is never shown ahead of time.

1. **No order yet.** The party was seated (`parties.opened_at`, the moment the floor shows
   "Seated") at least N minutes ago, and no order has been placed for it. Placing an order counts
   whether its dishes went to the kitchen or into a held group (decision 14). It clears when an
   order is placed. N comes from the table's department; Off means never.
2. **Send {course}.** A held group's turn has come: every earlier group of the party has been fully
   marked served, and the group is still held N minutes later. N is the minutes of the group's first
   course, as today's reminder reads it (A1526: "Read the setting from the held group's first course
   when it mixes courses"). It clears when the group is sent, or when its dishes are moved or taken
   off. "No warning" means never. Today's counting rule stays: "earlier groups must be fully served
   before the next held one counts down, and without an earlier serving there is no countdown"
   (A1526 spec).
3. **Quiet for {m} min.** No activity at the party for N minutes, counted from the latest of: seating,
   any order placed, any dish marked served, the bill asked for, any payment, or a snooze of this
   warning. It stops for good once the party's bills are fully paid. While **No order yet** or
   **Send {course}** is showing for the party, the quiet warning is not shown as well, so there is
   one chip for one problem. N comes from the table's department; Off means never.
   _2026-12-11: A1974 adds **Checked**, which also restarts this count from the moment it is pressed
   ([plan, PR 1](../plans/2026-12-11-a1974-one-alert-per-table.md#pr-1--checked))._

Each warning can be snoozed for 5 minutes (decision 13). Send {course} keeps today's stored snooze
(`order_groups.remind_at`); the other two need one of their own per party.

Merged parties count over the whole family, as the kitchen signals already do
(`table-signals.ts:1-6`). A party moved to a table in another department takes that department's
minutes from the move.

> **2026-12-01:** decision 15 is replaced by [Course timing: a held course waits until earlier courses are served](2026-12-01-course-timing-served-design.md); Drinks becomes an any-time course and no longer holds Mains.

**When a held course waits (decision 15).** On the first order, a course set to Hold waits only
when the same order includes a dish from an earlier course. Drinks counts even when it fires
straight away (owner, 28 November, 22:03, relayed by the watcher). Mains on its own goes straight
to the kitchen. With Drinks or Starters, you can move Mains to **Fire now** if you want it prepared
with them. The later-order rule is unchanged.

## 7. Data

Before go-live, so the starting migrations are rebuilt, not migrated (CLAUDE.md §3).

- `kitchen_courses` gains `held_until_fired` (default false: a new course fires now) and
  `warn_minutes` (null = no warning, 0 = as soon as, else 1–120; default 10).
- `departments` gains `no_order_warn_minutes` (default 5) and `quiet_warn_minutes` (default 20),
  each null for Off.
- **Removed:** `department_courses`, `service_steps`, `service_step_completions`, and everything that
  reads them: the step signals, step reckoning, the Done route, the timeline editor
  (`department-service-steps.ts`, `service-step-draft.ts`), configuration transfer of steps and
  course settings, starter steps in provisioning and `starter-content.ts`, and the demo's seeded
  steps. The files that name them are listed by `rg -l -i 'service.?step'` and
  `rg -l 'department_courses|departmentCourses'`.
- The course list the server sends keeps `fireNowZoneIds` only if the till still needs it. Otherwise
  it carries `heldUntilFired` and `warnMinutes` and the till reads those.
- **Starter and demo courses** (decision 12): the Spain preset (`packages/country-es/src/spain.ts:389`)
  becomes Drinks, Sharing plates, Starters, Mains, Desserts, Coffee, with Mains and Desserts held,
  each warning after 10 minutes, and the rest fire now. The demo seed (`apps/server/scripts/demo-seed/seed-courses.ts`) drops Bread and
  follows the same order and holds.
- **Deleting a course** no longer has department settings or service steps to clear. The delete
  window's products line changes from "{count} products fire earliest" to "{count} products will go
  to the kitchen as soon as they're ordered", shown only when the course is held (the critique's
  P2). Its section headings stop borrowing the printers' strings
  (`apps/dashboard/src/widgets/course-delete-copy.ts:9-12`).

## 8. What this replaces

- **A1526 (approved 2026-11-14):** the per-department Fire now / Hold rows, the release reminder per
  department and course, and the Tables-tab meal timeline with its steps. Its recorded decision in
  `docs/backlog/till.md` ("The meal list places each step by its named start …") gets a dated
  pointer to this design rather than being rewritten.
- **A757 §8, service steps a venue defines:** removed whole.
- The amber outline five minutes after a step was due (A1526 choice 2) goes with the steps; the
  warnings use the waiting amber (§5.3).
- **TILL-REDESIGN-1 §9.2:** its **Service step** job row and the A1333 decision ("a table's service
  step … ends when the table's last bill leaves it") go; its new rows are in §5.3.

## 9. Words

English, then the proposed Spanish (the owner reads the Spanish before the lane ships it).

| Where | English | Spanish |
| --- | --- | --- |
| Courses description | The order dishes are served in, and which courses wait at a table until a waiter sends them. | El orden en que se sirven los platos y qué órdenes esperan en la mesa hasta que un camarero los marcha. |
| Column | When ordered at a table | Al pedirlo en mesa |
| Choice | Fire now | Marchar ya |
| Group label | Hold until a waiter sends it, and warn if it isn't sent | Dejar para después y avisar si no se marcha |
| Choice | Hold · warn as soon as earlier courses are served | Dejar · avisar en cuanto se sirva lo anterior |
| Choice | Hold · warn if not sent {n} min after earlier courses are served | Dejar · avisar si no se marcha {n} min después de servir lo anterior |
| Choice | Hold · no warning | Dejar · sin aviso |
| Tables tab group | Warnings on the floor plan | Avisos en el plano de sala |
| Field | No order yet | Sin pedido |
| Field | Quiet table | Mesa sin actividad |
| Group | After the party leaves | Cuando el grupo se va |
| Till job | see §5.3's table | see §5.3's table |
| Till action | Snooze 5 min | Posponer 5 min |
| Delete line | {count} products will go to the kitchen as soon as they're ordered. | {count} productos irán a cocina en cuanto se pidan. |

## 10. The guide

English and Spanish twins, under their existing `{#id}` headings:

- `products.md` `{#course}`: say where Fire now / Hold is set (Courses, once for the venue) and what
  the warning minutes count from. Remove "in each department" (line ~365).
- `table-service.md`: remove the service-steps sections and the Tables-tab timeline (around line
  489); add the three warnings and their snooze; correct line 527, which says the till marks a row
  per tap, to describe the existing **Serve all**.
- `kitchen-service.md` (around line 416): the release reminder becomes **Send {course}**.
- `products.md` and `table-service.md`: a course set to Hold waits only behind earlier courses
  ordered with it (§6).

## 11. Left to the builder

- How the server stores "last activity" and the per-party snooze, provided the rules in §6 hold.
- Splitting this into slices. Suggested: (1) course settings onto Courses, with data, seeds and the
  first-order hold rule; (2) the three warnings, their snooze and the till chips; (3) removing
  service steps and the timeline, with the guides.

## 12. Calls Claude made (for the owner to check while reading)

- **A new course fires now** by default, not held, so nothing waits that nobody chose to hold.
- **Default minutes:** No order yet 5 (the owner's number), Quiet table 20, held course 10 (today's).
- **The look on the floor map:** Send {course} keeps Time to fire's look and rank; No order yet and
  Quiet table take the service steps' rank, in the waiting amber, with no red stage.
- **One chip per problem:** quiet-table is hidden while a more specific warning shows.
- **Snooze is 5 minutes**, as today's held-course snooze is.
- **The Products count column** on Courses, shown in every frame but never asked about.
- **"Paying" means fully paid;** a part payment on a split bill only resets the clock.
