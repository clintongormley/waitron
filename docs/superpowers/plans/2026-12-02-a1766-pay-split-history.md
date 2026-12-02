# Pay and Split history (A1766 slice 2)

Browser and till Back return from Split equally to Pay, then to Order or Counter. Keep editing
preserves the amount, screen and address. Discard takes one step back. The final receipt replaces
Pay and Done replaces the entry with the usual return screen. Slice 3 covers other dialogs.
[Design decisions 4–6](../specs/2026-12-01-till-browser-back-design.md)

1. **Record payment steps.** Extend `apps/till/src/navigation.ts` and `till-navigation.ts` with a
   `/payment/pay`, `/payment/split` or `/payment/receipt` child under `/pos/tabs`. Reuse
   `TillNavigation`’s step map, `back()`, `UrlStateController` and `NavigationGuard`. Match the
   exact bill or Counter basket and sign-in before restoring an entry. Preserve the parent’s
   table, bill, pane and zone. The app’s Back traverses a recorded parent or replaces the entry.
   Reuse draft scopes and payment’s busy checks before either Back can leave.
2. **Open Pay after its existing checks.** In `till-app.ts`, wire the table’s `#openBillPaying`
   and `#openPresented`, Counter’s `#onCounterBillPay` and the collect stage after Place or Waiting.
   Forward rechecks the exact unpaid bill and the operator’s access, even if the table is already
   open. Reuse `#loadPlacedCounterOrder` for placed Counter reads. Ignore replies overtaken by
   navigation or sign-out. Links, reloads and stale entries replace to the nearest valid Order,
   Counter, Floor or device home. Traversal never places an order or sends a payment.
3. **Keep Split and settlement with their screens.** Reuse `SplitOpening` and `ShareRun` in
   `widgets/bill-pay-dialog.ts`. Back and Start leave the chooser at Pay, keeping the existing guest
   and tender behavior. A partial share or item payment can leave the source bill payable even
   when it earns its own receipt. On final settlement, use `#showTicket` and `settlementFlow` to
   replace the matching Pay entry and keep Done’s existing return behavior. Back from the receipt
   and traversal to any surviving Split entry skip closed Pay. Stay within the app and widget caps.
   Update `docs/developers/design-system.md` and `apps/server/src/guide/{en,es}/table-service.md`.

**Checks.** Run each new case red before implementing it. Under `apps/till/src/`,
`till-app-handheld-pay.test.ts` covers real Back and Forward, Keep and Discard, partial and final
shares, the receipt address and Done without a push. `till-app-counter-payment-window.test.ts`
covers collect, refused opening, stale Forward and no sale or payment calls on traversal.
`till-app-open-table.test.ts` covers reload and late reads. Update the last-menu-through-payment
case in `till-app.test.ts` and preserve its menu checks. Spy on `pushState` and `replaceState`.
Run the changed browser files and `widgets/bill-pay-dialog.unsaved.test.ts` with
`pnpm --filter @waitron/till exec vitest run`, then till typecheck. Record the five Back presses
from Split to Floor at 390 px, along with Counter Keep, Discard and receipt Done, using simulated payment.

**Estimate.** 140–210 production lines and 160–230 test lines. Budget three hours to open the PR,
including focused checks, the run-it review and the normal push hook.
