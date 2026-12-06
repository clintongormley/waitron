# Move the till tender payment stylesheet

Lane F PR 27 follows PR 26 (#5308, `9d5a9628cb0ddc8217d56575c00ea4da7e230be3`) in the
[remaining till split](2026-12-02-f-split-till-app-rest.md).
Lane F’s `queue.md`, `SPLIT-TILL-APP-REST`, calls for mechanical moves by screen, proved by
typecheck and existing tests, in small pull requests that other lanes can rebase onto quickly.
The queue records the owner’s 1 December “go” as a relay from waitron-4b at 14:34.

At `d65ecc4371dc402364630f045ac88f8506fdb6c8`, `apps/till/src/widgets/tender-pay.ts` is 1,748 lines
against a cap of 1,750. Its final `css` template occupies lines 180–321. The widget is two lines
from its cap with one open PR touching it. The larger `bill-pay-dialog.ts` is in five open PRs.
Budget about +150/−145 lines across product code and the cap file, zero test or support lines, and
one hour to open the PR. The move covers only the widget’s local stylesheet.

- [ ] Before and after the move, run the existing Chromium tests from `apps/till`.
  `pnpm exec vitest run src/widgets/tender-pay --reporter=default --maxWorkers=2`
  `pnpm exec vitest run src/screens/till-counter-screen.layout.test.ts -t 'keeps the opened ticket row and Pay in reach|keeps the basket beside the menu|keeps the cash-at-till explanation' --reporter=default --maxWorkers=2`
  These cover the tender grid, button widths, card form spacing and outcomes, and accessibility.
  The selected Counter checks assert that the ticket row and Pay stay in reach, the basket fits beside the
  menu, and the cash-at-till explanation spans the payment card. The stylesheet comparison below
  checks both landscape-phone rules.
- [ ] Cut and paste that template into sibling `tender-pay-styles.ts` and export it as `tenderPayStyles`.
  Move `css`, `unsafeCSS` and `LANDSCAPE_PHONE` to the new module. Put the `tenderPayStyles` import
  where `LANDSCAPE_PHONE` was and use it in the final `styles` slot, after `helpAnchorStyles`.
- [ ] Format both copies of the CSS template in the same context and compare them, including the
  landscape interpolation. Prettier may rewrap the grid declaration at its new indentation.
  Check stylesheet order in the staged diff with `--color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change`.
- [ ] Run `pnpm --filter @waitron/till typecheck`. In `scripts/product-file-size-limits.json`, lower
  the widget’s cap by its measured net line reduction after formatting, keeping two spare lines.
  Stage the changed files, including the new module. At the root run
  `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default`.
- [ ] Link this plan from the split entry in `docs/backlog/till.md` with the implementation. Use
  `finish-branch` with one Claude run-it whole-branch review for the stylesheet move and current-head CI.

At planning, [#5286](https://github.com/clintongormley/waitron/pull/5286/files) edits widget logic and
markup outside the stylesheet. Refresh the overlap and line counts before the move. Whichever PR
lands second preserves both changes and measures the cap change against its updated base.
