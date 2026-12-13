# A1920 cut 9 · Alerts on a phone

Status: cleared by the watcher, 2026-12-12 20:46; normal-weight words, "Problem" starting the grey line and no severity colour go to lane P and the owner before landing.

**Superseded in part, 13 Dec:** the change below ("the Alerts page uses the bell's row") replaces this page's row (including "no severity colour"), the `belowPhoneRow` option, the first `Design rule change:` line, and "nothing changes" at wide widths (the wide table gains Go to Diagnostics). The change's "What moves" step 2 is as planned except that `#phoneRow` stays, now returning the shared row, and Handled still labels its line with `phoneRowLabelled`.

**Outcome:** on a phone, a manager can read every alert: its words use the full width of the list, and its buttons sit under them. Today the words are squeezed into a strip about 50 px wide and broken inside words, in every language (lane P, 12 Dec 10:24). Where the list is wider than 48 rem (768 px) nothing changes.

**It reaches small laptops too.** The switch follows the list's own width, as on every other list. With the side menu open, a 1024 px window leaves the list 692 px wide, so it shows rows as well; by arithmetic that holds up to a window of about 1,100 px. There the Since column is out of view today, and in rows it shows.

A fresh reader built a trial of this page on 12 Dec and said "build with changes"; the changes are in. The trial's code and its before and after pictures stay in lane N's working folder. The longest English alert went from 1,374 px tall to 237 px.

**One pull request, about 3 hours.** Alerts has two lists, Open and Handled. Print agents, Print queue and Modules follow in their own cut, because the watcher put Alerts ahead of them.

| Size in lines | Product, from the trial | Tests, estimated |
| --- | --- | --- |
| Cut 9 (built: +102/−39 and +624/−299) | about +90/−35 | about +150/−170 |

Part of "5 onward" in `docs/superpowers/plans/2026-12-07-d-a1920-phone-list-rows.md`. This page goes into the PR as `docs/superpowers/plans/2026-12-12-n-a1920-alerts-phone.md`.

## Current design
- DESIGN.md, **List rows**: one row per item, muted details under it. Owner, 7 Dec 13:54: "Yes, every list (Recommended)".
- The Alerts page has no approved drawing. Search: `git grep -i alerts -- docs/superpowers/specs DESIGN.md` and the mockups folder; they mention the page but do not draw it. So the page as built is its design, and the **Alerts bell**, which already draws the same alerts in a phone-wide panel, is the model for the row.

## What each row shows

| List | First | Details, one grey line joined by ` · ` | Under that |
| --- | --- | --- | --- |
| Open | the alert's words, full width | `Problem` · `Box` · `Bar 1` (where it came from, when there is one) · `Yesterday 08:20` | today's buttons, `Mark handled` and `Go to …`, side by side, wrapping when they do not fit |
| Handled | the same | `Problem` · `Box` · `Bar 1` · `Handled: Today 13:00 by Marta` | |

- These are today's strings and values. No new words.
- The order is the bell's: how serious, area, time. The bell leaves out where the alert came from; the page shows it today, so it stays, unless it is the same word as the area ("Tax filing · Tax filing" in English; the Spanish words differ, so both show).
- **Three choices for lane P and the owner to judge:**
  1. The words are in normal weight, not bold. An alert has no name, and its words can be ten lines long. The bell does the same. The trial tried bold: long alerts become a solid block and compete with the buttons.
  2. "Problem" starts the details line and does not sit at the end of the first line, where it would narrow the words again.
  3. There is no colour for how serious an alert is. The bell has a red, amber or teal edge; the Alerts page has only the word today, at every width, and keeps it. In the row that word is small and grey. If colour is wanted, the dashboard's shared status dot before the word is the way, at both widths.
- "filing case" inside the words stays a link. An alert with no wording still shows its code, at the start of the details.
- **What a phone loses:** Customise columns, as on every phone list. These lists cannot be sorted at any width, and the Area filter stays in Filters.

## Pieces used
- The row: `wt-data-table`'s `phoneRow`, with `phoneRowJoined` and `phoneRowLabelled` (`packages/ui/src/components/wt-data-table-phone-row.ts`).
- The words, times, areas and buttons: `renderAlertMessage`, `severityLabel`, `areaLabel`, `sourceLabel`, `formatAlertTime`, `goToLabel` (`apps/dashboard/src/widgets/alert-format.ts`) and the two `wt-button`s the column draws today.
- **One new option in the shared table.** A phone row keeps its pinned end column beside the words. That is right for a 44 px ⋮, but these are one or two buttons with words, up to 160 px wide, and they cause half the squeeze. `belowPhoneRow: true` on a column pinned to the end draws its cell under the details instead. Search: `rg 'pinned: "end"'` on the screens with a phone row; each of the others is a ⋮ or › column, so none has needed this. It works in flat tables only: in a table with expandable rows the trial's buttons disappeared, so the option's comment and `design-system.md` say so. Simply not pinning the column was tried, and it changed the wide table.
- Not chosen: moving the buttons into a ⋮ menu. It would hide the one thing to do about an alert behind an extra tap, and would not match the bell.

## Build
1. `wt-data-table-phone-row.ts`: the option is declared there, in a small interface that `DataTableColumn` extends, because `wt-data-table.ts` is within two lines of its 3,500-line limit. `phoneRowColumns` draws such a column's cell in a wrapping line under the details, and leaves it out of the pinned columns. An alert with no buttons, because the person may not open its page, leaves no empty space there.
2. `alerts-screen.ts`: add `phoneRow` to both lists; mark the buttons column. The button styles may wrap at every width. A time in the details never splits ("Hoy" / "11:40" did at 320 px in Spanish).
3. Remove the styles that only served the narrow table: hyphenation, and the width sums that left room for the Area, Since and Actions columns. The wide table keeps its own.
4. `design-system.md` and `shared-pieces.md`: one line for the option. A pointer in the 7 Dec plan.

No guide text describes these columns (`apps/server/src/guide/*/fiscal-filing.md` names only the tabs and the link).

## Tests (each starts red)
- The shared table's phone-row cases (in `wt-data-table.*.test.ts`): a pinned column with the option draws under the details, works when pressed, and is back at the end of the row in the wide table; a pinned column without it stays beside.
- `alerts-screen.test.ts`, "the open alerts at phone width" is rewritten for the new row, at least as strict:
  - "keeps every open alert's action button on screen and uncovered" (320 px) and "keeps both of the held-payments alert's buttons…" (390 px), English and Spanish: the same checks, and now nothing scrolls sideways where they required it to.
  - The Since, "Yesterday" and Area cases become one: the time stays whole and no word is broken in the details line, also with larger text. Where an alert came from may wrap between words.
  - "keeps long Catalan alert words inside…" becomes: the words use the row's full width and no word is broken.
  - "shows both capture figures…" at 390 px: its text checks stay, its position checks read the new row.
- New: the Handled row says who and when; a source equal to the area is not repeated; the link in the words works.
- `dashboard-app.alerts-text.test.ts`, "shows the whole alert and its area without panning" (six cases, 390 to 1024 px): the same promise, read from the new row.
- Five cases that read the wide table's cells (`alerts-screen.test.ts` :155 for two languages, :275, Open in :329, :666) are given a 1280 px page, checks unchanged.
- In the trial 25 of the 68 cases in the two Alerts files and the file above failed: those five and 20 to rewrite. A phone case for Handled opens its tab first, because a hidden list is not measured.
- A11y: both lists at 390 and 1280 px, both themes.
- Every changed width or check goes under "Changed test checks" in the PR.

## Pictures, rules written first
Before and after at 390 and 1440 px, English and Spanish, light and dark, both lists, plus Catalan Open at 390 px, with the two clock alerts lane P saw, an alert with both buttons, one with a filing case link and one from a named device:
- P1 nothing scrolls sideways at 390 or 320. P2 words, details and buttons start 29 px from the left, as on Users. P3 no word is broken unless it is longer than the line. P4 no line starts with a dot. P5 1440 px identical to main. P6 at 769 px, the narrowest wide table, nothing is covered. Also Open at 1024 px with the side menu. All six passed in the trial; 1440 and 769 px had no pixel different.

They go to lane P, then the owner.

`Design rule change:` List rows: Alerts joins the lists that use phone rows. New line: "Alerts on a phone: the alert's words in normal weight, then one grey line joined by ' · ': the alert's code if it has no wording, how serious, area, where it came from (left out when it is the area's own name) and when, or on Handled 'Handled:' with when and by whom. Then its buttons, side by side where they fit. The order is the bell's, which does not show where an alert came from." "At the end" for a status in List rows gains "(Alerts: first in the details, after the code of an alert with no wording)".

---

## A1920 cut 9, change to the plan: the Alerts page uses the bell's row

**Why.** The owner, 13 Dec 14:06 (relayed by the watcher): "Use the bell's row (Recommended)":
each alert on the Alerts page uses the bell's own row, coloured edge included, so there is one piece
for both. Plus "reuse reuse reuse" and lane rule 6. This replaces the row in `plan-cut9.md`
("What each row shows" and the `belowPhoneRow` option). Branch `feat/n-a1920-alerts-phone`, PR #5898,
worktree `~/workspace/worktrees/waitron-feat-n-a1920-alerts-phone`, head 26f365d824.

### Reuse search

| Search | Found | Used? |
| --- | --- | --- |
| `rg -l -i 'alerts?-bell\|AlertsBell\|wt-alert' apps packages` | `apps/dashboard/src/widgets/alerts-bell.ts`, `#item()` (lines 216-268): the bell's row. It is **markup inside the bell**, not a piece of its own: an `<li data-severity>` with a 4 px left edge (red `--wt-color-danger`, amber `--wt-color-warning`, teal `--wt-color-primary`), the words, the code where there is no wording, one grey line (how serious · area · time), then up to three small buttons, one under another. Its styles are the bell's `li`, `li[data-severity=…]`, `li a` and `.meta` rules. As built since #368 (15 Sep 2026). | **Moved out** into a shared piece, then used by both. |
| `rg -n 'renderAlertMessage\|alertMessage\(\|severityLabel\(' apps packages` | Alert words are drawn by the bell, the Alerts page, Box status (`box-status-alerts.ts`, inside a part's row), the alert pop-up (`alert-toast.ts`), Backups and the stream panel (one sentence each). Only the bell and the Alerts page draw an alert as a row. | Box status, pop-up, Backups: not rows, not changed. |
| `rg -l 'listAlerts\|alertMessage\|AlertView' apps/till/src apps/server/src packages` | Nothing but the wording table in `packages/dashboard-kit`. The till's staff notices (`notice-strip.ts`) are a different thing (staff notices, not alerts). | Not used. |
| `rg -n 'data-severity\|border-inline-start: var\(--wt-space-1\)'` | The 4 px edge is drawn by many unrelated notices (warning boxes, `wt-banner`, `wt-form-error-summary`); none draws an alert. | Not used. |
| How a dashboard piece keeps its look inside a `wt-data-table` cell | `apps/dashboard/src/widgets/status-dot.ts`: a small element that "carries its own styles, so it keeps its look inside a `wt-data-table` cell". A plain template plus a styles constant (as `emptyReadMessage`) does not work there: the cell is drawn inside the table's own shadow root, which the page's styles reach only through `::part`, and `::part` cannot select by severity. | **Pattern followed.** |
| `wt-row-actions` closing the bell when a button is pressed | `wt-row-actions.ts:589-596` reads `data-keep-open` along the click's whole path, "including a slotted element's shadow root" (test at `wt-row-actions.test.ts:2979`). | The bell's Mark handled keeps the bell open from inside the new element. |
| Who listens to the bell's events | `dashboard-app.ts:2750-2756` listens for `wt-alert-handle` on the bell element only, and `wt-alert-go-to` on the bell and four screens. | Events keep their names; a Mark handled from the page cannot reach the app's bell listener. |

### Current design

- **Alerts page:** no approved drawing (DESIGN.md on main 229c576ca6, "Screens with no approved
  drawing", lists any screen with no entry; Alerts and the bell have none). The owner's 13 Dec 14:06
  answer makes **the bell's row** the design for each alert on the page.
- **The bell's row:** no drawing; as built on main since #368 (15 Sep 2026). Chosen by the owner,
  13 Dec 14:06, from lane K's `bell-ca-ES-light-390.png` (`~/waitron-campaign-k/receipts/c125-4a-kitchen-alerts/retakes-final/`).
- **List rows** (DESIGN.md): every dashboard list one row per item on a phone, through
  `wt-data-table`'s `phoneRow`. Owner, 7 Dec 2026.
- **Set aside:** cut 9's own row (words, grey line with where it came from, buttons side by side, no
  colour), passed by lane P on 12 Dec 23:15 and replaced by the owner's 13 Dec answer.

### Pieces used

| On the screen | Piece |
| --- | --- |
| Each alert (bell and page) | **New:** `dashboard-alert-row`, `apps/dashboard/src/widgets/alert-row.ts`, the bell's `#item()` and its styles moved as they are. Why new: nothing shared draws an alert row today; the bell's is inline, and lane rule 6 says move it, never copy it. It lives in `apps/dashboard`, not `packages/ui`, because both users are in the dashboard and it needs the dashboard's `AlertView`, wording and `alert-format.ts`. |
| Words, filing-case link, times, area, how serious, button labels | `renderAlertMessage`, `filingCaseLink`, `formatAlertTime`, `areaLabel`, `severityLabel`, `goToLabel`, `wholeTimesStyles` (`apps/dashboard/src/widgets/alert-format.ts`), `itemEditLink` (`packages/ui/src/item-edit-link.ts`), as the bell uses them now |
| Buttons | `wt-button` size `sm`, secondary, as in the bell |
| The list, search, Area filter, tabs | `wt-data-table` with `phoneRow` returning the row as its title; `wt-tabs` |

**The new element.** Inputs: the alert, the open filing-case ids, `canOpen`, `busy`, and an optional
`handled` line. It draws exactly the bell's row. It sends `wt-alert-handle` and `wt-alert-go-to`, the
events the bell sends today, so the bell's parent is unchanged; the bell still closes on Go to. Its
Mark handled always carries `data-keep-open`, which does nothing outside a menu.

### What moves

1. `alerts-bell.ts`: `#item()`, the `li[data-severity]`, `li a` and `.meta` styles and the button
   handlers move into `alert-row.ts`. The bell keeps its `<ul>`, each `<li>` now holding one
   `<dashboard-alert-row>`, and closes itself when a Go to bubbles past.
2. `alerts-screen.ts`: both lists' phone rows become the new element. Out: `#alertCell`'s phone path,
   `#phoneRow`, `phoneRowJoined`/`phoneRowLabelled` use, and the phone-only styles. The page listens
   for `wt-alert-handle` and runs its own `#handle` (busy key and the error line stay the page's).
3. **`belowPhoneRow` comes out of the shared table** (`wt-data-table-phone-row.ts`,
   `wt-data-table.ts`, its 101 test lines, its lines in `design-system.md` and `shared-pieces.md`):
   the buttons are inside the alert row now. With question 1 answered B nothing replaces it. With A,
   the pinned buttons column must still leave the phone row, so a smaller option takes its place
   ("leave this pinned column out on a phone"; no drawing under the details).
4. `shared-pieces.md`: a line for `dashboard-alert-row`. `design-system.md`: the `belowPhoneRow`
   lines go. The PR's plan page gains this delta.

### What the page loses from the cut-9 phone row

- **Buttons side by side.** The bell puts each button on its own line, so a row with two buttons is
  about 40 px taller.
- **Where it came from** ("Bar 1", "Payment check", "Dashboard"): the bell's row does not show it.
  See question 2.
- **Its left edge.** Cut 9's words start 29 px from the screen edge, as on Users. In the row the
  coloured edge starts there and the words about 12 px further in (the bell's 4 px edge plus 8 px
  padding). Lane P judges it from the pictures.
- **Code first.** An alert with no wording shows its code on its own grey line above the details,
  as in the bell, not at the start of the details.

**What it gains:** the red, amber or teal edge; "Go to Diagnostics" on a backup-copy alert for a
person who may open Diagnostics (the bell has it, the page never did).

**What stays:** the words in normal weight, the grey line's order (how serious · area · time),
the Handled line ("Handled: Today 13:00 by Marta", as the row's optional line), search, the Area
filter, both tabs. A phone already had no Customise columns.

### Questions for the watcher

1. **Does "wherever the page shows rows" include the wide table?** The owner saw only rows
   (390 px, and 1024 px with the side menu open, where the list is under 768 px wide and draws rows);
   no wide picture.
   - **A. Rows only where the list draws rows (768 px or narrower).** Wide keeps today's table
     (Alert, Area, Since, buttons; Customise columns). The alert is still drawn two ways, and colour
     shows on narrow lists only, which lane P advised against on 12 Dec ("not to phones alone").
   - **B. The row at every width (Recommended).** The wide table becomes one column of alert rows;
     Area and Since stay as hidden columns so search and the Area filter still work. One piece
     everywhere, colour at every width, and the least code (no table option at all). Loses at wide:
     the Area, Since and Handled columns (now in the grey line) and Customise columns. It is a look
     change at 1440 px the owner has not seen, so its pictures go to the owner beside today's.
2. **Where it came from.** (a, Recommended) the shared row shows it after the area when it differs,
   so the bell gains it too: the page has named the device since #1164 (4 Oct), and with B it would
   otherwise vanish at every width. (b) drop it from the row; search still finds it.

### Changed test checks (old line at 26f365d824 → new)

Files: S `alerts-screen.test.ts`, T `dashboard-app.alerts-text.test.ts`, A `alerts-screen.a11y.test.ts`,
B `alerts-bell.test.ts`, D `wt-data-table.test.ts`, R new `alert-row.test.ts`.

- **R, new, each red first:** edge colour per severity (3 cases, read from the computed colour);
  words, code line, grey line, Handled line; Mark handled sends `wt-alert-handle` with the incident
  and shows loading when busy; Go to and Go to Diagnostics send `wt-alert-go-to`; no buttons when
  none apply leaves no space; filing-case link opens; with question 2a, the source and its "not when
  it is the area's own name" case (moved from S:984).
- **B, every assertion unchanged.** The helpers `q`/`qa` (B:80-81) and the ten `li` text reads look
  one level deeper, into the row's own shadow root. Same for the bell reads in
  `dashboard-app.test.ts` (about 15 lines, 9083-9575), `dashboard-app.unsaved-changes.test.ts:1293`
  and T:114: one shared helper, same checks. `alerts-bell.a11y.test.ts` unchanged.
- **D:** the `belowPhoneRow` cases (all 101 added lines) go with the option. With A, two cases take
  their place: the marked column is absent on a phone, present and pinned at wide.
- **S, phone cases, same promises read from the new row:** S:846 (whole row, normal weight, no
  broken word); S:873 and S:932 (grey line exact, time whole, at 320 px in Spanish); S:958 (Handled
  line); S:999 (no space without buttons); S:1010 (link, both tabs); S:1067 and S:1082 (every button
  on screen, uncovered, nothing scrolls sideways). **S:1092 ("puts the second button under the
  first when both do not fit") becomes "each button on its own line, each label on one line"**, the
  bell's rule. S:984 moves to R (2a) or is deleted (2b).
- **S, new:** the row's edge is red, amber or teal on the page (one case per tab).
- **S, wide cases.** With A: unchanged. With B: S:203 ("every word of the Area and Since columns
  whole") becomes the same words whole in the grey line at 1280 px; S:363 (device named) reads the
  row; S:418 (column chooser) becomes "no Customise columns, Area filter still offered"; S:1110
  ("heads the wide table's buttons with words") is deleted, as there is no buttons heading; S:722
  (Mark handled in view at 1280) reads the row; S:166 (780/948 px) reads the row; S:240, S:768 read
  the row's text.
- **S:1127** (capture figures, 390 and 1280 px): text checks unchanged; positions read the row.
- **T:76** (six widths, 390-1024): same box limits, read from the row; still "draws rows and does
  not scroll sideways"; with B the 900 and 1024 px cases read rows too.
- **A:63, A:76:** unchanged cases; with B both widths draw rows.

### Size

| | Product and docs | Tests | Hours |
| --- | --- | --- | --- |
| This delta on top of 26f365d824, B | about +200/−270 | about +350/−450 | about 4 |
| This delta on top of 26f365d824, A | about +210/−250 | about +300/−380 | about 4.5 |

The shared table ends untouched by the PR with B; with A it gains about 10 product and 40 test lines
over main instead of cut 9's 26 and 101.

### Pictures to take (before = 26f365d824, after = the new head)

- Open and Handled at **390 px**, light and dark, English and Spanish, with lane P's eight alerts
  (both clock alerts, refund from Bar 1, held payments, rejected invoice, filing case link, the long
  AEAT answer, the check with no button).
- Open at **320 px** Spanish, and **390 px** Catalan.
- The **768/769 px** list edge where rows change (Open, English), and **1024 px with the side menu
  open**.
- **1440 px**, both lists, light and dark, English and Spanish: with B the new look beside today's
  table; with A pixel-identical to main.
- **The bell at 390 px**, English light and Catalan light, before and after: must be
  pixel-identical (proves the bell did not change), except the source word if question 2 is a.

Rules written first: P1 nothing scrolls sideways at 390 or 320; P2 the page's row and the bell's
row measure the same (edge width, padding, text sizes, button gap); P3 no word broken unless longer
than the line; P4 no line starts with a dot; P5 bell unchanged; P6 edge colour matches the word
(Problem red, Warning amber, notice teal).

`Design rule change:` replaces cut 9's lines: "Alerts: the Alerts page and the bell draw each alert
with one shared row (`dashboard-alert-row`): a red, amber or teal edge for how serious, the words in
normal weight, one grey line of how serious, area and time, then its buttons one under another."
With A, add "on the Alerts page, where the list draws rows"; with B, "at every width".

### Answers (watcher, 13 Dec 16:04)

1. **A.** The bell's row where the page shows rows (768 px or narrower, and 1024 px with the side menu open); the wide table stays. So `belowPhoneRow` gives way to the smaller `hiddenOnPhone`.
2. **Yes.** The shared row shows where the alert came from after the area, in the bell too.

`Design rule change:` as settled: "Alerts: on the Alerts page, where the list draws rows, and in the
bell, each alert is one shared row (`dashboard-alert-row`): a red, amber or teal edge for how serious,
the words in normal weight, one grey line of how serious, area, where it came from (left out when it
names the area again) and time, then its buttons one under another."

**As built, beyond the pictures list above:** the wide table also offers Go to Diagnostics on a
backup-copy alert, by the same rule as the row. The 1440 px pictures at ad6c1721c4 matched main pixel
for pixel; Go to Diagnostics was added after them. The bell keeps the time whole on one line, as the page always has, so at 320-326 px in
Spanish a date and its time move to the next line together.
