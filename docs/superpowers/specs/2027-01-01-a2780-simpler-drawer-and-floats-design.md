# A2780: a simpler cash drawer and waiter's float, and six faults

2027-01-01. The owner reviewed the cash drawer and waiters' floats on the logic map the same day, and answered **"Do it"** to ten suggestions there and
"yes" in chat to the other two.

In this document a **float** is the purse of change a waiter takes from a drawer, carries, and hands back with the guests' cash. It is never the change left in a
drawer after a close: the owner first read it that way.

## What was decided

1. Count again is there until Finish, for a drawer and for a float. **This replaces "may recount once"** (A1325, 6 November). A drawer's first and last counts still show in Sales.
2. A float is counted and finished at the same till. At another till, the waiter counts again there, and the cash goes into that drawer. The owner:
   "it makes more sense for each action to happen on the till in question". This replaces the watcher's 28 November rule that only the first drawer can finish it.
3. Anybody at a till with a drawer can settle a float that somebody else left open.
4. The **Open cash drawers** permission (`cash.drawer`) goes, with the manager's PIN. **This replaces "Closing needs `cash.drawer`"** (A1325). The device's profile still decides
   which tills open a drawer. The owner was told what is lost, a way to stop one person opening the drawer without a sale, and that no Dashboard page lists openings.
5. An unclosed drawer is put in Alerts when the business day ends, not an hour after the last department closes.
6. Cash in or out waits until the box's time is confirmed, as payments and floats do. Closing a drawer does not wait.

Unchanged: the count is blind; each drawer closes on its own; a finished close never changes; printing never opens a drawer; **Cash from** on refunds.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/drawer/` on the owner's Mac: `work/found/box.json` and `work/found/screens.json`, one array each. `box[2]` below is the third entry
of the first. Lines are as of 1ade6196ec. The two readers **ran nothing**. The builder opens every place again and says in the pull request what differed.

Where this says "run", it was, in `probe-drawer.test.ts` or `probe-drawer-2.test.ts` (copy into `apps/server/src`).

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is nothing to fix.
- Never delete the only check on an incoming request.
- User guides change with the behaviour, in every language. So do `docs/developers/conventions-ui.md`, `docs/design/till-staff.md` and the two A1325 and A240 decisions.

## 1. The drawer history no longer stops the tills

`listDrawerCloses` (`drawer-close-report.ts`) starts from every count ever made and filters by date last. It runs inside `withTransaction`, which holds the one lock every sale needs.
Run on the real code, one drawer and 300 entries a day: 154 ms at 30 days, 850 ms at 60. A hand-written copy of the query took 18 seconds for a year with two drawers, in `node:26-slim`.

- Start from the finished closes of the chosen days, and from counts with no finish, which can only be after a drawer's last one.
- Add an index on `drawer_entries.first_count_id`. **The index alone only took 850 ms to 402 ms**, so it is not enough.
- `waiterFloatSummary` reads all of `bill_payments` and `drawer_entries` to find one float's. Index `waiter_float_id` on both. The owner: "Surely we only need to go back to the last
  reconciliation". A float's rows begin when it is taken, so the index gives exactly those.
- Show in the pull request the time at 30, 60 and 120 days: it must not grow with the days that were not asked for. Measure on the box image's SQLite.

**All schema changes of parts 1, 3, 4 and 6 go in this pull request or one beside it, for one reset of the test venues.** Share A2774's or A2775's reset if it has not landed.

## 2. Two small faults

- **A card payment stops a close** (run). `finishDrawerClose` compares `confirmSequence` with the newest entry of any kind, and a card payment is an entry. Compare with the newest entry
  that is not a card payment: another till's count must still be noticed. When cash did move, the till says so, shows the new amount for the bank, and **keeps the amount typed**. Today
  `#showCount` puts the last close's amount back, and a second press saves that.
- **"Assign a till to this drawer to close it"** shows for a drawer whose till gets it from its profile (`box[1]`, read only). Use `assignedDrawers`, as the alert does.

## 3. One way to count

**The drawer.** One request saves a count, first or later. It adds a `count` row if none is open, otherwise a `recount` row.

- Gone: `drawer.recount_unavailable`, the separate `/recount` request, and the till's `stale`, `recount_hint` and `stale_recount`.
- A count whose screen opened before the last finish is still refused. One whose screen opened before another person's count is saved as a count again. Today it is dropped, and the
  second person sees "You counted" with the first person's figure (run).
- The same count sent twice, with the same amount and the same `startSequence`, gives the same answer.
- **Count again** always shows in step 2. So a count that matched in the afternoon can be done again in the evening (run: refused today).
- If more cash has gone out than was counted, nothing can be left: the screen says that the amount exceeds the cash available, with Count again beside it.

**The float.** `first_count` is kept; `recount` becomes the last count, and the trigger `waiter_floats_guard_update` lets it change until the float is settled.

- **Later cash no longer shows as missing with no way out** (run: €5 taken after the second count is recorded as short, and is not added to the drawer).
- Finish sends the figure the waiter saw. If what they should hold has changed since, the box refuses, and the till says cash moved and shows the new figures. That is the drawer's rule.
- So the float's extra last screen goes, with its three sentences (`screens[8]`).
- Add to float stays refused once counting has started.

## 4. Settling a float

- **Settle opens the drawer as Close the drawer does:** with the ordinary Open drawer. If that fails, or the printer is switched off, it says to use the key. Gone: `/api/waiter-float/start`, its
  press id, and the check that the printer is switched on, for taking a float too. After a lost answer, Try again can open the drawer twice; the owner accepted that.
- Nothing opens while the box's time is unconfirmed: the till asks for the float first, and the box answers that with the same refusal.
- **Counting says which drawer.** `settlement_drawer_id` is written with each count. At a till with another drawer, Settle starts at step 1 again. Finish only works where the last
  count was made. Gone: `waiter_float.settle_at_original_drawer` and its sentences. Run today: once that drawer's printer is deleted, no till can finish the float.
- A repeated Finish gives the same answer.

**Somebody else's float.** Today only the waiter can settle it (run), so the guests' cash never reaches a drawer, and the daily report lists the float every day.

- On a till with a drawer, in **More → Cash**, beside **Close the drawer**: the floats other people have open, by name. Each opens the same Settle screen, with that person's name.
- The box saves who counted it. The difference stays against the waiter.
- If the waiter left with the money, the person counts zero: everything the waiter should hold is short, nothing goes into the drawer, and the bills stay paid. The owner asked about this case.
  Show it in the pictures.
- What a waiter should hold stays hidden until a count is saved, for everybody.

**For the owner before building:** a drawing of the list and of Settle for somebody else, at phone and till width, made by impeccable from the current More menu and Settle screens. Include the zero count.

## 5. Cash in or out waits for the time

Call `refuseUntilRecordable` in `recordCashEntry`, after the check for a repeated press and before the entry. Run today: a float is refused and cash in is saved. The test that lets a close
through (`drawer-close-api.test.ts:301`) stays.

## 6. The permission goes

- `cash.drawer` leaves `packages/identity/src/permissions.ts`, the Dashboard's access roles and every language. A stored role that still names it must not break: test that, or rely on the reset.
- Gone from the till: `ManualDrawer`'s approval, and the "requires the Open cash drawers permission" sentence with its Log out button on three screens. Gone from the box: `/api/drawer/authorizers`,
  the PIN on `/api/drawer/open`, and `authorized_by` and `via_override` on `drawer_opens`, also from the personal data download.
- **Test open drawer** on the Dashboard then needs only `hardware.manage`.
- Kept: the signed-in session, the profile's `open-cash-drawer`, and a `drawer_opens` row with who and when for every opening.
- The other approvals by PIN do not change. Three routes still list who can approve: make them one (`box[6]`).

## 7. The reminder comes when the day ends

`latestReminderAt` reads three days of opening hours and allows for clock changes. Replace it with the end of the last business day. A drawer is listed if cash moved before then and it has not been
closed since. Once for each drawer and day, as now.

## 8. The screens, and what nobody would notice

- After a lost answer, a repeated Finish close shows the figures and no line about the slip. "This drawer was already closed" goes.
- "412." is accepted when closing, as on the other screens, and a third decimal is ignored: `typedMoney` and one keypad rule for all of them (`screens[0]`, `screens[1]`).
- One frame, one set of figures and one reading of refusals for the three screens (`screens[2]` to `screens[5]`).
- One check for "is this the same press?", one reading of an amount, and no `expectedPrinterId` (`box[4]`, `box[5]`, `box[7]`, `box[8]`). Every check stays.

The estimates come to about 200 lines here, and about 550 in all with the permission.

## Who lands it

Nothing here changes an invoice or what is filed. Parts 3, 4 and 6 get full review: cash, and who may do what. **For the owner before landing:** pictures of parts 3 and 4.

## Order

1 first, with the schema. Then 2, 3 and 4 in that order, in one lane, since they share files; the second half of 4 waits for its drawing. 5, 6 and 7 can go to other lanes; 6 touches the same
screens as 3 and 4, so it goes before them or after. 8 last.

#8150 changes `packages/reporting/src/cash-up.ts`, which this leaves alone. A2774 and A2775 own how a print job is sent.

Put each merged commit in the watcher's done note. The logic map counts code as simplified from those commits.
