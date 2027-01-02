# A2817: simpler adding and removing of a spare box, and nine faults

2027-01-02. The owner reviewed **Add or remove a spare box** on the logic map the same day: "Do it" to 19 of the 21 suggestions, and "Yes, one press" for taking a box off the list. They settled the
other two in chat and on the page. Nothing here changes an invoice, a chain or what the tax office receives.

## What was decided

1. A join is never blocked for good by a power cut: a removed box can always start again, and a half-begun join can always be begun again.
2. **Pressing Join again after a failed Join works straight away.** The main box throws away that box's half-finished request.
3. **The limits of five requests a minute from one box and twenty a minute from all go.** Two limits stay: six codes in 15 minutes, so that a hostile machine can't keep asking until its code matches by
   luck, and three other boxes waiting, so that the list can't be filled. Owner, on the other two: "if the join has failed and we want to join again, what is the point of the limits?", then "y".
4. While a join is running on another page, that page's join is never dropped unless the person says so; **Start again cancels it and begins here** (owner: "say "already in progress, do you want to cancel and restart?"").
5. One list of checks for Check and for Add as spare.
6. When the new box's clock is the wrong one, the join page shows the clock step that a restored box already has, with **This device** (owner: "Show the clock step").
7. Press Join on the new box first; Add as spare appears on the main box after that. The new box then finishes by itself, with its page closed or the phone locked.
8. Any failure of Add as spare can be tried again. Every refusal leaves the new box showing its code until the 15 minutes are over. Only the main box says that the list is full.
9. No always stops the join on the new box. If the main box adds it in that same second, the manager removes it from the list.
10. Remove from venue takes the box off the list in one press. Who removed it, and when, is still saved.
11. One way to wipe a box at its next start, one wipe order for an old main box, and the clocks are compared once.

**Unchanged:** the six-digit code and comparing it; a fresh sign-in by a manager on the box's own page; every signature check; refusing a second spare, a practice box beside a live one, and a box that
isn't empty; the live backup refusal; what Remove asks first; the wait for an old main box's records; the limit of eight boxes, which is arbitrary and stays (removed boxes stop counting towards it).

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/spare/work/found/` on the owner's Mac: `newbox.json`, `mainbox.json`, `removal.json`, `screens.json`. `newbox[2]` is the third entry of the first.
Read them with `simplify/show-findings.py <file>`. Lines are as of b178d38961. A2771 and A2790 have since touched a few of these files: the old box's copy time is gone, and setup says "venue".
The readers **ran nothing**. The builder opens every place again and says in the pull request what differed.

Where this says "run", it was, with a control: `simplify/spare/make-probes.py <checkout>` writes the tests, `probe-server.log` and `probe-screens.log` hold the output.

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is nothing to fix.
- Never delete the only check on an incoming request.
- The guide (`servers.md`), `docs/design/` and the recorded decisions change with the behaviour, in every language.
- Both boxes may run different versions only if the code already allows it. When a join message changes, raise `JOIN_PROTOCOL`.

## 1. Two ways a power cut blocks a box for good

Any time, in any lane, first.

- **A removed box with half a copy** (run, `removal[0]`): power goes during the first copy, the manager removes the box, and Start again says "Nothing changed." for ever. Part 8 removes the cause too; if part 8 is not next,
  delete the refusal and remove `pair-copy` with the rest. Two rows in `reset-request.test.ts` expect the refusal and change.
- **A join that had only just begun** (run, `newbox[0]`): the note that says "joining" stays, and Join and Reset are both refused. The start drops a join that had written nothing, as it does for a restore.

## 2. Join again, and the limits

- A new request from an address replaces that address's unfinished one (run, `mainbox[10]`). Delete both "unfinished" checks.
- Delete the two limits per minute, with their counters and their words. An unfinished request is still forgotten after 30 seconds, and there is never more than one per address.
- The two that stay share one message, which names the time: "The main box has had too many requests to join. It takes another after 14:32." (`screens[11]`).
- **Start again on a second page** (read, not run): while the first page is open it is refused with `mirror.join_in_use`, and the words say to press Start again. Start again with no hold on the join now cancels the running one and
  starts here; the first page then reads `connect.replaced`. Opening a second page on its own changes nothing. Join on the code still needs the page that shows the code.

Test: a flood of first messages from many addresses leaves no more than one request per address, and a real box still joins.

## 3. The join page

- The box always tells the page the main box's address (run, `newbox[5]`, `screens[12]`).
- Join on the code answers at once. The box goes on sending the yes (run, `newbox[6]`).
- A join that stopped partway always opens Reset this box (run, `screens[14]`).
- **The clock step** on `mirror.clocks_apart`, when the new box's clock is the wrong one: both times and **This device**, as on the restored box's page. Reuse that step; draw no new one. Decide which clock is wrong by comparing each with the
  person's device. If the main box's is wrong, say so and name the Dashboard's Box status. Setting the clock from here is a new place to set it, so add it to the rule in `CLAUDE.md` section 5 and to its topic file.
- Keep each message that somebody can see, once (`screens[2]`, `screens[3]`, `mainbox[9]`, `mainbox[12]`, `mainbox[13]`). Two boxes with the same code are still refused, with the ordinary message. The link to the main box's Servers page works from another phone.

## 4. One list of checks, and one comparison of the clocks

- Check and Add as spare call one function: the same-short-name check and "can this box trust its own list" move into it (run, `mainbox[11]`).
- The clocks are compared when the new box first asks, and not again. The new box no longer sends its time every two seconds (`mainbox[8]`).

## 5. The new box finishes by itself

After part 3, same lane.

- As soon as the box holds the approved keys, it goes on by itself (`screens[10]`, `screens[15]`). It waits its turn like every other setup step, and every check in `adoptFromPrimary` stays. A failure is kept, so that the page can show it.
- On the main box, "Added. The new box finishes joining while its join page is open." becomes "Added."
- One restart fewer (`newbox[4]`): the start that finds the copy marks the link as copied, deletes the note and carries on. Keep that order of writing. Test a power cut between the two.

## 6. Add as spare

After part 4.

- Add as spare shows only once the new box has said Join. Until then the window shows the code, No and "Now choose Join on the new box." (`screens[9]`).
- Every failure puts the request back to waiting (`mainbox[6]`, `mainbox[7]`). Prove it by making the write after the list fail: a second press succeeds, and the box is on the list once.
- No always ends it on the new box (`newbox[8]`).
- Nothing is set aside for the spare any more (`mainbox[0]`, `newbox[1]`). The tax module starts its own series when the spare takes over, as today: show that its tests are unchanged.

## 7. Remove in one press

- Remove from venue does what it does today after a wipe: the box comes off the list and is never accepted again (`removal[2]`, `removal[3]`). Clear from list goes, with its window, its request and its code.
- Run: Remove pressed while a wipe waits left the wiped box's row behind, and a box silent for over two minutes while it was being added got a second row. Test both.
- Remove the "Removed" rows from the guide. Remove still asks first that the spare is off and that nobody is restoring or switching.
- One wipe order for an old main box: the first one stands (`removal[4]`).

## 8. One way to wipe a box

After part 1. Start again on a removed box uses the wipe that Reset this box and Wipe and remove use (`removal[1]`). The three checks before it stay, and run before the mark is saved: a signed removal, no taxpayer, no venue on the box.

## 9. What nothing uses

Last, in two or three pull requests, because it touches files the other parts change.

- `POST /api/box/retire` and `GET /management-api/membership` (`removal[5]`, `mainbox[2]`): search once more for callers, in Waitron Cloud's repository too.
- `mainbox[1]`, `[3]`, `[4]`, `[5]`, `[15]`; `newbox[2]`, `[3]`, `[7]`; `removal[6]`, `[9]`, `[10]`.
- The Servers page (`screens[1]`, `[4]`, `[5]`, `[8]`, `[13]`). Before the five-second reading goes, show that a request arriving and a request ending both send their message.
- One copy of each helper (`newbox[9]`, `[10]`, `[12]`, `[13]`, `mainbox[14]`, `removal[8]`, `removal[11]`, `screens[6]`, `screens[7]`). `newbox[13]` **differs** for a list; say at each place which answer is right.

## Left alone, because the owner was not asked

The two retry timers for the spare's secrets (`newbox[11]`); the page for a box that couldn't set its records aside (`removal[7]`, the watcher, 21 November); resetting a removed spare that had finished joining, which still needs a
terminal (A2656 left it open); more than two boxes in one venue.

## Who lands it

Full review for parts 2, 4, 5, 6, 7 and 8: who may join, the signed list of boxes, keys, and wiping. Parts 1, 3 and 9 take the light path, except the clock step in part 3 and the two deleted requests in part 9.
**For the owner before landing:** pictures of the join page with the clock step, the main box's window before and after Join, and the Servers list after Remove.

## Order

1 first. Then 2, 3 and 5 in one lane; 4, 6 in another; 7 then 8 in a third. 9 last. Put each merged commit in the watcher's done note: the logic map counts code as simplified from those commits.
