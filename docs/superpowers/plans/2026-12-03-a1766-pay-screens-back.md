# A1766 slice 3a — Back from Cash

At a table or in the separate Counter Pay window, browser Back, Cash’s Back button and Escape
return to the payment form with its choices intact. Confirmation and Other card machine get
steps in the next cut. Items, paid and waiting screens, other dialogs and the wide Counter panel
remain outside this cut. [Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md)
· [Slice 2 plan](2026-12-02-a1766-pay-split-history.md) · Base `b9eeb5ec74` (#5043).

The watcher’s 2 December 15:37 note in Lane K `questions.md` records the owner’s 1 December
“all as proposed” at 14:26:48 CET in `634843c1-c90d-4865-8df4-6df4ace8ef74.jsonl`. That
note cleared slice 2. Claude reviewed this cut. The watcher cleared it with three changes at
08:35 on 3 December in Lane K `questions.md`, including the Cash-only leave request and test split.

1. Extend `TablePayHistory` in `apps/till/src/widgets/split-equally-pay.ts` as `PayHistory` and
   pass it to the separate Counter window in `till-app.ts`. In `till-navigation.ts`, push
   `/payment/cash` for a live Pay form or share. Keep Pay’s existing outer return in `PayStep`
   and use the immediate parent from `#steps` for Cash Back. Match the live bill, address and
   history position before treating a traversal as Cash Back.
2. In `widgets/bill-pay-dialog.ts`, use a Cash draft scope for chosen or typed tender. When
   Cash Back targets Pay or the share, `TillNavigation` bypasses the whole-window leave check.
   When Cash needs a decision, the existing guard calls the dialog's Cash-only leave request.
   The stable `beforeClose` hook sends Escape through the same path. On acceptance a
   dialog method calls `#leaveCash`, preserving Pay’s choices and returning to the form or
   share. Keep editing keeps Cash and its address. While confirmation covers Cash, Back and
   Escape run the existing confirmation Back action, including its tip check, and stay at the
   Cash entry. The existing busy and locked-reader checks run first.
3. If Cash goes away during live Pay, replace its step with the resulting payment phase. This
   covers changed items or methods, a lost share and part payment. Use `settlePay` for a receipt
   replacement, skipping Cash and share along with other retired steps on receipt Back. A stale
   Forward replaces Cash with the live payment form and skips the duplicate stop on a later Back.
   Reload or a direct link uses the normal bill or Counter fallback. A reattached Counter window
   can replace its Cash address with the parent if its earlier position is unknown.

In `widgets/bill-pay-dialog.unsaved.test.ts`, prove that opening Cash stays clean and that
chosen or typed cash prompts while the Pay amount survives Discard. In
`apps/till/src/till-app-handheld-pay.test.ts`, check return to a share, confirmation Back and
receipt Back after a locked send. In `apps/till/src/till-app-counter-payment-window.test.ts`,
check app Back, Escape, live retirement, stale Forward and a fresh Cash link. Drive real
traversal and spy on history writes. Run each with
`pnpm --filter @waitron/till exec vitest run <file> -t '<case>'`, then both files, the bill payments
and Pay unsaved suites, and till typecheck.

Keep Cash draft logic beside the screen in `widgets/cash-pay.ts`. To fit the widget cap, move the
existing balance view to `widgets/bill-payments-list.ts`. Keep `till-app.ts` within its cap. Run
`pnpm exec vitest run scripts/{product-file-size,no-history-length,guide-links}.test.ts`. Update the
backlog, design system and both `table-service.md` guides, including the prompt after choosing cash.
Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Record both paths
at 390 px. Allow three hours, 175–225 product lines including the move, and 145–195 test lines.
