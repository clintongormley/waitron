# A2496 · Four checks before guests order by phone

## Reuse search

- `rg -n 'resolveVisit|waitForPass|takeCollectionPlace|REQUEST_MS' apps/server/src/{guest-send,customer-menu-public}.ts` found the visit check, counts per pass, shared collection places and four-second timer. Keep all four.
- `rg -n 'api/check|postCollection|retryPhoto' apps/customer-menu/src -g '!*.test.ts'` found basket checks use plain fetch. Reuse `postCollection` for busy replies. A2491’s photo retries lack the server’s wait time.
- `git diff HEAD...feat/j-a2407-outside-login -- apps/server/src/account-rate-limit.ts` found A2407 tracks pending checks by connection. Count by visit so reconnecting keeps the count.

## Focused tests on a started local server

On main (`c75c3c0b3b`) and after fixes, start `guestApp` with `serve` as in `guest-send.test.ts`. Open the built menu in headless Chromium. Record replies, timings and orders for each case.

1. **Scan** (`guest-send.test.ts`). Check and send succeed for this visit. Another table’s bill gets 400, a bad pass 401 and the previous party’s pass 410. No refused order is saved. Rescanning works.
2. **Sharing** (`customer-menu-public.test.ts`). For table and collection checks, exhaust one visitor’s allowance. Only that visitor gets 429 with the remaining seconds. Another on the same address can check and send.
3. **Slow phones** (same suite). Trickle checks and orders past four seconds. Reading stops, nothing is saved and fresh requests succeed before the phones disconnect.
4. **Busy box** (`customer-menu-app.test.ts`). Force 429 on a basket check and both order routes. The page retries automatically after `Retry-After` and ignores stale totals. Lose a successful reply. Reusing the same submission ID leaves one order and sends dishes once where due.

**Watcher decision.** Collection Pay goes straight to orders. The separate collection check takes no pass. I recommend a short-lived browser key for that check only. Never count by address or lower the shared limits.

Fix only reproduced failures, failing test first. Rerun before removing each backlog check. Keep A1751 separate. No rollout, Cloud, payment or look changes. New words need lane P. Take conflicts or growth beyond 150 product or 300 test lines to the watcher. Use the landing gate.

Land-check:
product: 30-120
tests: 100-270
files:
- apps/server/src/customer-menu-public.ts
- apps/server/src/customer-menu-public.test.ts
- apps/server/src/guest-send.test.ts
- apps/customer-menu/src/customer-menu-page-basket.ts
- apps/customer-menu/src/collection-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-27-e-a2496-guest-checks.md
