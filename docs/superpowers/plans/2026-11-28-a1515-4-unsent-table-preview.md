# A1515-4 slice 2a · Quote unsent table dishes

The box can answer what an open table bill would cost if staff sent its saved draft as one round.
The order screen's Courses and Bill views will use this quote in a later PR
([grouping design §§2–2a](../specs/2026-11-24-set-menus-automatic-grouping-design.md),
frames sm-ab 2–3, sm-ac and sm-ad). On 27 November at 20:50 CET the watcher recorded the owner's
answer to where the unsent preview is calculated, “The box (Recommended)”. This is the server part
of [slice 2](2026-11-27-a1515-4-till-set-menus.md#slices). A1621 PRs 1, 2a and 2b supplied the
shared discount calculation and read. The screen, Counter, chosen-item payments and discount
controls have their own slices. Allow about 330 changed product lines and 240 test lines.
Product estimate by file: 160 in `set-menu-draft-preview.ts`, 45 in `order-drafts.ts`
(about 1,640 of its 1,750-line cap), 22 in `till-draft-routes.ts`, 28 in
`working-order-open.ts`, 12 in `working-order-pricing.ts` (about 984 of 1,000),
22 in `set-menu-links.ts` and 40 in the regrouping and discount readers.
Test estimate: 220 in `till-api.set-menu-send.test.ts` and 20 across the till profile inventories.

Reuse Send's read steps and apply its grouping plan in memory. Claude proposed running
`insertTabRound` inside a rolled-back savepoint. That saves code, but runs the bill's writes
on each quote. The 27 November 21:56 watcher note calls for one pricing path for the Counter
and this preview through Send's pricing functions and says “no savepoint write-and-undo”.
[A1515-3 D59](2026-11-24-a1515-3-set-menus-server.md#decisions-for-the-watcher-new-in-pr-3)
also keeps previews read-only.

- [ ] In `apps/server/src/till-api.set-menu-send.test.ts`, use its real table, offer and draft
  helpers for the first failing case. On a bill with no recorded menu copy, publish an eligible
  €20 dish in a €14 menu and attach a €2 extra. Save it, then check the quote shows €16,
  the right menu copy, and the dish's place and extra. Send the same draft as one round.
  Compare the quote's total and grouping with the saved bill, matching the dishes and places
  independently of new row ids. Before Send, check that the quote leaves working lines,
  bill and draft revisions, exactness, saved menu copies, change log and kitchen queue as they
  were. Run this file and see the new case fail on the missing quote.
- [ ] In `till-draft-routes.ts`, add a passive GET at
  `/api/parties/:id/bills/:billId/draft-preview`. Check the session, party zone and open bill
  membership before loading prices, in one read turn using the existing draft GET's lock
  pattern. In `order-drafts.ts`, reuse the stored-line shaping used by Send, including its
  measured-dish and allergy rules, and read only the open draft for that bill. Return bill id
  and revision, draft id and revision (null when absent), grouping and exactness, bill total as
  decimal money, and a projected list keyed by saved line id or draft row id and portion index.
  Each row carries its charge, extras and set-menu assignment. Include the menu rows, their
  published copies and occupied places so the screen can describe any free places. Stable keys
  are for saved rows and draft portions. A new menu's key joins rows within the quote.
  Include held discount deductions so the charges and deductions add up to the total.
- [ ] In `set-menu-draft-preview.ts`, reuse `working-order-open.ts`'s read-side round pricing
  and `expandPortionRows`. Keep `priceOrderLines`'s “added” period and last-orders selection for
  the quote. Add `periodCheck: "quote"` to run last-orders and offer selection while pricing
  through the closed-zone and late-send questions. It records no confirmation, and Send keeps
  the default `"added"` behavior and its PIN handling. Return the existing refusals for unavailable
  offers, `menu_period.not_running` and `menu_period.last_orders`. If extraction is needed for
  the file cap, move the late-send decision to `working-order-late-send.ts`.
  Extract the copy selection from `linkSetMenusFor` for both callers. Use pricing's selected
  source menus and same clock time, retaining copies the bill already records.
  Append the priced portions and extras to the saved grouping lines, reuse
  the frozen-line rules and grouping planner in `set-menu-regroup.ts`, and price the resulting
  rows with the shared held-discount calculation from `bill-discounts-read.ts` and
  `@waitron/adjustments`. Apply the grouping changes in memory. Leave Send's checks and write
  path in place. Update `docs/backlog.md` to show which preview work remains.
- [ ] Extend the quote suite with saved-only parity, a held bill discount that also covers the
  new dishes, and a dessert after lunch where the cutoff must select Lunch's copy. Check that
  the quote through a closed zone and late-send question matches confirmed Send. Add the route
  to the till profile inventories and check a refused zone and wrong party/bill pair. Run the changed files and the existing draft, Send, set-menu period and
  discount-grouping tests with `pnpm --filter @waitron/server exec vitest run <files>`.
  Run the unedited golden huella and inmutabilidad checks. The owner lands after review and green CI.
