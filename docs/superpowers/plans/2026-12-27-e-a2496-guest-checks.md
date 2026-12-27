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

## Results on 27 December

The watcher cleared this plan at 06:28 and the one A1751 caller at 06:34. At 06:54 the watcher retired the preview-only checks after review showed that boot always supplies table visits. This supersedes step 1's preview exception. A1751 now gives each simulated phone its own visit. The full timing run stays open.

- At `c75c3c0b3b`, the HTTPS test accepted a preview quote from a page with visits. The HTTPS page now gives out no shared pass. A basket without a visit or collection details got 401. In `guest-send.test.ts` the local server refused another table's bill and the next party's bill with 400, and the abandoned bill with 409. No order group was saved. A fresh scan checked the new bill.
- On the same listener one pass got 20 checks, then 429 on check and send. Another pass checked and sent. Replaying a table order returned the same reply and fired one line. A separate local run using the collection lunch fixture accepted 300 checks and 300 sends of the same unpaid order. The next requests got 429 with waits of 53 and 47 seconds respectively. One working order remained. These are box counts. The existing collection test also held two of each kind open and saw the third refused.
- Cloud's `public-gate.ts` reads the body before forwarding it. At Cloud `508e6823c`, `node --test --test-name-pattern='phones that stall' test/public-gate.test.ts` held four uploads open and the upstream saw only the completed request. In Claude’s direct HTTP experiment eight incomplete uploads on the box held all eight places. A ninth check got 429 and succeeded after 4.5 seconds. The watcher left the box's four-second limit alone.
- Chromium failed to show “Order checked” after a simulated 429 before the change. It now retries after one second, keeps the basket when the requested wait is 61 seconds and shows the existing failure on 503. Editing a seated basket during the wait sent quantities 1, 2, 1, 2 before the review fix and 1, 2, 2 after it. Removing the page stopped the retry. A separate local HTTP run saw a timeout after 10 seconds. Claude saw the existing failure message in Chromium at 10.2 seconds.

- At 07:20 the watcher cleared removing the client’s preview pass too. A search for `order.pass` in Waitron and Cloud (`f01a6f78d`) found no remaining sender. In Chromium, removing cancellation produced a second post after the page or basket went away. Restoring it left one in each case.
- With both sets available, View order showed €19.50 for the special menu and €16 for hake. Opening the basket brought those down to €18 and €14 before Send. Each fresh table reached waiter approval at the same total as the corresponding till order. The early display stays in the backlog.

Land-check:
product: 30-120
tests: 100-270
files:
- apps/server/scripts/a1751/flood-measure.ts
- apps/server/src/customer-menu-public-view.ts
- apps/server/src/guest-order.ts
- apps/server/src/guest-order.test.ts
- apps/server/src/customer-menu-public.ts
- apps/server/src/customer-menu-public.test.ts
- apps/server/src/guest-send.test.ts
- apps/server/src/boot.staff-name-switch.test.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/customer-menu-snapshot.ts
- apps/customer-menu/src/customer-menu-page.ts
- apps/customer-menu/src/guest-basket.ts
- apps/customer-menu/src/customer-menu-page-basket.ts
- apps/customer-menu/src/collection-checkout.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-27-e-a2496-guest-checks.md
