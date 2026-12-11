# A1920 cut 4 · Floor plans on a phone

A manager can read one row per set, open it and choose a zone's plan. A viewer can read the same layout details with their existing read-only access. This cut covers Floor plans.

## Current design

- Use the right half of `mockups/2026-12-07-phone-rows/floor-plans-today-vs-rows.png` (owner, 7 Dec 13:54). The owner's 14:02 answer, “2- yes”, puts zone plans one tap behind the set. Both decisions are in [DESIGN.md](../../../DESIGN.md) under List rows. Claude reviewed the cut. In Lane D’s `questions.md` at 11 Dec 00:12, the watcher cleared the Products Tree’s inline expand control and dropped the window drawing.
- Use [Floor plans §3](../specs/2026-11-29-floor-plans-design.md), f1–f2 and f4–f6 (owner, 29 Nov), for the wide grid and set actions. The 7 Dec drawing supersedes f3's phone cards.

## Pieces used

- `wt-data-table` and `wt-data-table-phone-row.ts` draw each set and its expanded zone rows with the same `disclosure` count button as Products Tree. Use stable set and zone keys, `wt-lozenge` for Default in both layouts, and the same pinned `wt-row-actions` menu. The screen keeps its Add set button, empty states and read notices.
- Reuse the existing `layoutPath` addresses and the wide grid’s zone count words. Managers can follow the zone links and viewers read the zone names and counts. Keep period names as text in the phone summary.

## Build and verification

- Start with failing browser cases in `packages/venue-service/src/dashboard/floor-plans-screen.test.ts`. At 390 px check each set’s summary, Default, no visible zone links until expansion, and Dinner’s links and collapse control. Exercise the set menu independently and check a viewer can expand a set to read its zones. Keep wide grid assertions. Check the shared width boundary and department heading focus when switching layouts. Open a set in the themed `floor-plans-screen.a11y.test.ts` phone state.
- In `floor-plans-screen.ts`, replace the cards with a shared table per department. Use the same width measurement in the screen and table. Preserve each department’s wide comparison grid. Translate the periods and zones summary, counts and labels in `strings.ts`. Show Not used for a set with no periods. Leave the layout editor, stored data and service rules outside this cut.
- Run both focused venue-service files before and after the change. Update both table-service guides and run their checks. Capture the opened set at 390 px and the grid at 1440 px, in both languages and themes, as a manager and as a viewer. Send the pictures and the Design rule change line to Lane P and the watcher for the owner’s look decision before landing.

Expected diff is +90–145 product lines and +65–100 test lines, plus the two guide edits. Count removals separately. Cut the old card markup and styling as part of the change.
