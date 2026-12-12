# Table Order Sent, Print the bill and Menu

Lane F · SPLIT-TILL-APP-REST · PR 49 · PLAN FOR APPROVAL. Base `d57eb7cf5ae5e09e87bd087971d01c95691cdff6`. Build after Claude’s review, watcher clearance and PR 48’s landing. [Owner’s 24 November request](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

Not a screen change. Give each flow a file beside `apps/till/src/screens/till-table-order-screen.ts`. Move existing code and markup. Pass one options object with live getters or callbacks for private values. Keep the screen’s public properties, methods, events, lifecycle order and shadow root. Keep shared UI and saved tests as written.

1. **Sent** → `till-table-order-sent-view.ts`. Move `#sentOrders`, `#sentFallback`, `#sentFallbackLine` and their course and note templates. Reuse `TableOrderSentDishes` and `till-sent-orders` at both call sites. Preserve render-time API and bill capture and live click guards. In `.sent-fallback.test.ts`, always render the fallback and expect the snapshot-replacement case’s fallback-absent assertion to fail. In `.sent-reorder.test.ts`, remove the revision comparison and expect the `revision` case to emit `reorder-groups`. The normal click must still emit once. Also run `.current-orders.test.ts`.
2. **Print the bill** → `till-table-order-bill-print.ts`. Move `#printBillOffered`, `#billPrintChoice`, `#billDocumentItems`, the printed notice, Mark served handler and focus return. Reuse `tableBillPrintPanel`, keyed by press number. Keep both entry points and the shared serve guard. Substitute `printAnyway: false` and expect `.parties.test.ts` to fail the `end-meal` detail for `wo-check`. Substitute `[data-table-menu]` for the saved focus target and expect the Finish table case in `src/till-app-meal-end.test.ts` to fail `activeElement === finishPrint`. Also select its phone Back case and run `.table-menu.test.ts` for offer guards and document actions.
3. **Menu browser and sheet** → `till-table-order-menu.ts`. Move product selection, filters, browser and sheet templates, header, footer and weighing handlers. Keep reactive keypad state and register `LastOrdersRead` once on the screen with live inputs. Keep the bill key, next-round callback and pane navigation. The screen still supplies set-menu prices to Menu, Pay and Sent. In `src/screens/last-orders-screens.test.ts`, pass `undefined` for the read’s bill id and expect the Table case’s `wo-4` request assertion to fail. In `.menu-sheet.test.ts`, skip clearing a removed weigher and expect “gives the foot back” to fail because the foot stays hidden. Select menu filtering and unfiltered served offers in `src/screens/till-table-order-screen.test.ts`.

Run the named files or cases before and after each move with `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 --reporter=default`. Dotted suffixes follow `src/screens/till-table-order-screen`. Make each proof change alone in a disposable tree, record the failure, then restore and rerun. Run `pnpm --filter @waitron/till typecheck` and `scripts/{product-file-size,native-form-fields,choice-controls}.test.ts` from the root guard project.

Source ranges counted at PR 48’s head. Diff estimates include imports and wiring.

| Move | Source lines | Estimated added / removed | Screen loses |
| --- | ---: | ---: | ---: |
| Sent | 127 | 165 / 135 | 110 |
| Print the bill | 124 | 163 / 132 | 112 |
| Menu | 142 | 197 / 153 | 124 |

About 945 changed product lines, net +105 against 346 lost from the screen, and zero saved test changes. Screen/cap goes from 2,897/2,982 to about 2,551/2,636. Lower `scripts/product-file-size-limits.json` by the actual loss to keep 85 lines spare. Use `git diff --numstat --no-renames` with new files tracked, report each file’s count and keep growth below half the screen loss. Update `docs/backlog.md` and `docs/backlog/till.md`.
