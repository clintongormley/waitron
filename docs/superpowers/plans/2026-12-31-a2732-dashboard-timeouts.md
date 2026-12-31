# A2732: the Dashboard never waits for ever for the box, and Check card payments answers properly

Planned from main at `eb039e1bc5`. Two pull requests: the limits (tasks 1a, 1b, 2), then Check card payments and Keep as tip (tasks 3, 4, 5). No filing change, no new sentence, no guide change. Nothing is sent twice by itself.

**Need.** Reads give up after 30 seconds (`packages/dashboard-kit/src/request.ts:54,118–121`); sends wait for ever. A box that takes a request and never answers leaves Record confirmed outcome locked and spinning. Simplest fix: extend the limit that exists, and lengthen it only where the box can really take longer.

## Reuse search

Searched `createRequest`, `timeLimitMs`, `READ_TIME_LIMIT_MS`, direct `fetch`, both no-answer codes, `ListRefusalActions`, `submitOnEnter` and `savableAtOpen` across the Dashboard and the module clients. Everything needed exists: `createRequest`'s own limit, `isUnreachableReadError`, `CheckListRead.load`, `ListRefusalActions`, `submitOnEnter`, `wt-button`'s `loading`. Test helpers to reuse: `hangingFetch` and `track` (`request.test.ts`), `answersAfter` and `track` (`apps/dashboard/src/api/client.test.ts`), `never` and `hold` (`payments-screen.bill-recovery.test.ts`). The till's `stalled-read.ts` belongs to another app, so it is not imported.

## Current design

No approved frame draws this page's waiting or refused states; the written rules decide.

- **Spinner:** "the label stays and a small spinner leads it; the button ignores presses but keeps focus" (`DESIGN.md:510–511`).
- **Refusal:** "a save refused after its window closed" is "the floating red box" (`DESIGN.md:1490`; look at `:1493`; owner, 13 Dec 2026, always floating 10 and 22 Dec). While the window is open it stays the red line above the buttons (`:1492`).
- **Grey button:** "A form nobody has changed yet keeps its button greyed" (`DESIGN.md:693`; `:485–486`, owner, 7 Oct 2026). The sibling form does the same: "Record payment opens grey and outlined" (`docs/design/dashboard-money.md:70`).
- **Enter:** neither `DESIGN.md` nor `dashboard-money.md` has a rule for it. `docs/developers/design-system.md:3780` has: "Enter should perform the same action as its submit button", keeping its "disabled binding". So Enter presses Record, and **does nothing while Record is grey**.

**Pieces used.** `wt-button`, `wt-dialog`, `wt-form-actions`, `ListRefusalActions` (draws `wt-banner`), `submitOnEnter`, `CheckListRead`, `dashboardReadNotice`.

**The four reported points, checked by reading main (nothing run on the page):**

| Point | Main today | Do |
| --- | --- | --- |
| Reread after a lost reply | Check, Refund the rest and Retain already read again (`payments-screen.ts:1173`, `#releasePartial`). Record confirmed outcome and Record outcome do not (`:1260`, `#recordHeld`) | Fix the two Record actions |
| Spinners | Refresh has none (`:1589`); Check closes its window and only greys the rows (`:1146`) | Fix both |
| Refusal after the window closed | Red line above Refresh (`:1587`) | Fix |
| First press marks empty fields | **Dropped:** already so once anything has changed; unchanged is grey by rule | Nothing |
| Enter | Not bound in either window | Fix |

## The limits

**Default: 30 seconds for every send, the same constant as reads.** Every route traced and not listed below only uses the database, answers at once (202), or is bounded by the server under 30 s (host changes 20 s, clock set about 24 s, address lookup and problem reports 8 s). One exception keeps 30 s: linking or signing in with Google waits on Google with no server limit (`google-oidc.ts:17`). GET file downloads keep no limit, as now. Explicit limits already in the code stay.

| Requests | Server's own limit | New limit |
| --- | --- | --- |
| Any other send that returns a file (`as` set) or uploads one (`FormData`): invoice PDFs, customer copy, recovery pack, images. Set once, in `createRequest` | A write and one file | 120 s (`BOX_WORK_LIMIT_MS`) |
| Old-box data; the accountant and configuration exports | Old box 120 s then up to 64 MiB; exports none | 10 min (`FILE_TIME_LIMIT_MS`) |
| Backup apply, disable, rotate; live copy save, test, remove, restart; recovery pack `received` and `used` | Probe 30 + 10 s, live-copy probe 60 s (`stream-api.ts:119`), disk key write 65 s (`box-host-client.ts:595`), queued behind other backup writes | 120 s (`BOX_WORK_LIMIT_MS`) |
| Cloud: refresh, start, check, complete, revoke, `replacement/*`, remote access, outside dashboard, sign-in start, owner recovery | 8 s an exchange, up to 7 in turn | 120 s |
| Handover start; Servers remove and clear; email settings test and remove (it queues behind other Cloud work), failed email retry and resume; cancel shutdown; free space | 30 + 5 s and a write; live-copy reload; SMTP 30 s; the last two unbounded | 120 s |
| SumUp connect, pair, delete; reader delete and adopt; partial refund release and retain; order refund and keep as tip; Check with provider on a bill payment | 20 s a call, two in turn; refunds 10 s plus 10 s for each earlier counted refund; a Stripe check can take 750 s | 50 s (the existing constants) |
| Stripe connect, Stripe reader add | 80 s × 3 tries plus pauses = 250 s (`payments-stripe/src/card-provider.ts:48`) | 260 s |
| Backup check with the master key (its window has Cancel, which stops it; not the server's maximum) | 15 min a call by default, two tries, a list and a download for each place (`backup-config.ts:56`) | 2 h |

**Why Check stops at 50 s although Stripe can take longer.** Its window has closed and the whole page is grey while it waits, with no Cancel, so 750 s would be the fault this item removes. At 50 s the page says it stopped waiting, never that the check failed (watcher, 31 Dec 2026), and reads the lists again. The box carries on, and refuses a second Stripe check meanwhile as `ambiguous` (`payments-stripe/src/provider.ts:433`).

## Tasks (test first in each)

**Pull request 1.**

**1a. The long limits, while sends still have no default.** *Red:* in `client.test.ts`, one `it.each` over the table: still waiting 1 s before its limit, failed at it as `connection.timed_out`. Same for the Stripe and SumUp clients; `markPackUsed` returns false at 120 s.
*Change:* two constants in `request.ts`, exported from `index.ts`; `replacement-pack.ts:48` gains `signal: AbortSignal.timeout(...)` and keeps every other option; `recovery-pack.ts:119`; `apps/dashboard/src/api/{backup,cloud,servers,payments,orders,email-theme}-api.ts` and the export calls; the Stripe and SumUp `client.ts`. One shared method, `boxWork`, passes the two-minute limit.

**1b. The default.** *Red:* in `request.test.ts`, replace "puts no limit on a write" with: a POST, PUT, PATCH and DELETE whose fetch never answers each fail at 30 s as `{ code: "connection.timed_out" }`, called once; the same for a body that stalls; a file-returning POST and a `FormData` POST wait 120 s; GET downloads still have no limit.
*Change:* the rule at `request.ts:118–121` and its comment at 26–34; correct the comment at `apps/server/src/stream-api.ts:115–117`, which says sends have no limit. The assertions below stay as written: one shared test helper (`packages/dashboard-kit/src/testing/ignore-send-signal.ts`, the watcher's suggestion of 31 Dec) accepts the added signal on a send and still compares every other key.

**2. Two screens that know only `connection.failed`.** *Red:* an upload failing with `connection.timed_out` offers Retry with the same words as `connection.failed`; a handover start that times out shows only `servers.handover_reconnect`. *Change:* `packages/media/src/dashboard/image-upload-results.ts:46,49` and `apps/dashboard/src/screens/servers-screen.ts:847` use `isUnreachableReadError`. An upload is matched by content, so Retry adds no second image. Third, in `apps/dashboard/src/widgets/order-detail-dialog.ts` (found in review): *Red:* Keep as tip or Check again gets no answer, and the old balance stays. *Change:* read the balance again and keep the refusal. No other screen that tests for `connection.failed` on a send misses the second code (every use of both codes was read; `diagnostics-screen.ts:722` is a read).

**Pull request 2.**

**3. Check card payments: lost reply and Enter.** *Red:* with a real `DashboardApi` over a fetch that answers the lists and never answers the outcome, after 30 s the outcome was sent once and the list was read again. Then for a bill payment, bill refund, tender refund and held payment: (a) row still listed: window open, fields kept, the no-answer sentence on its red line, Record usable; (b) row gone: window closed, and the existing `bill.payment_not_stuck`, `bill.refund_not_stuck`, `tender.refund_not_stuck` or `payment.hold_not_found` sentence, which claims no outcome; (c) reread failed too: window stays as in (a), with the page's "Can't reach the box." panel. Enter in note or PIN sends once; in the unchanged form it sends nothing.
*Change:* in both `catch` blocks, when `isUnreachableReadError(error)` or the code is `server.internal` (a gateway's failure page), stay busy, `load(true)` that list, then decide. A second press is safe: the box refuses a row already recorded. Bind `submitOnEnter` on both windows. A change to the outcome, note or PIN clears the red line above the buttons; a refusal under a field stays until that field changes (`DESIGN.md:1492`).

**4. Check card payments: spinners and the floating box.** *Red:* Refresh spins from its press until the lists answer, and not for a list's own Try again; the pressed row's Check spins and keeps focus until the answer while the other rows are grey, then Refresh spins until the newest read of the lists ends; after a definite answer the row buttons stay grey until the lists are read; a refusal with its window closed is in `wt-banner` directly under the heading of the pressed row's list (under that list's own failed-load panel when it shows), or just below Refresh list when that list is not drawn; ✕ clears it and focuses the heading, and opening either window (`:1098`, `:1271`) or pressing a partial refund action (`:1924`, `:1936`) clears it; the pressed row stays drawn until the answer even when a reread leaves it out, as the box does while it checks a refund (`payments-refunds-routes.ts:122,210`; the test rereads without the row during the check); a refund whose Check has no confirmed outcome (no answer, a gateway's failure page, `*_outcome_unconfirmed` or `*_not_stuck`, which the box also gives while it checks the refund) stays drawn until its refusal is cleared, then the lists are read again, while a refund done or refused for good goes as its list says; the in-place sign-in button stays, beside Refresh list; a success stays the plain status line.
*Change:* `payments-screen.ts`, its styles and the new `check-list-rows.ts`. Refresh also clears the floating box. The Check window still closes on the press, as `bill-recovery.test.ts:534` requires, so a slow provider does not hold a window open. Existing refusal assertions keep their text and alert role and look inside the banner. Pictures in both themes at 390 px and desktop, then the screen read and lane P.

**5. Keep as tip with no answer** (the watcher, 31 Dec 2026, 17:21; `docs/design/dashboard-money.md`, "Refusals"). *Red:* in `order-detail-dialog.unsaved.test.ts`, a Keep that times out shows "The box did not answer." with Check again in place of Refund and Keep, also when the window was closed meanwhile; nothing is sent until Check again is pressed, which sends the same request with the same id, as a refund's does; a reopened bill drops it. Until the answer fails, the Keep button stays.
While it waits, Keep keeps its label and focus and shows its spinner, a second press sends nothing and only Refund and Use tip are grey; when the focused Keep button goes, after a success or for Check again, focus moves to the window's heading. A Keep already seen kept when its reply is lost shows no refusal and no Check again. Check again on a card refund already sent, when the connection gives no reply, says "The box did not answer." too.
*Change:* `order-detail-dialog.ts` and `order-money.ts`: the refund's `#unanswered` state also holds a Keep. No new sentence. When the reread shows the tip was kept, Check again goes and the red line is empty, as after a refund; task 2's assertion in `order-detail-dialog.test.ts` changes to require that.

**Meeting lane F's A2710** (`feat/f-a2710-deposit-check`, not on main). It changes `#renderBillRow`'s two buttons and `toCheck`, beside task 4's Check spinner. It also keeps a recorded refund listed with `correctionOpen`. Whoever lands second makes "row gone" in task 3 mean "gone, or `correctionOpen`", with a test.

**Assertions the helper covers** (measured: default switched on in a throwaway copy, request tests run, 101 tests failed): `apps/dashboard/src/api/client.test.ts` 75, `attendance.test.ts` 1, `own-attendance.test.ts` 1, `email-settings.test.ts` 1; `apps/dashboard/src/public-module-page.test.ts` 1; `packages/dashboard-kit/src/request.test.ts` 3 (one is the test task 1 replaces); client tests in `adjustments` 5, `bookings` 9, `venue-service` 5. No failures in the staffing, workforce, media, SumUp, fiscal and setup request tests run.

**Assertions that gain the longer limit as a last argument** (14, every existing value unchanged): Stripe's `stripe-add-reader.test.ts` and `stripe-connect-form.test.ts`, SumUp's `sumup-add-reader.test.ts` and `sumup-connect-form.test.ts`.

**File sizes** (`scripts/product-file-size.test.ts`; 1,000 unless a cap is given): `payments-screen.ts` 2,748 of 2,750; `order-detail-dialog.ts` 1,000 of 1,000; `order-money.ts` 638; `check-list-rows.ts` 83; `servers-screen.ts` 1,444 of 1,500; `servers-api.ts` 635; `orders-api.ts` 475; `backup-api.ts` 448; `payments-api.ts` 420; `cloud-api.ts` 337; `stream-api.ts` 332; `email-theme-api.ts` 229; `request.ts` 210; `image-upload-results.ts` 188; `recovery-pack.ts` 153; SumUp client 102; `replacement-pack.ts` 59; Stripe client 45. No cap rises.

**Staff guides.** None describes a spinner, a refusal's place, Enter or a lost reply on this page (English read, `table-service.md:1688–1703`, `card-readers.md:35`), so none of the five changes.

## Sends with no id that makes a second send safe

The Dashboard never repeats any of these by itself.

- **Money, no id; the box's own state refuses or absorbs a repeat (read, not run):** Check on a bill payment, bill refund, tender refund or order refund; Record confirmed outcome (bill payment, bill refund, tender refund); Record outcome (held payment); partial refund release and retain; booking give-back, cancel and no-show (they name the payments shown); new purchase invoice (supplier, number and issue date are unique together); fiscal retry and remedy.
- **Money, with an id, so safe:** order refund, booking payment (`submissionId`), invoice deliveries (`requestKey`). Keep as tip has an id too, and Check again after no answer sends the same one; if the first was saved, the box refuses the second because the overpaid amount has changed (`apps/server/src/bill-overpaid.ts:133,157`).
- **A repeat makes a second one:** every print (reprint, resend, test print, test page, sample receipt, equipment label, table codes, drawer close and category reports) and Test drawer, which opens it again; Add for products, categories, units, menus, sections, themes, access roles, staff, stations, courses, departments, zones, table types, floor plans, periods, special days, option and extra lists, device profiles, printers, rule profiles, adjustment reasons, shifts, swaps, absences and bookings, unless a unique name refuses it; copies and duplicates; invitation, reset and test emails.
- **A repeat sets the same thing again:** saves, deletes, switches and orderings.

## Pull request 1: limits

Land-check:
product: 120-190
tests: 300-370
files:
- docs/superpowers/plans/2026-12-31-a2732-dashboard-timeouts.md
- packages/dashboard-kit/src/request*.ts
- packages/dashboard-kit/src/replacement-pack*.ts
- packages/dashboard-kit/src/recovery-pack*.ts
- packages/dashboard-kit/src/index.ts
- packages/dashboard-kit/src/testing/ignore-send-signal*.ts
- packages/payments-stripe/src/dashboard/client*.ts
- packages/payments-stripe/src/dashboard/stripe-*.test.ts
- packages/payments-sumup/src/dashboard/client*.ts
- packages/payments-sumup/src/dashboard/sumup-*.test.ts
- packages/media/src/dashboard/image-upload-results*.ts
- packages/media/src/dashboard/image-library*.test.ts
- packages/adjustments/src/dashboard/client.test.ts
- packages/bookings/src/dashboard/client.test.ts
- packages/venue-service/src/dashboard/client.test.ts
- apps/dashboard/src/api/*.ts
- apps/dashboard/src/public-module-page.test.ts
- apps/dashboard/src/screens/modules-screen.unsaved.test.ts
- apps/dashboard/src/screens/servers-screen*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- docs/backlog/self-service-refusals.md
- apps/server/src/stream-api.ts

## Pull request 2: Check card payments

Sizes cleared by the watcher, 31 Dec 2026, 18:53 (`questions.md`).

Land-check:
product: 110-270
tests: 330-580
files:
- docs/superpowers/plans/2026-12-31-a2732-dashboard-timeouts.md
- apps/dashboard/src/screens/payments-screen*.ts
- apps/dashboard/src/screens/check-list-rows.ts
- apps/dashboard/src/screens/payment-attestation.unsaved.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/dashboard/src/widgets/order-detail-dialog.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.unsaved.test.ts
- apps/dashboard/src/widgets/order-money.ts
