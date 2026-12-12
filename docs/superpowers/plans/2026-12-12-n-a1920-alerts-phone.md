# A1920 cut 9 · Alerts on a phone

Status: cleared by the watcher, 2026-12-12 20:46; normal-weight words, "Problem" starting the grey line and no severity colour go to lane P and the owner before landing.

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
