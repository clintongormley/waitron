# A1998 · Galician for My schedule and Department transfers

## Reuse search

- `git show --stat e120d78f9c91aeb0691ffb9f2525af4f34984000` and `rg -n 'ScheduleAndTransfer|help.more.transfers' apps/till/src/i18n scripts/staff-catalogues.test.ts` find the topic map, help, refusals and checks to extend from [#6012](2026-12-14-i-c125-4b-2-schedule-departments.md). Keep the seven existing Galician topic keys in `strings/{floor,sign-in}.ts`. Match *traspaso*, *Volve ao Mostrador*, *Téntao de novo*, *Cargando…*, *Garda* and *Pecha* where those actions recur.
- Searching `formatScheduledShift|formatDateRange|formatRecentMinute|firstReadNotice` in `till-schedule-screen.ts` and `department-transfers.ts` finds existing formatters and read notices to reuse.

Stage Galician (`gl-ES`) for previews of My schedule and Department transfers under [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan). The watcher named this cut in Lane E’s `questions.md` at 17:45 on 14 Dec 2026. Lane K enables the language after the A1998 release checks in `d312e56fac:docs/superpowers/plans/2026-12-11-h-a1998-galician-till.md`.

Claude reviewed the plan, and the watcher cleared it at 19:44 on 14 Dec 2026. The watcher added three help changes. Spell out «Unha quenda de pratos en espera» in `help.order.send`, translate `help.deferred_close` and `help.give_money_back`, and include `gl-ES` in the correction-help check.

The watcher cleared two wording changes at 20:00 on 14 Dec and refined them at 20:24. Use «quenda de pratos» for the no-course option and «rolda» for the Counter refusal shown when the till cannot read the order again after sending its round.

The failure previews showed the shared Retry action in English. At 20:34 the watcher cleared the three Galician read labels in the shared UI catalogue for this cut, with a catalogue test and a translation review before release.

## Current design

- Both screens follow [Current drawings](../../../DESIGN.md#current-drawings) and its [built-screen rule](../../../DESIGN.md#screens-with-no-approved-drawing) (owner, 7 Dec). Schedule keeps the till top bar (§14.2, owner, 26 Nov, carried into [Round 10](../specs/2026-12-02-one-of-each-ui-design.md#round-10--tabs-switches-and-top-bars-a1811) on 2 Dec), edge-to-edge layout (owner, 7 Dec, #5432), sticky Back (watcher, 13 Dec, #5912) and [Counter label with a full spoken name](../../../DESIGN.md#top-bar-and-title-row) (watcher, 14 Dec, #6012).
- Transfers uses the [Couldn’t load](../../../DESIGN.md#couldnt-load) `option-F.png` version A (owner, 2 and 7 Dec) with #5913’s 13 Dec placement and Save rules. Follow the [refusal rules](../../../DESIGN.md#refusal-line) for wording (owner, 5 Dec) and placement (owner, 13 Dec).

## Pieces used

- `apps/till/src/screens/till-schedule-screen.ts` keeps `wt-top-bar`, its lists, `wt-combobox`, `wt-input`, `wt-button`, `wt-form-actions`, `formatScheduledShift` and `formatDateRange`.
- `apps/till/src/widgets/department-transfers.ts` keeps `wt-dialog`, its lists, `wt-combobox`, `wt-textarea`, `wt-button`, `wt-form-actions`, `order-counts.ts` and `formatRecentMinute`. Both use `widgets/first-read-notice.ts`, existing empty states and field and form refusals.

## Build and verify

1. Follow [C125’s sourced-wording process](../specs/2026-11-30-c125-regional-languages.md#producing-and-checking-words). Record shift and absence terms in that spec for Lane K to reuse. Distinguish *quenda* for work shifts from the order’s *quenda de pratos*. In `scripts/staff-catalogues.test.ts`, reuse `tillScheduleAndTransfers` and `tillScheduleAndTransferCodes` for Galician parity. Check transfer help with `checkWords` and the screen’s *traspaso* term.
2. Extend “shows Back and time-off statuses in %s” in `apps/till/src/screens/till-schedule-screen.test.ts`. Check requested, approved and rejected and Back’s fit and spoken name at 390 px. In `apps/till/src/widgets/department-transfers.sender.test.ts`, extend the existing department refusal case. Check the field label, the venue’s supplied name `Restaurant` and the refusal under the field for `restaurant` (including *mostrador*) or above the buttons for `deli`. Use independent expected wording and restore the locale after each case.
3. Run both commands and see the missing entries and English fallback fail first. Add the 79 missing keys to `galicianScheduleAndTransfers` in `apps/till/src/i18n/strings/schedule-and-transfers.ts` and wire it into `strings.ts`. Add the eight #6012 refusals to `codes.ts` and `help.more.transfers` to `help-strings.ts` alongside it. Rerun both checks.

   ```sh
   pnpm exec vitest run scripts/staff-catalogues.test.ts
   pnpm --filter @waitron/till exec vitest run src/screens/till-schedule-screen.test.ts src/widgets/department-transfers.sender.test.ts
   ```

4. Capture both screens for Lane P in light and dark at 390 and 1440 px, including shift cover, absence status with Back, sent and incoming transfers, and a receiving-desk refusal. Update `docs/backlog.md` and `docs/backlog/languages.md` with what is staged and the remaining topic groups below. Budget three hours to PR, around 100–125 product lines and 25–45 test lines plus docs. Land with Lane P clearance and green CI on the current head.

## Remaining work for watcher placement

The Lane E audit (`receipts/a1998/schedule-transfers/release-coverage.json`) on base `3d1f160953fe6c0e7dd51c17302169a017721114` found 349 of 2,920 English keys missing Galician text. Of these, 279 have Catalan text. After staging 39 `schedule` and 40 `department_transfer` keys, the audit against `a5ccc1f006` plus this change found 270 of 2,921 English keys without Galician text. Of these, 200 have Catalan text.

| Area | Key counts |
| --- | --- |
| Discounts and adjustments | `discount_check` 63, `bill_discount` 14, `discount` 12, `adjust` 24, `comp` 5 |
| Equipment and devices | `equipment` 30, `device_sheet` 8 |
| Bills, parties and service | `copied_bill` 15, `cancel` 12, `cancel_below_paid` 4, `party` 7, `service_zone` 3, `departure`, `profile` and `refusal` 1 each |

The other 70 keys are missing in both languages. Main groups are problem reports (19), departure (11), Counter check (9), manager PIN (7), profile (6), account visit (5) and seven smaller groups (13).

The updated audit found 64 refusal rows without Galician. Bill (15), adjustments (10), groups (6), fiscal (4), line recall (4) and menu periods (3) account for 42. The missing help lines are `help.more.equipment` and `help.more.profile`. Deferred payment help names the Dashboard page and export action in both current session-default languages. Update both labels when the Dashboard has Galician for those controls. Release work includes four built-in role names and the guide-anchor and same-name role checks. The role check waits for Lane K’s Galician names.
