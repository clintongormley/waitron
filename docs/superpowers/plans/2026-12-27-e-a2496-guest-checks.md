# A2496 · Four checks before guests order by phone

## Reuse search

- `rg -n 'resolveVisit|waitForPass|takeCollectionPlace|REQUEST_MS' apps/server/src/{guest-send,customer-menu-public}.ts` found the visit check, counts per pass, shared collection places and four-second timer. Keep all four.
- `rg -n 'api/check|postCollection|retryPhoto' apps/customer-menu/src -g '!*.test.ts'` found basket checks use plain fetch. Reuse `postCollection` for busy replies. A2491’s photo retries lack the server’s wait time.
- `git diff HEAD...feat/j-a2407-outside-login -- apps/server/src/account-rate-limit.ts` found A2407 tracks pending checks by connection. Count by visit so reconnecting keeps the count.

## Checks before and after each fix

Record the commit, replies, timings and saved orders here, starting at `c75c3c0b3b`. Use the local HTTPS listener in `boot.staff-name-switch.test.ts`, the seated guests in `guest-send.test.ts` and the built page in workspace Playwright’s headless Chromium. Above load 50 run one suite at a time with `--maxWorkers=2`.

1. **Scan.** Check and send on the scanned bill. Refuse a different table’s bill, a bad pass and a previous party without saving an order. Rescanning works. Test the shared preview pass separately on a visit-enabled page. If accepted there, omit and refuse it there while preserving preview-only checks.
2. **Sharing.** After one signed pass reaches 20 posts, expect 429 and a delay. A second phone at that address can check and send. Measure collection separately. Its check has no visit pass and Pay goes straight to orders. Keep its shared counts pending the watcher’s ruling. No new key or address limit.
3. **Slow phones.** In `customer-menu-public.test.ts` hold all eight places with incomplete bodies. Confirm a fresh request waits or is refused, then succeeds after four seconds while senders remain connected. Confirm no writes. Cover checks and orders on both routes. This measures the box only.
4. **Busy box.** Observe a real 429 on checks and sends. In `customer-menu-app.test.ts` pin automatic retry after the stated delay, stale totals ignored and bounded failure. Use `postCollection` for missing check retries and verify its timeout reaches the existing refusal. Record 503 separately as venue unavailable. Lose a successful reply on each order route and verify the same submission ID, one order and one kitchen dispatch where due.

Fail a focused test before fixing each gap. Remove only verified checks from the backlog. Leave A1751, rollout, Cloud, payments and appearance alone. New words need lane P. Ask before changing limits or exceeding 150 product or 300 test lines.

Land-check:
product: 30-120
tests: 100-270
files:
- apps/server/src/customer-menu-public.ts
- apps/server/src/customer-menu-public.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/boot.staff-name-switch.test.ts
- apps/customer-menu/src/customer-menu-page-basket.ts
- apps/customer-menu/src/collection-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-27-e-a2496-guest-checks.md
