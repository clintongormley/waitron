# Split the remaining large till files (Lane F)

The Station Queue styles and receipt preview moves from this plan have landed. Use the [follow-on plan](2026-12-02-f-split-till-app-core.md) for the next four moves. The watcher’s 2 December 2026 clearance groups them into two pull requests.

Split the till by screen, one move per pull request, and keep the existing tests and assertions unchanged.
Trial #4261 moved 95 app lines in about 81 minutes. Cut and paste whole blocks so reviewers can compare the old and new text directly.

Lane F’s queue records the owner’s “go” on 1 December at 14:34, relayed from waitron-4b. The watcher’s 2 December 11:26 note in `questions.md` asks for “mechanical moves by screen with the code unchanged” and to “pick the first moves from files they touch least”.
The watcher cleared this plan on 2 December at 11:40 after Claude reviewed it. Start the first two moves while A1759 PR 2 (#4930) is open. If its size-limit edit conflicts, take main’s copy and reapply only this move’s cap change. A1765 (#4888 and #4899) and A1759 PR 1 (#4915) are on main. Do this work before the remaining A1027 work.

## Size baseline on 2 December 2026

Snapshot `366cf2c681808569bc0d4c857dc744314f8a0413`. The product size guard counts physical lines, including blanks and comments.
The table lists every product TypeScript file over 1,000 lines under `apps/till/src/`. The guard excludes tests, test support and translation catalogs. The PR column comes from the changed-file lists for all 22 open PRs at the check.

| File | Lines | Cap | Open PRs touching the file |
| --- | ---: | ---: | --- |
| `till-app.ts` | 25169 | 25250 | #4921, #4927, #4929, #4932, #4933, #4944, #4954, #4956 |
| `screens/till-table-order-screen.ts` | 7140 | 7243 | #4836, #4890, #4921, #4927, #4930, #4942 |
| `screens/till-floor-screen.ts` | 3242 | 3250 | #4932 |
| `widgets/bill-pay-dialog.ts` | 2496 | 2500 | #4956 |
| `widgets/till-shell.ts` | 1749 | 1750 | #4932, #4933 |
| `widgets/tender-pay.ts` | 1711 | 1750 | #4836 |
| `widgets/station-queue.ts` | 1358 | 1500 | None |
| `screens/till-station-screen.ts` | 1228 | 1250 | None |
| `widgets/basket.ts` | 1226 | 1250 | #4890 |
| `widgets/adjustment-dialog.ts` | 1213 | 1250 | None |
| `state/working-order.ts` | 1209 | 1250 | #4930 |
| `widgets/modifier-picker.ts` | 1202 | 1250 | None |
| `state/draft-sync.ts` | 1135 | 1250 | None |
| `screens/till-ticket-view.ts` | 1129 | 1250 | None |

## First two moves

Start with one self-contained piece of each screen. These two source files have zero open PR overlaps, and both moves fit in their current components and one new module each. #4930 edits the cap file on the table order and working order rows.

1. **Station queue styles.** Move the inline `css` template from `widgets/station-queue.ts` (`TillStationQueue.styles`, lines 202–626) to `widgets/station-queue-styles.ts`. Import `stationQueueStyles` in the same slot and remove `css` from the widget’s `lit` import.
   Format both CSS copies in the same context and compare them. Remove the 1,500 cap in this PR when the widget measures under 1,000 (about 934).
   Expect about 430 additions and 425 removals. Run `src/widgets/station-queue` to cover all `station-queue*.test.ts` suites for queue layout and actions, kitchen notes, help layouts, accessibility and allergies.
2. **Till receipt preview.** Move `renderReceipt`, `itemColumns`, `taxColumns`, `receiptTable` and `indentation` from `screens/till-ticket-view.ts` to `screens/till-receipt-preview.ts`. Bring the imports the block uses and remove imports used solely by it from the view. Export only `renderReceipt`. Keep the class render call and the `lineName` and `TicketIssuer` exports in place.
   The preview renders the supplied document. The ticket view will still sit just over 1,000 lines, so lower its 1,250 cap to its measured post-move size (about 1,010) in this PR.
   Expect about 125 additions and 120 removals. Run `src/screens/till-ticket-view` to cover all `till-ticket-view*.test.ts` suites for preview structure, immutable logo and trim, privacy, accessibility and the existing visual checks.

Before each move, refresh sizes and open PR overlaps. Keep each new module under 1,000 lines and update `scripts/product-file-size-limits.json` in the same PR. Keep the existing test files intact and inspect the staged moves with `git diff --cached --color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change`.
Run `pnpm --filter @waitron/till typecheck` and `pnpm --filter @waitron/till exec vitest run <filter> --reporter=default` with the filter above. Stage the changed paths, including the new module, then run `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default`.
Take each PR through normal `finish-branch` review and checks and CI on its current commit so it can land independently. Recount the largest files after other lanes' changes land and choose the next screen move from that inventory until it is empty.
