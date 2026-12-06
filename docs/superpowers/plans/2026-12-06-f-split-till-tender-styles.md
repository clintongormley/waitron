# Move the till tender payment stylesheet

Lane F PR 27 follows the order in the [remaining till split plan](2026-12-02-f-split-till-app-rest.md).
PR 26 (#5308) landed at `9d5a9628cb0ddc8217d56575c00ea4da7e230be3`.
Lane F’s `queue.md`, `SPLIT-TILL-APP-REST`, calls for mechanical moves by screen, proved by
typecheck and existing tests, in small pull requests that other lanes can rebase onto quickly.

At `d65ecc4371dc402364630f045ac88f8506fdb6c8`, `apps/till/src/widgets/tender-pay.ts` is 1,748 lines
against a cap of 1,750. Its final `css` template occupies lines 180–321, including delimiters.
Budget about +150/−143 lines across product code and the cap file, zero test or support lines, and
one hour to open the PR. Keep the UI, payment flow and styling identical. Reuse the existing suites.

- [ ] Before and after the move, run the existing Chromium tests from `apps/till`.
  `pnpm exec vitest run src/widgets/tender-pay.a11y.test.ts src/widgets/tender-pay.outcome.test.ts --reporter=default`
  `pnpm exec vitest run src/screens/till-counter-screen.layout.test.ts -t 'keeps the opened ticket row and Pay in reach|keeps the basket beside the menu|keeps the cash-at-till explanation' --reporter=default`
  Compare passing counts for accessibility, card outcomes and Counter layout. Use the existing harness and tests as written.
- [ ] Cut and paste that template into sibling `tender-pay-styles.ts` and export it as `tenderPayStyles`.
  Move only the `css`, `unsafeCSS` and `LANDSCAPE_PHONE` imports. In `TillTenderPay.styles`, replace
  only the final `css` entry, after `helpAnchorStyles`, with `tenderPayStyles`.
- [ ] Compare the base and moved template bodies directly after removing common indentation. Compare
  the entire ordered `styles` array against the base with the moved template substituted for
  `tenderPayStyles`. Both comparisons should match, including the landscape interpolation.
- [ ] Compare the Counter payment view before and after at phone portrait, phone landscape and wide
  widths, in light and dark and in English and Spanish where applicable, per the Lane F runbook.
  Keep any screenshots outside the commit.
- [ ] Run `pnpm --filter @waitron/till typecheck`. In `scripts/product-file-size-limits.json`, lower
  the widget’s cap by its measured net line reduction after formatting, keeping two spare lines.
  Stage the changed files, including the new module. At the root run
  `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default`.
- [ ] Link this plan from the split entry in `docs/backlog/till.md` with the implementation. Use
  `finish-branch` with one Claude run-it whole-branch review for the stylesheet move and current-head CI.

[#5286’s patch](https://github.com/clintongormley/waitron/pull/5286/files) edits widget logic and markup
outside the stylesheet. Whichever PR lands second preserves both changes and remeasures the widget
against its updated base before applying its cap change.
