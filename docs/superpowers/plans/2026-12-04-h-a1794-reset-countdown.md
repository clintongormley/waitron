# Share the Dashboard password-reset countdown (A1794)

**Goal.** After asking for a reset link, Dashboard staff still see the one-minute countdown and
can resend when it ends. The screen uses the existing `TickingClock` from `@waitron/ui`.
[Spec, A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
This slice covers the Dashboard countdown. Server polls and arrow keys take separate slices.
The fiscal Setup countdown also schedules a server recheck and stays outside this slice.

**Product.** In `apps/dashboard/src/screens/login-screen.ts`, replace `resetTimer` with a manual
one-second `TickingClock`. Keep the absolute deadline per trimmed, lowercased email address.
Derive remaining seconds from that deadline and `Date.now()` for both the confirmation and the
click handler, with the existing round-up and zero clamp. After a successful request still owned
by the connected screen, call `stop()` then `start()` so the new deadline gets a fresh tick.
Start the clock when the person returns to an address whose countdown is still running. In
`willUpdate`, stop the clock if the confirmation is closed or the deadline has passed. The tick
that reaches zero still redraws and enables Resend. The controller handles disconnect. Keep
the existing request, generation check, copy and layout.

**Tests and finish.**

- [ ] Extend the cross-tree source scan in `scripts/shared-display-clocks.test.ts` to also catch
  direct arrow callbacks that call a method on `this` with `Countdown` in its name. Run the guard
  before the change and expect the Dashboard path to fail. Document the missed callback shapes,
  including aliased functions, countdowns with other names and timeout loops.
- [ ] In `apps/dashboard/src/screens/login-screen.test.ts`, keep the existing countdown, resend,
  same-address return, duplicate click, active disconnect and late reply cases. Add zero timers
  before a reply, after Change account and at expiry to the existing reset cases. The last two
  assertions must fail on the old interval.
- [ ] Make the clock replacement and run the guard and existing Dashboard login test file. Run
  the unedited lane fiscal and published-sale checks. Update the remaining A1794 scope in
  `docs/backlog.md` and sign off the commit.

**Expected size.** About 20 production lines added and 12 removed, about 10 guard and browser test
lines added, and one backlog line revised. One PR with two run-it reviews for the sign-in surface.
