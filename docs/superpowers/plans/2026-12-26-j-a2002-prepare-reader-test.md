# A2002-REST · Test a SumUp reader in Prepare · feat/j-a2002-prepare-reader-test

## Reuse search

- `rg -l 'ReaderCheck|reader-check|simulator_banner|onboardingIntent' apps/dashboard/src apps/server/src/payments* packages/payments*/src`. Extend the [#5908 plan](2026-12-12-i-a2002-prepare-reader-check.md)’s GET and POST at `/management-api/payments/readers/:id/check`. Keep its permissions, money checks, one test per reader at a time and refund rules. The till’s refund requires a sale.
- Reuse `packages/ui/src/ticking-clock.ts` for passive reads as in SumUp’s `dashboard/sumup-add-reader.ts`. Close stops reads and leaves the test running. Ignore late replies on reopening.

## Current design

- [DESIGN.md, Card readers](../../../DESIGN.md#current-drawings) and [A1854 parts 1–2](../specs/2026-12-04-a1854-card-readers-design.md), `r1` and `r5`, approved 4 December 2026. Keep Delete last (13 December).
- Lane P’s `~/waitron-campaign-p/designs/a2002-rest/design.md`, “What a person sees”, frames `1-menu` to `8-refused`, supersedes lane I’s 13 December drawings. Owner, 26 December 13:07, “Yes, build it (Recommended)” (J’s `questions.md`, `desk/done/20261226-0228-j-a2002-test-reader.md`).

## Pieces used

- `dashboard-app.ts` passes `onboardingIntent` to `screens/payments-screen.ts`. In `widgets/reader-list-columns.ts`, add **Test…** (`menu-check`) after Details in `wt-row-actions` only in Prepare on active, paired SumUp readers with connected accounts. Grey it offline. Keep `payments.simulator_banner` for Demo and Prepare without eligible readers. When any reader offers Test… (even greyed), select a separate key for “Order payments are simulated. Testing a card reader charges a real card.”
- `widgets/reader-check-dialog.ts` uses `wt-dialog`, `wt-form-actions` with `formMessage` and `wt-button` from `packages/ui/src/components/`, plus `widgets/status-dot.ts` and `widgets/dashboard-read-notice.ts`. Use `detailRow` and `detailListStyles` in `packages/ui/src/detail-list.ts` for both windows, replacing the local rows in `reader-details-dialog.ts`. Check Details spacing and accessibility too. Use `formatMoney` (`packages/shared/src/money-format.ts`) and `formatRecentMinute` (`date-utils.ts`).

## One window, one PR

**Card readers → Bar ⋮ → Test…** reads progress or the last result via `api/payments-api.ts`. If idle, **Test Bar?** “This charges €1.00 to the card you tap on Bar, then refunds it. SumUp may keep a fee.” Cancel closes. Only **Charge €1.00** posts `confirmed: true` once. “Tap your card on Bar.” becomes “Refunding €1.00…” once SumUp confirms the charge.

| Bar test · always show start time and Close | Rows beside Time |
|---|---|
| **Bar works.** | Charge €1.00, Refund €1.00 |
| **SumUp has not confirmed the refund.** | Charge €1.00 and SumUp’s short number if available. No refund button. |
| **SumUp has not confirmed the €1.00 charge. If it went through, it has not been refunded.** | None |
| **Nothing was charged.** Add “SumUp could not be reached.” only when known before checkout. | None |

**Test again…** returns to the warning (filled only after refusal, otherwise outlined). Show a refused POST’s `codeMessage` above the buttons. After a lost reply read first, never resend. Failed reads get the in-window panel. **Try again** repeats only GET.

## Checks for the build · failing first, then passing · no real payments

- [ ] Watcher 02:26, J’s `questions.md`, “all three yes”. In `card-provider.ts` add an optional `onCharged()` callback and optional result fields `transactionCode` for a confirmed charge and `cause: "unreachable"` for refusal. In `prepare-reader-check.ts` signal once on verified payment before refund. Mark only known network failure or timeout before `getReader` receives a response. Distinguish it at `sumup-client.ts`’s `send` boundary because `getReader` can also throw on HTTP or malformed data. In `prepare-reader-check.test.ts` verify those distinctions, lost checkout replies, short code separate from `reference`, one checkout and unchanged refund sends including the balance retry. In `payments-api.test.ts` check the route’s running answer adds `startedAt` and then `charged: true` during the refund wait. Finished keeps that start time.
- [ ] `dashboard-app.test.ts` checks Prepare reaches Card readers. `payments-screen.test.ts` checks exclusions, offline and notice. `reader-check-dialog.test.ts` intercepts requests, checks both phases, four results, missing number and refusals, and counts POSTs across Cancel, reopening, lost replies and retries. Run singly with `--maxWorkers=2`.
- [ ] Write screens and guides in English, Spanish, Catalan, Valencian and Galician. Include Basque preview screen words. Explain in guides that restarting clears results and may interrupt a refund. Keep Stripe separate in `docs/backlog.md`. PR `Design rule change:` covers Test…, window and notice words. Obtain lane P’s pass on phone, desktop, both themes, long names and Galician before requesting landing.

Land-check:
product: 300-480
tests: 140-260
files:
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/api/payments-api.ts
- apps/dashboard/src/screens/payments-screen.ts
- apps/dashboard/src/screens/payments-screen.test.ts
- apps/dashboard/src/widgets/reader-list-columns.ts
- apps/dashboard/src/widgets/reader-details-dialog.ts
- apps/dashboard/src/widgets/reader-details-dialog*.test.ts
- apps/dashboard/src/widgets/reader-check-dialog*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/card-readers.ts
- apps/dashboard/src/i18n/strings/card-readers-gl.ts
- apps/dashboard/src/i18n/strings/card-readers-eu.ts
- apps/server/src/guide/*/card-readers.md
- apps/server/src/payments-reader-check-routes.ts
- apps/server/src/payments-api.test.ts
- packages/payments/src/card-provider.ts
- packages/payments-sumup/src/prepare-reader-check*.ts
- packages/payments-sumup/src/sumup-client.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-26-j-a2002-prepare-reader-test.md
