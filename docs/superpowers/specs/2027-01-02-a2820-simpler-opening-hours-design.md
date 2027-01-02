# A2820: simpler opening hours, seasons and special days, and eleven faults

2027-01-02. The owner reviewed **Opening hours, periods, seasons and special days** on the logic map the same day: "Do it" to 18 of the 19 suggestions, and "Yes, one page" for the two painting pages.
The 19th, the time zone repair, they settled in chat: delete it, with nothing in its place (part 10). Nothing here changes an invoice, a chain or what the tax office receives.

## What was decided

1. Saving hours no longer asks whether the start of the day changed while the page was open. The hours are still checked against today's start and against one that is waiting.
2. **Copy to…** copies the hours you see, also when the date follows the season. It opens in a window on every screen size.
3. Month shows a day with no hours as closed, as Year does. Month and Week open on the calendar date, also after midnight. A holiday is named once.
4. The box saves one season at a time.
5. One painting page for a season's week and for a special day.
6. While somebody has unsaved changes on it, a painting page stays as it is, and the last save wins. Only blocks of a deleted period disappear. The grid is locked while it saves.
7. A refusal names the department or zone and marks the day, not the block.
8. An address the Calendar doesn't know opens Year. If Year can't be read, it shows the message and **Try again**, without a list of months.
9. Each thing is checked once when it is saved, what nobody can open is deleted, and each small helper has one copy.

10. **The time zone repair page goes.** Owner: "Why would we need to repair the box's time zone? This is something set at setup and should never change, no?", then "y" to deleting it with nothing in its place. A box whose saved time zone
    is missing or unreadable doesn't start, and the venue restores a backup. **That start is the only check.** Owner, on checking it again before every invoice: "why? why would it change?" This replaces the owner's decision of 15 October 2026 (A696) that a manager confirms the zone.

**Accepted, and said on the page before the owner answered:**
- A painting page left open overnight while the start of the day changes can save a block that lands on the next morning (run: 06:30 to 07:30, start moved from 06:00 to 08:00).
- If two people change the same special day, the last save decides its name and its dates. A date the other added in between is lost.

**Unchanged:** every check on a block (two real times, in order, on a quarter hour, no overlap); the refusal of hours that clash with a new start that is waiting; the refusal of a date another special day has, this year or later; the
warning about two special days on one date; Closed written on special days when a period is deleted; the last season can't be deleted.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/periods/work/found/` on the owner's Mac: `server.json`, `painters.json`, `calendar.json`, `lists.json`. `server[2]` is the third entry of the first.
Read them with `simplify/show-findings.py <file>`. Lines are as of ba86bbf049. The readers **ran nothing**. The builder opens every place again and says in the pull request what differed.

Where this says "run", it was, with a control: `simplify/periods/probe-start-of-day.test.ts` (goes in `packages/venue-service/src`) and `make-probes.py <checkout>`; `probe-server.log` and `probe-screens.log` hold the output.

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is nothing to fix.
- Never delete the only check on an incoming request.
- The guide (`opening-hours.md`, every language), `docs/design/` and the recorded decisions change with the behaviour.
- #8332 (open) moves buttons on the same pages. Parts 2, 5, 6 and 7 start after it lands.
- The rota and online booking use the same grid and are still being built. Their tests pass unchanged, unless the pull request says why.

## 1. The start of the day, checked once

- Delete `expectedClockRevision` from every save and delete of hours, with `hours.clock_changed`, its words, and the pages' code for it. The season, period and special-day pages stop holding the number. The start-of-day editor keeps its own.
- Delete the difference between a save that changes times and one that changes a name (`server[4]`): `changeKind`, `changed`, `timed`, `datesKey`. `assertWaitingChangeFits` runs on every save.
- This fixes a season that can never be saved once the start changed while it was open (`lists[3]`; read, and two existing tests show each half). It also removes the second reading in the season's delete window (`lists[4]`).
- `server[16]` says nothing else catches a changed start. The run shows the waiting check does, except overnight, as above.

Test: with a start waiting, each of the four kinds of clash is still refused, for a season, a special day and a deleted period.

## 2. Faults on the pages

- **Copy to…** (run, `painters[6]`): copying a date that follows the season copied nothing and emptied the other date. Copy the hours shown, as online booking does. What is copied is stored as the other date's own hours.
- **Closed in Month** (`calendar[5]`; the box's answer run, the drawing read): the month answer carries Year's rule. One closed department is still an empty bar, not a closed day.
- **After midnight** (run, `calendar[6]`): Month and Week use the calendar date. The rota keeps the business date.
- **Holiday named twice** (run, `calendar[4]`): one rule for Year, Month, Week and the day's pop-up, in all five languages. Test its three cases.
- **Small ones:** the **Add period** button from the hours window says Save on a special day too (run, `lists[7]`); no Floor plan column for a department without tables (run, `lists[6]`); **Try again** in a delete window shows that it is reading
  (`lists[2]`); the red message goes when you paint another day, "was removed" goes when you pick another department, and the special day's help mentions press and hold on a tablet (`painters[4]`); "and N more" counts the same lines it shows (`server[10]`).

## 3. One season at a time

- The box takes one season to add or change, or one to delete (`server[1]`). Every check on a season stays. Delete the stand-in names and days.
- The page holds one season, and reads the others from the live list (`lists[0]`). A season deleted elsewhere still says so and can't be saved.
- A new season copies the rows in one read and one write (`server[5]`), before anything is deleted.

## 4. Each thing once, when saving

- A week's seven days are checked once (`server[6]`). A period is read once, and its fields are checked once (`server[8]`). Changing a period sends the whole period; a request that leaves a field out is refused.
- A special day's departments and zones are saved by one piece of code (`server[7]`), and who may be painted is asked in one place for both pages (`server[12]`).
- **Every year** (run, `already-found[13]`): the page sends the day's hours with the change, and `checkRetainedRanges` goes. The refusal keeps its words.
- Collection settings always name their department (`server[9]`). Keep the guest page's reading when none is named.

## 5. Stop mixing in, and lock while saving

Before part 6, because it deletes much of what would have to be shared.

- Lock both grids while a save is out, as online booking does, and delete what kept later strokes apart (`painters[1]`).
- With unsaved changes, the page ignores what others save (`painters[2]`, `painters[3]`). Without them, it takes the new hours whole. Blocks of a deleted period, and hours for a deleted zone, still leave.

Test: two people save different days of one week, and both are kept.

## 6. One painting page

After parts 2 and 5.

- One base for the season and special-day pages (`painters[4]`), as the rota has. Real differences are methods, not flags: a week erases on Closed, a special day stores it; zones on a special day can also be Open; dates can start at different times.
- **Copy to…** is always a window (`painters[8]`). The rota's use of it loses an argument.
- The day is marked, not the block (`painters[7]`). Every check on the box stays.
- One phone day panel for both (`painters[12]`), and one helper that remembers the last answer (`painters[11]`).
- `special-day-painter.ts` is at 1,989 lines of its 2,000. Lower its limit when it shrinks.

## 7. The Calendar

- One way to follow a month or a year, one request for all stations' hours, one event for the Show menu, one frame for Week, one set of weekday headings (`calendar[1]`, `[2]`, `[3]`, `[7]`, `[9]`, `[12]`, `[13]`, `[14]`, `[16]`).
- Month and Week switch to the phone layout at the same width, 600 (`calendar[18]`).
- Old addresses and the list of months go (`calendar[10]`, `calendar[11]`).

## 8. What nobody can open

Last for each file another part changes.

- The grid's old block menu and **Add hours** pop-up (`painters[0]`, about 300 lines). Tests of wanted behaviour move to the hours window.
- `painters[9]`, `[10]`, `[13]`; `calendar[0]`, `[8]`, `[15]`, `[17]`; `lists[1]`, `[5]`, `[8]`, `[11]`; `server[14]`, and `GET /management-api/venue-service/holidays` with what only it uses.
- **Leave** the hidden Online menu field (`lists[13]`): it waits for guests to be able to order.

## 9. One copy of each helper

- `server[0]` runs on every menu check and every order: full tests on the till's menus. `server[11]` for opening hours and period deletes only, `server[13]`, `server[15]`.
- `lists[2]` (one read-then-confirm flow for three delete windows), `lists[9]`, `lists[10]`.

## 10. The time zone repair goes

Three pull requests, in this order. `server[2]`, `server[3]`, `lists[12]`.

- **a. The page and the half-started box.** Delete the page, its two requests, the gate (`zone-repair-serving.ts`), the cut-down server in `boot.ts`, the repaired alert and the words. A missing or unreadable zone refuses the start with
  `venue.time_zone_invalid`, on the page any failed start shows. Failing test first: such a box sells nothing, files nothing and shows that page, with a way to restore a backup; a box with a good zone starts. The start keeps
  one check, of the zone and of every start of the day in it.
- **b. Hours for a clock that can't be read.** Delete the answers for it in the menus, the calendar and the prep stations (`server[3]`), and in reports, slips and mail (`fixed[14]` of [A2824](2027-01-02-a2824-checks-that-never-say-no-design.md)).
- **c. No check before each payment and invoice.** `requireEconomicWrite` asks two things on every path that touches money: whether the box is past the repair page, and whether the saved zone is readable. It reads the zone from the
  database and throws the answer away. Delete it with `TradingAdmission` and `venue.time_zone_not_ready`. An invoice still reads the zone to work out its hour: `readIssueZone` becomes that plain reading, without its refusals.
  Two things to show first, because they were read and not run: nothing that sells is reachable before the start's check has passed (`boot.ts:1866`), and no call relies on `requireEconomicWrite` for anything else, such as its
  place in the order of locks. If either is wrong, stop and say so in the pull request. Every invoice test gives the same date, offset and hash as before.

Mention the change in `conventions-data.md` and `conventions-ui.md`, where they name the repair, and delete the two A696 entries in `docs/backlog/fiscal.md` that describe it.

## Left alone, because the owner was not asked

A new season doesn't copy booking hours or staffing (`server[17]`). The two ways to pick several days (`calendar[19]`).

## Who lands it

Full review for parts 1, 3 and 4, which change what the box accepts, for `server[0]` in part 9, and for all of part 10, which the owner lands: it is about the start of the box, and every payment and invoice. The rest take the light path.
**For the owner before landing:** pictures of Month with closed Mondays, **Copy to…** as a window on a wide screen, and a special day before and after part 6.

## Order

1 first. Then 3 and 4 in one lane; 2, 5 and 6, in that order, in another; 7 in a third. 9 when a lane is free, 8 last. 10 stands apart: any free lane, a, b, then c. Put each merged commit in the watcher's done note: the logic map counts code as simplified from those commits.
