# A1766 slice 3i. Back from Paid and the next guest

After a part payment in Pay with its own address, browser Back, Escape and Paid’s top Back
return to Pay for the remainder. The payment stays recorded. **Next** and **Pay the rest**
remove the Paid step. The separate **Back to Table** and **Close** buttons still leave Pay.
At a table this covers Paid and Take the next. On a phone in separate Counter Pay it covers
Take the next. [Decision 7](../specs/2026-12-01-till-browser-back-design.md#decisions) records
the owner’s “ok” to every dialog getting a step. Decision 10 gives the top Back and browser
Back the same destination. The final receipt, locked reader wait, other refund acknowledgment
steps and docked Counter Pay are outside this slice. Reload follows the existing Pay address
rule and does not restore Paid.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, use `takeCash` for a €40 share of a €120
   bill. One `/payment/paid` push follows tender retirement. Browser Back opens Guest 2 of 3
   with €80 to pay, Forward repairs the stale step, and Back then reaches Split. Reuse that
   setup to check the top **Pay** Back reaches the same form, the named table button leaves Pay,
   and **Change the number of guests** removes Paid before Split so Back reaches Pay. Use the
   contribution fixture with a received payment of that kind and id. Check Paid is drawn,
   Escape opens Whole bill for the remainder, and **Pay the rest** retires Paid on a later
   open. The share’s new push assertion must fail on main. Keep the one-payment assertions.
   Add history checks to the existing late-decline case, and check Escape from Take the next
   on an addressed phone Counter order. The app cases own history. Widget cases own amounts,
   slip warnings and the guest count.
2. In `apps/till/src/till-navigation.ts`, add `paid` as a child of `pay` or `share`. Reuse child
   Back and stale Forward repair. Retire completed tender steps before opening Paid. Reuse the
   duplicate-skip logic after **Next** or an invalidated result. **Change the number of guests**
   retires Paid to `split` before rendering Split. Keep receipt replacement and the reader lock.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, sync the step from the updated result through the
   existing separate Pay history link. Use `nextOffered` and the part-paid predicate independently
   of temporary overlays. A late decline retires the step. **Next** and **Pay the rest** retire it
   synchronously via `#takeNext`; `leavePayChild` uses the same local continuation after traversal
   without another history write. Escape uses `backFromPayChild`. Give `paid-screen.ts` an optional
   top Back callback, passed by `share-paid.ts` and `part-paid.ts` only for tracked Paid, labelled
   **Pay**. The footer and settlement document keep the existing callback. To fit the 2,500-line
   dialog cap, move `#nextActions`’ template to `payment-taken.ts` and the contribution lookup to
   `part-paid.ts`. Budget at most +1 net line in the dialog. If more room is needed, move the
   preparation of the Paid slip and refusal display to `share-paid.ts` with the Paid views.
4. Run the changed browser file, the `bill-pay-dialog.test.ts` next-guest cases, Till typecheck,
   and the history-length and file-cap guards. Record Back at phone width. Document the changed
   Back and Escape in `docs/developers/design-system.md` and `apps/server/src/guide/{en,es}/table-service.md`.
   Keep the other payment screens in `docs/backlog.md`.

Allow three hours to open the PR. Estimate code **+105–140 / −40–60**, tests **+100–155 / −0**,
plus about 15 lines of guides and backlog.
