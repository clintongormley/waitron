# Lane F · Split the guest-tip browser test

## Reuse search

- `rg -n 'function (mountApp|openPay|pageAt|resetPage|loadPhoneFont)|const (withReader|previewBillPayment|pickLanguage)' apps/till/src/{till-app-guest-bill.test.ts,widgets/test-helpers.ts}` found the existing Pay fixture, browser setup and language picker. Reuse them in one setup local to these cases.
- `rg -n '1024, (768|820)|function toCustomStep' apps/till/src/widgets/guest-bill.test.ts` found the standalone widget checks. Keep this split in the till app suite, where it opens the real docked Pay pane.

## Finish line

Replace the loop in `apps/till/src/till-app-guest-bill.test.ts:982-1064` with three independent cases at each height. Land the separate test-only PR on green current-head CI before resuming #6014’s rebase. Lane F `questions.md` (watcher, 2026-12-14 11:21) records the hold. On rebased #6014, 1024×768 failed at the language-picker click (line 1023) in 15,538 ms with 219 ms left for the click. The 1024×820 case passed in 9,496 ms.

## Three independent steps

Each case mounts a fresh app. Reuse `pageAt(1024, height)`, `loadPhoneFont` and `PHONE_FONT`, the full-height mount, `withReader`, `previewBillPayment`, `mountApp`, `openPay` and the existing cleanup. Keep the two-frame settle, the popover-open wait and real language-picker clicks. Use the same deduplicated `COUNTRY_PACKS` language list as `receiptLanguages` and check the rendered `lang` after each selection. Keep the docked pane checks for exact height and width below 430 px.

1. **`guest-tip tiles at 1024×%i`**. Open Leave tip. In every guest language, check the 24 px heading and every preset and Custom tile’s bottom at or above the foot’s top.
2. **`guest-tip empty custom at 1024×%i`**. Open Leave tip and Custom. In every language, check the heading is 22 px at 768 and 26 px at 820, the price input error is `""`, and every keypad key’s bottom is at or above the foot’s top.
3. **`guest-tip typed 5 custom at 1024×%i`**. Open Leave tip and Custom, then press `5` once using the existing bubbling, composed click and settle. Keep the same heading and key checks in every language and require `guestBillLabelsFor(language).customShort` as the price input error.

Estimate about 20–30 net added test lines and zero product lines. Keep every assertion, input, wait and timeout. Scope the diff to this test block and its local setup. Exclude product, fixture, runner and sibling test edits.

## Verification

Apply the identical test diff to pinned `origin/main` and to #6014 rebased onto that main in separate disposable checkouts. Record both base SHAs and run `pnpm install --frozen-lockfile` in each. Set `height=768` and then `height=820`, running the command three times per height per tree, serially on the same machine.

```sh
pnpm --filter @waitron/till exec vitest run src/till-app-guest-bill.test.ts \
  --reporter=verbose -t "guest-tip (tiles|empty custom|typed 5 custom) at 1024×${height}$"
```

Expect three passing cases per invocation. Record status and milliseconds per case for all 12 runs, including the failing action and remaining click budget when reported. If only the combined tree still times out, stop and send the watcher the timings with #6014 held. If main fails, resolve it before landing. Run the entire file on the test-only branch with `pnpm --filter @waitron/till exec vitest run src/till-app-guest-bill.test.ts --reporter=default` and require zero failures. Check `git diff --check` and the diff for assertion and timeout parity before finishing the PR.
