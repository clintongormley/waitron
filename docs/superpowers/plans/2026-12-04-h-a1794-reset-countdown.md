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
by the connected screen, call `stop()` then `start()` to align the ticks with the new deadline.
On each tick, stop the clock if all saved deadlines have passed and request a redraw only if
the confirmation is showing. The final tick still enables Resend. Keeping the clock running
while a deadline is pending preserves its timing when someone changes account and returns.
The controller handles disconnect. Keep the existing request, generation check, copy and layout.

**Tests and finish.**

- [ ] Extend the cross-tree source scan in `scripts/shared-display-clocks.test.ts` to catch direct
  arrow callbacks that call a method on `this` with `Countdown` in its name, including private
  methods. Run it before the change and expect the Dashboard path to fail. Name the scope and
  the misses, including other method names, aliased functions and timeout loops.
- [ ] In `apps/dashboard/src/screens/login-screen.test.ts`, keep the resend, duplicate click,
  active disconnect and late reply cases. Return to the same address at 59.5 seconds and check
  Resend enables at 60. Assert zero intervals before a reply and when the countdown expires
  after changing account. The last assertion must fail on the old interval.
- [ ] Make the clock replacement. Run the guard and `pnpm --filter @waitron/dashboard exec vitest
  run src/screens/login-screen.test.ts`. The baseline used this command with `-t 'separate email
  confirmation|password reset by email'` and passed four tests. Run the unedited lane fiscal and
  published-sale checks, update the remaining A1794 scope in `docs/backlog.md` and sign off.

**Expected size.** About 20 production lines added and 12 removed, about 10 guard and browser test
lines added, and one backlog line revised. One PR with two run-it reviews for the sign-in surface.
