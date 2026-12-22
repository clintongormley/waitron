# A2221 · My hours: days and Fix my hours open as links

The last part of [A1844](../specs/2026-12-04-items-open-as-links-design.md) (owner, 4 December 2026, "i agree"). On the Dashboard's **My hours**, Ctrl-, Cmd- or middle-click on a day in Week or Month, or on **Fix my hours**, opens it in a new tab over its list. A plain click opens the same window as today, and Back now closes it.

| Place | Address |
| --- | --- |
| A day row (`hours-view.ts:347`) | `/my-hours/day/<date>` |
| **Fix my hours** in a day (`hours-day-dialog.ts:573`) | `/my-hours/day/<date>/edit/times` |
| **Fix my hours** on a question (`attendance-question-body.ts:121`) | `/my-hours/question/<question>` |

No address names a person. The server answers with the signed-in person's own hours (`management-attendance-api.ts:78-122`), so a copied link shows whoever opens it their own day.

Out of scope: **Check your times** opens a list. **That's right**, **I wasn't working**, **Accept** and **Disagree** are answers.

**Order:** #6802 (customer styles), the Themes **Rename** (#6816) and **Disagree opens** (#6833, step 1 below) landed first. This one deletes A1844.

Throwaway builds on `caccf4b0f2` and `e24c374dd3` were run on 22 December 2026 and removed. Below, **run** means seen in one of them and **read** means only read in the code.

## Reuse search

- `rg "hoursDayAddress|hoursTimesEditor|clearedDayAddress"`: Hours already writes `day/<date>/edit/times`. **Used:** the same words and constants, with `clearedDayAddress` unchanged. **Not used:** `ManagerDayEditor` and Hours' restore code, which choose a person and a request.
- `rg "ItemAddress|DialogEntryHistory|ChildEditorAddress"`: **used:** `ItemAddress` for the day, `DialogEntryHistory` for the question and the edit word, because closing them after a save needs `owns`. **Not used:** `ChildEditorAddress`, which needs the field name and the address word to be the same.
- `rg "itemEditLink|pressLinkOnSpace|leftToBrowser"`: all **used**. `itemEditLink` is **extended** with `data.day` and `data.fix`, which the rows carry today.
- `rg "dayHref"`: `hours-record.ts` takes `dayHref(date)`. **Used:** the same property name.
- `rg "blocksNavigation"`: **used** as on Menus: Back does nothing while a change is sending.
- `rg "day_address_invalid|attendance.not_pending"`: both sentences exist in all five languages. No new words on screen.
- My hours does **not** write its week or month to the address today; it keeps them in memory (`my-hours-panel.ts:120`). This plan leaves that alone.

## Current design

**My hours**, `mockups/2026-12-02-built-twice/hX-dash-my-hours-1440.png`, one-of-each round 13, approved 2 December 2026. Fix my hours is the till's window with its buttons in the footer (DESIGN.md, Current drawings). **Question cards:** `h1c` in `mockups/2026-12-09-check-your-times/`, approved 11 December 2026. No look changes. Run: a day row as a button and as a link gave identical pictures at 1280 and 390 px, in the light theme, enabled and disabled.

## Pieces used

`workforce-hours-view`, `workforce-hours-day-dialog`, `workforce-attendance-questions`, `workforce-attendance-correction-dialog`, `wt-button` with `href` and `data-own-click`, `itemEditLink`, `ItemAddress`, `DialogEntryHistory`, `UrlStateController`, `ListRefusalActions` (already on the page).

## The till does not change

The till draws the same rows, day window and questions. Each shared piece gets one optional property: `dayHref`, `fixHref` or `editHref`. Only the Dashboard sets them; without them the same `<button>` is drawn. Run: all 165 tests in the till's `till-app.hours*` and `till-app.attendance*` files passed unchanged.

## How it behaves

- **New tab on a day** (run): the week holding that day, with the day open. From Month, the new tab shows the week. Any real date opens, as there is no limit on which of your own days you may see; a day with no times says so and still offers Fix my hours.
- **Back, Forward, Close** (run): a click adds one history step. Back closes Fix my hours, then the day, then leaves the page. Before, Back left My hours at once. Forward reopens the day, returning to its week if you had moved on.
- **From a question** (run): Fix my hours opens over **Check your times**. Back and Cancel return there. Another Back leaves the page, as today, because Check your times has no address.
- **Save** (run): returns to the day, or to Check your times, and asks nothing about unsaved changes, also in a tab opened at the address.
- **Back with a half-typed correction** (run): asks once. Keep stays; Discard closes only Fix my hours. `navigationScopes` is not needed: the default asks about any open draft, including the export window's (read).
- **Back while sending** (run): does nothing. A refused save leaves the window and address as they are (read).
- **Windows with no address:** a day opened by Back or Forward closes Check your times and export; a question opened that way closes export. Without this, Check your times and the day are both left open (run) and share the panel's one `day` (read).
- **Disagree** has no address. It stays open while the address names no day or question, so the re-read after a lost reply keeps the typed reason. If Back or Forward names one, Disagree closes and that opens (run).
- **Address changed while a save's outcome is unknown:** the page can open nothing, so it clears the words it cannot open, as Hours does (`#restoreEdit` in `attendance-corrections-screen.ts`). A window already open stays.
- **Bad date** (run): the list with "This link does not name a valid work day."
- **Question already answered** (run): the list with "This question no longer needs an answer." Both use the page's floating red box and clear the address.
- **Fix my hours on a day already waiting for a manager** (run): the day opens and shows the waiting request; the edit word goes.
- **Failed read** (run): the address stays, and Try again opens what it names.
- **Another person signs in** (read): the page starts again and opens their own day at that address.
- **A live update while a question's day loads** (run): if the question is still open, the day is read again and Fix my hours opens. If it was answered elsewhere, Check your times closes and the red box says "This question no longer needs an answer."
- **Known limit** (read): a link to someone else's question also says "This question no longer needs an answer.", even if that person has not answered it. The page holds only the signed-in person's questions, and saying more would reveal another person's.
- **Focus** (run): Close and Back return to the day's row, or the page heading if that day has no row. Closing Fix my hours returns to its button. Today Cancel leaves focus on **Close** instead, because Fix my hours is disabled at that moment.

## Steps

Write each test, see it fail for the stated reason, then change the code. Run from the package named. `my-hours-panel.ts` is at 805 of 1,000 lines on `main` and 999 as built, `dashboard-app.ts` 3,912 of 4,000 on `main` and 3,913 as built, `hours-day-dialog.ts` 634 and `hours-view.ts` 517 of 1,000. Raise nothing.

1. **Disagree opens** (landed first as #6833, so it is not in this pull request; #6833 also makes the page forget a **Fix my hours** day it could not read once another question is answered). On the Dashboard, **Disagree** on a manager's proposal does nothing (run): the server sends proposals with `businessDay: null` (`attendance-reads.ts:149-157`) and `#prompt` stops there (`my-hours-panel.ts:482`). In `my-hours-panel.test.ts`, "uses only a current proposal for acceptance or reasoned disagreement": give the proposal `businessDay: null` and `day: null`. Fails: the window never opens. Fix (read): `#prompt` opens Disagree before that check without reading a day, as the till does (`till-own-time.ts:602`), and `#edit` and `#save` need a day only when there is no proposal. The window shows only a reason, so it needs no day or time zone. Every proposal fixture in this plan's tests uses `null` for both.
2. **Addresses.** `apps/dashboard/src/navigation.test.ts`: "a My hours day, its editor and a question survive a round trip". Fails: `my-hours` has no words of its own. Add them, `ownDayAddress` and `ownQuestionAddress`. Build both with `encodePathSegment`, as the others are.
3. **Shared pieces.** In `packages/workforce/src/hours-ui`, `hours-view.test.ts`, `hours-day-dialog.test.ts` and `attendance-questions.test.ts`: "with an address, it is a link; Ctrl-click is left to the browser; click, Enter and Space send the event once; a click on a disabled one opens nothing; without an address it stays a button". Fail: there is no link. Put `pressLinkOnSpace` on the rows' container and on both **Fix my hours** buttons. Add `text-decoration: none` to `.row`, and give `.row[aria-disabled="true"]` the default cursor that `.row:disabled` has. Test `data.day` and `data.fix` in `item-edit-link.test.ts`. Add the link state to `hours-view.a11y.test.ts`.
4. **Open, close, Back.** `apps/dashboard/src/dashboard-app.attendance.test.ts`, extending its `mount` to answer the week asked for and to take questions and a waiting request: one test for each **run** line above on days, plus "opening My hours from an Hours day opens no day". Fail: the page ignores its address.
   - One function in the panel compares the address with what is open. It runs when the address changes and when the page's own reads end, not on live updates.
   - It leaves **Disagree** alone only while the address names no day or question. Tests: "a lost reply's re-read keeps an open Disagree and its typed reason" and "Forward to a day or question replaces an open Disagree".
   - Test: "Forward to a day closes Check your times and export".
   - Test: "while a save's outcome is unknown, Forward opens nothing and clears the words it cannot open".
   - Set the first week from the address, so a new tab reads hours once.
   - After Try again, open Fix my hours only once the retry has finished; while it runs the page counts as busy and refuses.
   - The panel also runs outside `/my-hours` in its own tests. There it keeps today's direct opening.
5. **Questions.** Same file: open, Back, a new tab, an answered question, a failed read then Try again. Closing Check your times also clears the question. Look the question up by `questionId`, so a proposal's id is refused like an answered question; test that.
6. **Unsaved work.** Same file: Keep, Discard, Back while sending, and Save in a new tab. Close the address only after the correction window has updated, or the leave question appears for work already saved. `blocksNavigation` counts only while that window is open; otherwise the step back after a save is blocked too. Change "Back from My hours protects a dirty own request…" (line 935): Keep now stays at the edit address, Discard lands on the day, and two more Backs reach My schedule. Rename it to match; its remaining checks stay.
7. **Focus.** Same file: the Focus line above, for Close, Cancel and Back.
8. **Documents.** Update My hours in `docs/developers/shared-pieces.md` (348–376), and add `day` and `fix` to `itemEditLink`'s `data` there (278) and in `docs/developers/design-system.md` (480–484). Add one sentence after "Select a day to review it…" under `{#hours}` in each `staff.md`:
   - en: Ctrl-click a day or **Fix my hours** (Cmd-click on a Mac) to open it in a new tab.
   - es: Para abrir un día o **Corregir mis horas** en otra pestaña, mantén pulsada la tecla Ctrl (Cmd en Mac) al hacer clic.
   - ca: Fes Ctrl-clic a un dia o a **Corregeix les meves hores** (Cmd-clic en un Mac) per obrir-lo en una pestanya nova.
   - ca-ES-valencia: Fes Ctrl-clic en un dia o en **Corregix les meues hores** (Cmd-clic en un Mac) per a obrir-lo en una pestanya nova.
   - gl: Preme Ctrl e fai clic nun día ou en **Corrixe as miñas horas** (Cmd e un clic nun Mac) para abrilo noutra lapela.
9. **Close A1844.** Delete its section in `docs/backlog/dashboard.md` and its entry in `docs/backlog.md`; no count names it. In `.claude/rules/ui.md:64-66`, drop the link to the backlog and keep the spec. The other citations (DESIGN.md, `design-decisions.md`, test names) do not point at the entry, and the decisions are in the spec, so nothing moves.

Then run `dashboard-app.attendance.test.ts`, `navigation.test.ts`, `my-hours-panel*`, `item-edit-link.test.ts`, the workforce `src/hours-ui` tests, the till's `till-app.hours*` and `till-app.attendance*`, `guide-content.test.ts` from `apps/server`, `scripts/product-file-size.test.ts` and `scripts/claude-md-pointers.test.ts` from the root, and typecheck `ui`, `workforce`, `dashboard` and `till`.

Description line:

- `Design rule change: on the Dashboard's My hours, each day and each Fix my hours is a link with the same look. A new tab shows the week with that day, or Check your times, open under it. Back closes Fix my hours, then the day. A link that names no real day, or a question already answered, shows the page's floating red box. The till is unchanged.`

**Lane P reads pictures: yes.** Before and after, 1280 and 390 px, light and dark: the week, a day, Check your times, and a new tab at a Fix my hours address. After only: the red box for a bad date and for an answered question.

## Land-check

One pull request. Disagree landed first as #6833, so its lines are not counted here. The watcher accepted 320 product lines and about 800 test lines on 22 December 2026.

Land-check:
product: 230-330
tests: 420-830
files:
- .claude/rules/ui.md
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.attendance.test.ts
- apps/dashboard/src/navigation.ts
- apps/dashboard/src/navigation.test.ts
- apps/dashboard/src/widgets/my-hours-panel.ts
- apps/dashboard/src/widgets/my-hours-panel*.test.ts
- packages/ui/src/item-edit-link.ts
- packages/ui/src/item-edit-link.test.ts
- packages/workforce/src/hours-ui/attendance-question-body.ts
- packages/workforce/src/hours-ui/attendance-questions.ts
- packages/workforce/src/hours-ui/attendance-questions*.test.ts
- packages/workforce/src/hours-ui/hours-day-dialog.ts
- packages/workforce/src/hours-ui/hours-day-dialog*.test.ts
- packages/workforce/src/hours-ui/hours-view.ts
- packages/workforce/src/hours-ui/hours-view*.test.ts
- packages/workforce/test/link-helpers.ts
- apps/server/src/guide/*/staff.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/backlog.md
- docs/backlog/dashboard.md
- docs/superpowers/plans/2026-12-22-a2221-my-hours-links.md
