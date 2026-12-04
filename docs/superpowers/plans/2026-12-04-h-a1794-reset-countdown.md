# Share the Dashboard password-reset countdown (A1794)

**Goal.** After asking for a reset link, Dashboard staff still see the one-minute countdown and
can resend when it ends. The screen uses the existing `TickingClock` from `@waitron/ui`.
[Spec, A1794 item 8 and A1795 measure 3](../specs/2026-12-02-one-of-each-ui-design.md).
This slice covers the Dashboard countdown. Server polls and arrow keys take separate slices.

**Product.** In `apps/dashboard/src/screens/login-screen.ts`, replace `resetTimer` with a manual
one-second `TickingClock`. Keep the absolute deadline per trimmed, lowercased email address.
Derive remaining seconds from that deadline and `Date.now()` for both the confirmation and the
click handler, using the existing round-up and zero clamp. After a successful request still owned
by the connected screen, restart the clock so the first tick is one second after the new deadline
is set. On ticks, redraw the reset confirmation only. The controller clears the interval when
Lit disconnects the screen. Keep the existing request, generation check, copy and layout.

**Tests and finish.**

- [ ] Extend `scripts/shared-display-clocks.test.ts` to reject literal `setInterval(...)` calls in
  `login-screen.ts`. The existing cross-tree check misses the old indirect countdown callback.
  Name the login path in the failure and document that aliases, other files' indirect callbacks
  and timeout loops escape it. Run the guard before the change and expect the login path to fail.
- [ ] In `apps/dashboard/src/screens/login-screen.test.ts`, keep the existing 60-to-1 countdown,
  resend at expiry, same-address return, duplicate click and late reply cases. Add zero timers
  before a reply and after detaching an active countdown to the existing reset cases.
- [ ] Make the clock replacement and run the guard and existing Dashboard login test file. Restore
  the old login interval in a throwaway folder under `mktemp -d` and confirm the guard rejects it.
  Run the unedited lane fiscal and published-sale checks. Update the remaining A1794 scope in
  `docs/backlog.md` and sign off the commit.

**Expected size.** About 15 production lines added and 12 removed, about 15 guard and browser test
lines added, and one backlog line revised. One PR with two run-it reviews for the sign-in surface.
