# Move weighing and its dish options together

PR 36 of the [Till split](2026-12-02-f-split-till-app-rest.md) gives developers one file for selecting, weighing and adding a dish with its options. The [owner asked for smaller files on 24 November](../../backlog.md#the-till-devices-and-table-service). Lane F’s queue relays the owner’s 1 December “go.” The watcher released Tender Pay and chose this cut at 08:14 on 8 December. Build after Claude’s plan review and watcher clearance. If #5552 lands, bring this slice to a clean point before returning to A1937.

1. In `apps/till/src/widgets/`, move the product-selected handler, quantity guard and pad handler, parsing and validation, Add, declaration refresh, and weighing and options templates with their handlers from `tender-pay.ts` to `tender-pay-weighed-dish.ts`. Pass one stable options object with the Pay host, live access to `view`, `entry`, `selected` and `modifierDraft`, and callbacks for shared draft, Cancel and key handling. Keep reactive state, store subscription and resize hooks on the existing element. Refresh declarations before draft and Cash sync. Keep the order of the render branches, the picker after Hold and reader picker, its filters and insets, and the bubbling `weighing-change` event. Card and Retry stay with Pay.
2. Compare the moved bodies and bindings after substituting the live inputs. Keep the two checks around the discard prompt and the next-frame scroll for the same product. Keep raw digits for whole units, decimal normalization, positive quantities, Enter and Escape. Return to idle before Add and clear the picker draft before confirmation. Keep event propagation stops and pass the staged quantity and full selection detail to `WorkingOrderStore.addProduct`. Counter and Table Order keep their existing host and footer listeners.
3. Run the existing widget and screen suites below before and after the move. Keep every assertion. In a disposable worktree under `mktemp -d` with a frozen install, omit the draft clear. The “a second confirm from the picker before it closes rings the weighed dish once” test in `tender-pay-weighed-dish.test.ts` must find two lines. Restore the clear and rerun.

   ```sh
   pnpm --filter @waitron/till exec vitest run src/widgets/tender-pay src/widgets/menu-browser.test.ts \
     src/screens/till-counter-screen.layout.test.ts src/till-app-counter-payment-window.test.ts \
     src/screens/till-table-order-screen.drafting.test.ts src/screens/till-table-order-screen.wide.test.ts \
     --maxWorkers=2 --reporter=default
   ```

4. Expect +195/−150 product lines and zero test or support edits. The other four large files have active PR edits. A 1,000-line cut here would take Pay too. Keep net growth within half the widget’s shrink. Lower the 1,609 cap in `scripts/product-file-size-limits.json` by the shrink from 1,551 lines. Stage the sibling, run `pnpm exec vitest run scripts/product-file-size.test.ts` and `pnpm --filter @waitron/till typecheck`, and report both file sizes. Update `docs/backlog.md` and `docs/backlog/till.md`. Use `finish-branch` for Claude run-it and current-head CI, then `land-branch` under the campaign’s standing authorization.
