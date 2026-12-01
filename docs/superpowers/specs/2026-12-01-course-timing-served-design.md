# Course timing: a held course waits until earlier courses are served — design

Status: decided with the owner on 2026-12-01. Every decision here is the owner's unless it is marked
"builder's call". It replaces the placement rules in
[A773 §2](2026-10-16-a773-courses-and-groups-design.md) and the first-order rule in
[A1650 decision 15](2026-11-28-a1650-table-warnings-design.md).

## Why

On the owner's demo box, Table 3 had already sent one order. A second order of Pica pica (Sharing
plates) and Platos principales (Mains) put every dish into one course that sends now. The till was
following A773 §2's rule for later orders: a held course sends now unless the table still has a held
course before it. Table 3 had nothing held, so the till treated the table as already past Mains.

"Nothing held" does not mean the table has finished those courses. The common case is drinks first:
once the drinks are sent, the food is a later order, and Mains never waits behind the tapas.

## The rule

The owner's words: "if mains are still held or fired but not yet all served, then desserts should
wait. the waiter can always fire now. but if the mains have all been served then the desserts can go
immediately … drinks and starters and pica pica should all be fire now. mains and desserts should be
held. but if the previous course has been served, then they become fire now."

Each dish is placed once, when it is added, by these steps. Nothing is re-sorted afterwards, and the
order in which dishes are tapped in makes no difference (A773 §2, kept).

1. **A course set to Fire now, any time, or a dish with no course:** sends now. It never makes
   another course wait.
2. **A course set to Fire now:** sends now.
3. **A course set to one of the Hold choices** first joins the earliest held group of its course,
   even if the earlier dishes are served (owner, 2026-12-01 16:04, “agreed”). Otherwise it waits
   while the table has any unserved dish from an earlier course. That counts:
   - dishes of an earlier course already sent and not yet all served (whether still held or fired);
   - dishes of an earlier course in this same new order.

   "Earlier course" means a course before it in course order that is not set to Fire now, any time.
   A dish whose whole quantity was cancelled does not count (builder's call). A course that waits
   gets a held group in course order (A773 §2's ordering, kept).
4. **Once every earlier-course dish has been served**, or the table has none, a Hold course with no
   matching held group sends now.
5. **Moving a dish by hand always wins.** The waiter can still move any dish to send now.

The first order and later orders follow this same rule. A773 §2's separate "later addition" rule and
its "first order" test (the table has no group yet) go away for placement.

| Table already has | New order adds | Lands in |
|---|---|---|
| nothing | pica pica, mains | sends now: pica pica · held: Mains |
| nothing | mains only | sends now (nothing earlier to wait for) |
| nothing | drinks, mains | sends now: drinks and Mains (drinks are any-time) |
| drinks sent | pica pica, mains | sends now: pica pica · held: Mains (the Table 3 case) |
| starters sent, not all served | mains | held: Mains |
| starters all served | mains | sends now |
| starters all served, mains still held | another main | joins held Mains |
| mains held or sent, not all served | 2 desserts | held: Desserts |
| mains all served | 2 desserts | sends now |
| mains all served | croquetas, 2 desserts | sends now: croquetas · held: Desserts |
| mains sent, not all served | drinks, 2 desserts | sends now: drinks · held: Desserts (drinks hold nothing) |

**Reversed on purpose:** A1650 decision 15 (owner, 28 November) held Mains ordered with only Drinks
("Drinks counts even when it fires straight away"). Under this rule Drinks is any-time, so Mains
ordered with only drinks sends straight away. The owner approved this reversal on 2026-12-01. Tests
that pin decision 15, or A773 §2's later-addition rule, are rewritten to this rule, and the commit
names this spec as the reason.

## The new timing choice: Fire now, any time

On the dashboard's **Courses** page, **When ordered at a table** gains a choice. The list reads:

- **Fire now, any time** *(new)*: sends straight away and never makes another course wait.
- **Fire now**: sends straight away. Held courses after it wait until it is served.
- under the group heading *Hold until a waiter sends it, and warn if it isn't sent*
  (`apps/dashboard/src/widgets/course-list.ts`), unchanged:
  - **Hold · warn as soon as earlier courses are served**
  - **Hold · warn if not sent {n} min after earlier courses are served**
  - **Hold · no warning**

The owner chose this over two alternatives:
- Giving drinks no course: a set menu line is "N × course", and a dish with no course cannot be
  published in a set menu ([set menus design](2026-11-17-set-menus-design.md), "Choose a course for
  it"). The demo's Menú del día and Menú especial each include a drink chosen from the Drinks course.
- Moving Drinks to the end of the course order: it works, but the owner said it "is non-obvious to the
  user".

Decisions:

- **A new course starts as Fire now, any time** (owner: "in which case that should be the default",
  answering "dishes with no course behave like an any-time course").
- **Drinks keeps its place first in the course order**, and set menus keep their drink line unchanged.
- **The starter courses set Drinks to Fire now, any time:** Spain's (`packages/country-es/src/spain.ts`)
  and the Spanish demo. The United Kingdom's list has no drinks course. Pica pica
  (Sharing plates), Starters and Coffee stay Fire now; Mains and Desserts stay Hold.
- **The Hold warnings' "earlier courses" leave out any-time courses**, the same as placement does, so a
  held course's warning never waits on a drink.
- **The till's Order screen pills are unchanged:** an any-time course's dishes show **sends now**, like
  Fire now.

The data shape is the builder's call. Today `kitchen_courses.held_until_fired` is a boolean and the
till receives each course's `fireNowZoneIds`, computed in `readCourseFireNowZones`
(`apps/server/src/kitchen.ts`). The till needs to tell the three kinds apart and to read, for each
sent dish, whether it is served (the current-orders rows already carry `servedQuantity` and
`cancelledQuantity`). Waitron is not live, so the starting migration is rebuilt, not migrated
(CLAUDE.md §3).

## Words that change

The guides and help that describe the old rules are rewritten to this one, in English and Spanish:

- `apps/server/src/guide/en/products.md`: the Courses paragraph ("wait behind an earlier course in
  the first order … On later orders, check the proposed group before sending") and the Spanish demo
  example ("send a first order with drinks and mains … the mains wait for **Fire**").
- `apps/server/src/guide/en/table-service.md`: "On the first order, Mains on its own sends now. With
  Drinks, Mains set to Hold is held."
- The Spanish twins of both, and any other guide or help string a grep for "first order", "later
  order" and "Fire now" turns up.
- The dashboard's `courses.timing_help` and the new choice's label, in every language the dashboard
  carries.

A guide sentence states what staff do and see, never how the till decides (CLAUDE.md §3).
