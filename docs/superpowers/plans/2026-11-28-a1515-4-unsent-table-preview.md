# A1515-4 slice 2a · Quote unsent table dishes

The box can answer what an open table bill would cost if staff sent its saved draft as one round.
The order screen's Courses and Bill views will use this quote in a later PR
([grouping design §§2–2a](../specs/2026-11-24-set-menus-automatic-grouping-design.md),
frames sm-ab 2–3, sm-ac and sm-ad). On 27 November at 20:50 CET the watcher recorded the owner's
answer to where the unsent preview is calculated, “The box (Recommended)”. This is the server part
of [slice 2](2026-11-27-a1515-4-till-set-menus.md#slices). A1621 PRs 1, 2a and 2b supplied the
shared discount calculation and read. The screen, Counter, chosen-item payments and discount
controls have their own slices. Allow about 280 added or changed product lines and 210 test lines.

- [ ] In `apps/server/src/till-api.set-menu-send.test.ts`, use its real table, offer and draft
  helpers for the first failing case. Save a draft that completes a set menu and has a paid
  extra. Read the quote, check the menu and each draft portion's price and place, then Send.
  Compare the quote's total and grouping with the saved bill, matching the dishes and places
  independently of new row ids. Before Send, check that the quote leaves working lines,
  draft revision, saved menu copies and the kitchen queue as they were. Run this file and see the
  new case fail on the missing quote.
- [ ] In `till-draft-routes.ts`, add a passive GET at
  `/api/parties/:id/bills/:billId/draft-preview`. Check the session, party zone and open bill
  membership before loading prices, in one read turn using the existing draft GET's lock
  pattern. In `order-drafts.ts`, reuse the stored-line shaping used by Send, including its
  measured-dish and allergy rules, and read only the open draft for that bill. Return bill id
  and revision, draft id and revision (null when absent), grouping and exactness, bill total as
  decimal money, and each draft portion's charge and place keyed to the saved draft row.
- [ ] In `set-menu-draft-preview.ts`, reuse `working-order-open.ts`'s read-side round pricing
  and `expandPortionRows`. Share the period, last-orders and offer selection from
  `working-order-pricing.ts`, with any closure or late-send confirmation handled by actual Send.
  Use the same pricing time for `set-menu-links.ts`'s read-side copy selection, retaining copies
  already on the bill. Append the priced portions and extras to the saved grouping lines, reuse
  the frozen-line rules and grouping planner in `set-menu-regroup.ts`, and price the resulting
  rows with the shared held-discount calculation from `bill-discounts-read.ts` and
  `@waitron/adjustments`. Apply the grouping changes in memory. Leave Send's checks and write
  path in place. Update `docs/backlog.md` to show which preview work remains.
- [ ] Extend the quote suite with saved-only parity, a held bill discount that also covers the
  new dishes, and a closed zone with a last-orders cutoff. Check that Send still asks at the
  cutoff. Add the route to the till profile inventories and check a refused zone and wrong
  party/bill pair. Run the changed files and the existing draft, Send, set-menu period and
  discount-grouping tests with `pnpm --filter @waitron/server exec vitest run <files>`.
  Run the unedited golden huella and inmutabilidad checks. The owner lands after review and green CI.
