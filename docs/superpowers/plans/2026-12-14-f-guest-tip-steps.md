# Lane F · Split the guest-tip browser test

## Reuse search

- `rg -n 'function (mountApp|openPay|pageAt|resetPage|loadPhoneFont)|const (withReader|previewBillPayment|pickLanguage)' apps/till/src/{till-app-guest-bill.test.ts,widgets/test-helpers.ts}` found the existing Pay fixture, browser setup and language picker. Reuse them in one setup local to these cases.
- `rg -n '1024, (768|820)|function toCustomStep' apps/till/src/widgets/guest-bill.test.ts` found the standalone widget checks. Keep this split in the till app suite, where it opens the real docked Pay pane.

## Finish line

Replace the loop in `apps/till/src/till-app-guest-bill.test.ts:982-1066` with three independent cases at each height. Land the separate test-only PR on green current-head CI before resuming #6014’s rebase. Lane F `questions.md` (watcher, 2026-12-14 11:21) says “Split it by step into separate cases, keeping every language and every check, as its own test-only PR on main (no product change).” On rebased #6014, 1024×768 failed at the language-picker click (line 1023) in 15,538 ms with 219 ms left for the click. The 1024×820 case passed in 9,496 ms.

## Three independent steps

Each case mounts a fresh app. Reuse `pageAt(1024, height)`, `loadPhoneFont` and `PHONE_FONT`, the full-height mount, `withReader`, `previewBillPayment`, `mountApp`, `openPay` and the existing cleanup. Keep the two-frame settle, the popover-open wait and real language-picker clicks. Use the same deduplicated `COUNTRY_PACKS` language list as `receiptLanguages` and check the rendered `lang` after each selection. Keep the docked pane checks for exact height and width below 430 px.

1. **`on a 1024×%i till, keeps tip tiles above the foot in every guest language`**. Open Leave tip. In every guest language, check the 24 px heading and every preset and Custom tile’s bottom at or above the foot’s top.
2. **`on a 1024×%i till, fits the empty custom tip keypad in every guest language`**. Open Leave tip and Custom. In every language, check the heading is 22 px at 768 and 26 px at 820, the price input error is `""`, and every keypad key’s bottom is at or above the foot’s top.
3. **`on a 1024×%i till, fits the custom tip keypad with 5 entered in every guest language`**. Open Leave tip and Custom, then press `5` once using the existing bubbling, composed click and settle. Keep the same heading and key checks in every language and require `guestBillLabelsFor(language).customShort` as the price input error.

Estimate about 20–30 net added test lines and zero product lines. Keep every assertion, input, wait and timeout. Scope the diff to this test block and its local setup. Exclude product, fixture, runner and sibling test edits.

## Verification

Use detached worktrees under one `mktemp -d` folder for pinned main and its merge with #6014. Record both SHAs and install with `pnpm install --frozen-lockfile`. Time the original pair three times on main before applying the split. Compare the test files first (identical by `git diff e9cab6fee8 ba6d64f5aa -- apps/till/src/till-app-guest-bill.test.ts`). Apply the same split to both, preserving and noting any intervening changes. Alternate trees for three rounds at each height (set `height=768`, then `height=820`).

```sh
pnpm --filter @waitron/till exec vitest run src/till-app-guest-bill.test.ts \
  --reporter=verbose -t "on a 1024×${height} till, (keeps tip tiles|fits the .*custom tip keypad)"
```

Require three passes per run. Report all 12 runs and per-step medians in the lane log even on green. Identify any consistently slower step. Stop and tell the watcher on a split failure on either tree, including the failing action and remaining click time. Keep #6014 held if only its tree times out. Run the whole file without `-t` on the test branch, record step times and require zero failures. Check assertion and timeout parity and `git diff --check`. Remove each exact scratch checkout with `git worktree remove`, then its empty parent.
