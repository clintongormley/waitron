# A1624 plan: the fresh read (2026-11-29)

A fresh-context reviewer read the plan at 7bc2edd265. Every finding below was applied in 25a389e52d,
as the plan stands now. Saved here at the watcher's request (2026-11-29 10:17).

The plan is close to buildable as one pull request. It needs two real fixes before it is approved: what the box shows while the till is still waiting for its menu read, and how the dark cover under the open panel is positioned. Every measurement I checked against the frame is right, and most of the code it cites is right, with exceptions noted below. Nothing from the turned-down version or the dropped "kept open" case is in it. I edited no file; my scratch scripts are in `/var/folders/pp/c1k7bm0s78zb_0y88ls87qfh0000gq/T/tmp.HL5DGS0PKs` (made with `mktemp -d`, nothing deleted).

## Should this exist?

1. **The need.** The owner lengthened Lunch's hours and still could not see the Lunch menu, because the Bar period was still on and nothing on the till said so (spec §1). The owner's words: "we should always have the dropdown even if there is only one menu" and "we only need the period descriptors in the open dropdown".
   - **What people get:** the menu's name always shows at the top of the menu. One tap shows Now and Next and lets the waiter switch menus.
   - **What stays unavailable:** the next business day's periods, any other reason a menu is missing, anything new on the floor, the closed-zone question (A1626) and the calendar fixes (A1625).
   - **Simplest thing that would do:** the box and its panel, which is what the plan builds.
   - **What it does beyond that, all cheap and justified:** an opt-in width setting on the shared dropdown, an update to the till's 15-second check so a change to only Next still refreshes, and removing the phone sheet's "{department} is closed" line. The watcher's 2026-11-28 00:13 answer says that line stays "until A1624/A1626 replace it".
   - **The real extra cost** is the pictures: 4 screen sizes × 4 states × 2 themes × 2 languages is 64 captures.
2. **True size.** The plan says about 300 product lines, 550 test lines, three to four hours, one pull request. One pull request is believable. The time is optimistic. The work covers:
   - the box in four places (phone sheet, till menu column, Counter, and a standalone box when no menu is on);
   - a cover-positioning method the plan has not worked out;
   - about 12 existing tests to rework;
   - two layout tests in a real browser;
   - the English and Spanish guides and the design-system page;
   - the 64 pictures.

   I would expect four to six hours. The fallback of splitting out the shared piece is sensible.
3. **Who approved it.**
   - The spec's line 3 says "approved by the owner on 2026-11-27, from the mock-ups below", and the watcher's queue entry (`~/waitron-campaign-c/queue.md:49–55`) records queueing it from design session waitron-71.
   - I could not find the owner's own words anywhere outside the spec. The one session log holding the phrase is only a tool reading the spec back.
   - So the approval is the design session's record, not one I could read in the owner's voice.
   - The plan itself is unapproved; its status line says "written 2026-11-29 for the watcher's approval".
4. **Scratch files** went only into the `mktemp -d` folder above.

## Important

**1. The cover's stated reason is false, and how it is positioned is not worked out** (plan step 5).
- The plan says the sheet body's `container-type: size` captures fixed-position elements. It does not.
- What I ran: in the workspace's headless Chromium 159, I put a fixed-position child inside boxes with different styles.
  - Inside `container-type: size` it sat at 0,0 on the screen, the same as with no style at all.
  - The positive controls (`contain: layout`, `transform`, `translate: 0 0`) all moved it to the box's corner, 50,100.
- What actually captures it is the rising sheet's `translate: 0 0` (`packages/ui/src/components/wt-full-screen-panel.ts:41–46`). That rule only applies when reduced motion is not requested, so a fixed cover would land in different places depending on that phone setting.
- The conclusion, "place the cover against the sheet", still stands. But the plan never says how the cover's top edge is found and kept 6 px under the box when:
  - the sheet header above changes (notices, the closed-zone line);
  - the body scrolls (the menu's head is not pinned; `pinned-head` is never set);
  - the box is in the till's menu column or Counter's `.menu-column`.
- This is three placements resting on a method that isn't written down, inside a 40-line estimate. Decide it in the plan: for example, measure the box when the panel opens, place the cover as a sibling of the sheet, and close the panel if the body scrolls.

**2. "No menu on" would show while the menu read is still out.**
- Today the screens draw nothing while the zone's menu has not been read yet. A test protects that: "does not claim the department is closed while its offers are unread" (`till-table-order-screen.test.ts:5805–5811`). The guard is `#gridBody` at `:4414`.
- The plan's "with no orderable menu, it reads 'No menu on'", drawn on its own, would break that unless the not-yet-read case is excluded.
- State it, and keep that test.

## Minor

1. **Nothing makes the 8 px gap under the box.**
   - `popupPlacement` puts the panel's top exactly at the box's bottom (`packages/ui/src/popup-helpers.ts`, `return { top: anchor.bottom, … }`), and the bill box adds no gap.
   - The 8 px figure itself is right. What I ran: `getBoundingClientRect` in Chromium on both frames. Box at 207.4 to 251.4, panel top at 259.4 (8 below), search at 261.4 (10 below), cover top at 257.4 (6 below), handle bottom at 199.4 (8 above the box). The spec's "2 below" is the frame's `top: 2px` inside a block that starts 6 px under the box.
   - The plan should name how the gap is made: a top margin on the panel from outside, or a setting on the shared piece. The room calculation (`wt-row-actions.ts:394`) does not count a margin.
2. **A file-size cap the plan does not mention.** `apps/till/src/widgets/menu-browser.ts` is at 990 lines, and the default cap is 1,000 (`scripts/product-file-size.test.ts:10`). Step 4 edits it. Only the table screen's cap is named.
3. **Step 4 reads as today's behaviour, and today is different.** It says the menu's head "draws a slotted switcher whenever one is slotted (`:893`, `:896–900`)".
   - Today the head is not drawn when there is no menu and no picker.
   - If that is a change, there is a double-box risk. The table screen also draws the menu (for set-menu copies) under "Last orders have ended" (`till-table-order-screen.ts:4415–4416`). A standalone box plus a slotted one would then show two boxes.
   - The plan should say which one draws.
4. **The cover must react only to the menu box's open-and-close signal.**
   - That signal from the shared dropdown bubbles up through the screen (`wt-row-actions.ts:293–295`).
   - The bill box and the bill's ⋮ menu send the same signal (`table-bill-controls.ts:127–135`, `:243–247`).
   - On a till, opening the bill dropdown would otherwise draw the menu cover. Listen on the switcher itself, or have the switcher send its own event.
5. **Tests that should be able to fail but cannot yet.**
   - **Tapping the cover.** The plan's claim that a tap on the cover never reaches a tile is right in Chromium. What I ran: a pop-up panel plus a cover that is removed when the panel reports it has closed. A mouse click and a touch tap on the cover each gave 0 taps on the tile, with the panel closed. A control that removes the cover on finger-down let a touch tap through (1 tap), so the probe can see a failure. But the planned test only checks which element sits under a point. It should tap the cover and assert no dish was added and the panel closed.
   - **The 15-second check.** The test that a change to only Next re-reads the menu should cover both copies, Counter and table (`till-app.ts:6520–6526`, `:6550–6556`). Otherwise deleting either call still passes.
   - **Window resize.** "Stays that width when the window resizes" has no test.
6. **"Después" does not fit the 52 px label column.** At 13 px semibold it measures 55 px wide in the frame's font (Chromium `scrollWidth`; "Now", "Next" and "Ahora" fit). The grid has no gap between columns, so it runs into the value. Use an `auto` column or add a gap.
7. **The box is "the same box as the bill's" but its look gets copied.** The plan restyles it in the switcher, duplicating the bill box's border, corner, background and padding (`table-bill-controls.ts:253–262`). The bill's end padding is 8, the frame's is 10. Share one style, or record why they differ (house rule: build a shared look once).
8. **The width setting (`fit-trigger`) is the simplest way, and it puts the other users of the shared dropdown at no risk** because nothing changes unless it is turned on. Two points:
   - The panel's existing minimum width, `min(12rem, …)` (`wt-row-actions.ts:105`), still applies. With the setting on, it should be zero, or a box narrower than 192 px will not get a matching panel.
   - Making the setting show as an HTML attribute is only needed if a style reads it.
9. **The guide sentence claims too much.** "A menu that is not listed belongs to a period that is not on" is not the only reason: a menu not live in this zone, or a zone with no department, is also missing (`operations.ts:1052–1063`, `:1070`). Narrow it. The Spanish sentence is not written in the plan.
10. **Screen readers.**
    - Opening moves focus to the ticked row (`wt-row-actions.ts:341–346`), so a screen-reader user skips Now and Next. Link the list of menus to the Now/Next block as its description.
    - With no menu on, an empty menu list fails the accessibility checker's rule that a menu must contain items. Leave the list out when there are no rows.
11. **Small points.**
    - 52 and 22 px need written-out token sums (the house rule allows only tokens).
    - The new `serviceMoved` function has the same name as the local variables at `till-app.ts:6520` and `:6550`; the type checker will reject that.
    - Now's end time reads `keepOpen.endsAt`, a field named after the retired Keep open feature. It is correct today (it is just the period's end, `menu-timetable.ts:235–258`), but anyone later removing it as a leftover must move it.
    - The test-change list leaves out `screens/till-table-order-screen.action-panel-layout.test.ts:101` and `:134`, and the `[data-service-closed]` checks in `till-app-menu-timetable.test.ts` and `screens/till-counter-cleanup.layout.test.ts:215`.
12. **A design consequence to tell the watcher.** On a till the cover covers the menu column only. A tap on the order column closes the panel and also lands on whatever is there, such as Pay.

## Checked and correct

- **The plan's corrections to the spec** (no file to read; I opened the code):
  - The 8 px gap (measured above).
  - Menus from a period that already ended are not listed today. The server marks them not orderable (`operations.ts:1088–1093`, `menu-timetable.ts:365–367`), and the till drops them (`menu-filter.ts:126–130`, `:141`).
  - The "Open · until" line is drawn only beside the menu on a till and on Counter, never in the phone sheet (`service-period.ts:15–43`, `till-table-order-screen.ts:3173`).
  - Keep open's till side is already gone: #4594 landed and is in the 11a branch's history.
  - No menu browser is drawn when no menu is on (`:4414–4417`; Counter `:301–312`).
  - There is no `chevron-up` icon anywhere in the code (searched).
  - The table screen is at 7,460 of its 7,500 cap.
- **The server half** (#4637, read only):
  - Next comes from `nextPeriod`, which is null after the last period, null when the clock cannot be read, and null for a zone with no department (`menu-timetable.ts:290–295`, `:301–304`, `:354–361`; `operations.ts:1052–1063`).
  - It reaches the till through the menu read the screens keep (`operations.ts:900`; `till-app.ts:6293`, `:6388`).
  - There are exactly two copies of the 15-second comparison (searched).
- **Test files:** every one the plan names exists, and each cited line says what the plan claims.
