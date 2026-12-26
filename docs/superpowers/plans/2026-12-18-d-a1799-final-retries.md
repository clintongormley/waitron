# A1799 · Retry failed Dashboard reads without losing your place

## Reuse search

A1799 · Dashboard at `05958b9885`. Checked [backlog](https://github.com/clintongormley/waitron/blob/caecc8748987cf065349571cbcbb51fb02a23284/docs/backlog/architecture.md#a1799-one-of-each-round-2-loading-couldnt-load-nothing-here), [PR 4](2026-12-17-d-a1799-other-modules.md) and Lane D’s `receipts/a1799-{pr4,final}/ledger.md`. Searched Dashboard and packages for `firstReadNotice|onConnectionFailure|PanelRetry|panelReadFailure|wt-preview-retry`.

- Keep both device lists’ retries (`devices-screen.ts:2367`, `device-profiles-screen.ts:2178`). Correct the stale backlog wording.
- Extend Venue’s connection callback for Business. Use that pattern for child reads and `screens/panel-retry.ts` when the button moves. Use dashboard-kit’s `panelReadFailure` only for Printers. Group only unreachable reads on Sales (existing check at line 509), Payments (list at line 2356) and Email. Keep each list’s own message for other failures.

## Current design

- [Owner-approved drawings](../../../DESIGN.md#current-drawings), 2026. [Round 2 §1–3](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799), A in `option-{L,F,E}.png` (2 Dec). [One shared panel](../../../DESIGN.md#couldnt-load) (7 Dec), one per page (10 Dec, [decisions](../../developers/design-decisions.md#couldnt-load)).
- Menus desktop list, editor 6/7/9 §6 and Customer menu §2 (24 Nov, `sharing-*` 28 Nov), Business 1/4 §4.2 (29 Nov), Printers p4/p5 §1 (1 Dec), Devices m1–7 parts 3–4 and Device profiles `equip` §3 (4 Dec), Account settings d2/d2b/d3 §5 (11 Dec). Phone rows (7 Dec) replace p3 (10 Dec) and Menus’ phone table (#5870, 12 Dec). Keep main’s undrawn layouts.

## Pieces used

- Dashboard’s `widgets/{first-list-read,dashboard-read-notice}.ts`, `api/query-controller.ts` and `packages/dashboard-kit/src/codes.ts` handle loading, retries and connection errors.
- Reuse `packages/ui/src/{first-read-notice,empty-read-message,i18n/read-state-strings}.ts` and `components/wt-{placeholder,data-table,button,modal,dialog,tabs,disclosure,card,date-range-filter,input,combobox,form-actions}.ts`. Keep rows, refusals and `packages/shared/src/{date-time,money-format}.ts` formats.

## One pull request per row

Estimate additions plus deletions. Under `apps/dashboard/src/`, names mean `screens/*.ts`, W means `widgets/`. Bold names include sibling `.test.ts` suites.

| Area | Product lines | Test lines | Files and browser checks |
|---|---:|---:|---|
| Devices | 150 | 125 | **devices-screen**, W/device-pairing-fields. Keep Add feedback in the widget. Retry Add’s address and join requests and Edit’s reader choices. Keep newer requests, profile changes and permission refusals. Never restart pairing. |
| Device profiles | 145 | 120 | **device-profiles-screen**, W/device-profile-equipment. Fail receipt or A4 printers, readers and zone choices in Create and Edit. Retry above the draft. Keep assignments and Save errors. |
| Account settings | 75 | 90 | **profile-screen**, profile-screen.styles, new profile-read.ts. Keep styles in the stylesheet. Replace Reload with shapes and one panel. Fail Profile, Google settings or both. Keep incomplete details closed and action errors intact. Remove `scripts/shared-refusal-lines.test.ts`’s allowance and [A1912’s handoff](../../backlog/dashboard.md#a1912-shared-refusal-lines). |
| Menus | 145 | 175 | **menus-screen**, new menus-read.ts, W/**menu-preview**, W/menu-{structure-product-editor,customer-online-editor,online-save}. Keep preview changes in the widget. Return publish status and Edit reads. Give preview a callback. Await publication status too. Keep publication events. Test both reply orders in **menus-screen.customer-preview** with Cloud. Never publish. |
| Sales | 80 | 105 | **dashboard-sales-screen**, W/**drawer-close-history**. Lose history with report, category sales and printers. Keep counts usable and retry selected dates. Replace two-retry advice in `apps/server/src/guide/{en,es}/sales.md`. |
| Check card payments | 80 | 110 | **payments-screen**, W/**backup-audit**. Lose lists and open SumUp comparison together. Retry selected day. Close and reopen mid-read. Keep newer outcomes. |
| Email | 135 | 150 | **email-screen**, **email-settings-panel**. One connection panel above settings covers settings, inbox, failed deliveries and opened message. Change message mid-retry. Keep drafts and Resume results. Never resend. |
| Printers | 175 | 155 | **printers-screen**, print-agents-view, print-queue-preview, W/**print-job-preview**. Move pairing markup to print-agents-view to stay within 5,250 lines. Lose tab plus numbers or preview. Retry both inside the window. Restore remaining failures on close. Never pair or reprint. |
| Business | 70 | 115 | **venue-settings-screen**, `dashboard-app.ts`, `packages/dashboard-kit/src/contract.ts`, `packages/fiscal-verifactu/src/dashboard/{index,certificate-card}.ts`. Move `VenueConnectionFailure` to dashboard-kit. Enable it for Business in both core and module panels through the optional render argument. Use `dashboard-app.business-retry.test.ts` with the real module (settings-panels.test.ts:35–38 substitutes test panels). One press rereads details and certificate once each, even read-only. Never install. Convert the session check in dashboard-app.ts:2131 unless public sign-in rules prohibit the result. Explain any exception in the PR. |

Run `pnpm --filter @waitron/dashboard exec vitest run <suites>` failing then passing. Show empty only after success. Test one “Can’t reach the box.” per outage, local named HTTP 500s and one retry per affected read. Return the reads to the panel. In each area check which reads repeat and one Enter retry that succeeds and focuses the heading. Leave other focus cases to first-read-notice.test.ts:329–471.

Run the product file size guard without raising limits. Check both languages of the printers, email and aeat-certificate guides for changed steps. Shorten A1799 per PR. Delete A1799 when complete or narrow it to remaining work including any till retries. Give Lane P uncommitted pictures beside A, loading, confirmed empty where applicable, failed and recovered, English and Spanish, both themes, 390/1440 px. In each visual PR name the `Design rule change:` for Lane P, including the expanded Email panel, Printers windows joining the tab (DESIGN.md:981–988) and drawer history joining Sales (:1015). Exclude till, lane C’s Access roles, Floor plan editor and Box status, and lane E’s 4g–h.

## Sales (20 December 2026)

Land-check:
product: 15-40
tests: 25-65
files:
- apps/dashboard/src/screens/dashboard-sales-screen.ts
- apps/dashboard/src/screens/dashboard-sales-screen.test.ts
- apps/dashboard/src/widgets/drawer-close-history.ts
- apps/server/src/guide/en/sales.md
- apps/server/src/guide/es/sales.md
- docs/backlog/architecture.md
- docs/superpowers/plans/2026-12-18-d-a1799-final-retries.md

## A2147 addendum · 2026-12-20 · PLAN FOR APPROVAL

### Reuse search

- `rg -l 'dashboardReadNotice|watchFirstRead|firstReadNotice' apps packages docs` → reuse loading and retry from `order-reprint-dialog.ts` and `opening-hours-screen.ts`. No new component.
- `rg -l 'retryConnectionRead|order-unavailable|readSeasonDays' apps/dashboard/src packages/venue-service/src` → reuse `other-card-machines-panel.ts`’s callback for SumUp. Extend the order and season reads to preserve selections.

### Current design

- [Owner approvals](../../../DESIGN.md#current-drawings), 2026. Units `units-list` [§4.1](../specs/2026-11-28-units-screen-design.md#41-the-list) (28 Nov), Calendar `s4` (S4a) and `h1` [§3](../specs/2026-11-29-calendar-redesign-design.md#3-the-frames) (29 Nov), phone rows (7 Dec). Keep main’s layouts where no frame is listed (Payments, order details, Overview).
- [Round 2 decisions 1–3](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799), A in `option-{L,F,E}.png` (2 Dec). [Shared panel](../../../DESIGN.md#couldnt-load) (7 Dec), one per outage per page (10 Dec), button wrapping (19 Dec).

### Pieces used

- `apps/dashboard/src/` — live reads `api/query-controller.ts`, feedback `widgets/{first-list-read,dashboard-read-notice}.ts`, lists and focus `screens/{check-list-read,units-table,panel-retry}.ts`.
- Under `packages/` — errors `dashboard-kit/src/codes.ts`, timing and words `ui/src/{first-list-read,first-read,first-read-notice,i18n/read-state-strings,empty-read-message}.ts`, controls `ui/src/components/wt-{placeholder,button,dialog,form-actions,disclosure,input,combobox,card,data-table}.ts`, editor `venue-service/src/dashboard/{painter-frame,paint-grid,retry-focus}.ts`, formats `shared/src/{date-time,money-format}.ts`.

**Both PRs** — Run `pnpm --filter @waitron/dashboard exec vitest run <suites>` (hours use `@waitron/venue-service`). Confirm failure before each fix and passing counts afterwards. Test Enter, busy until the last reply, then heading focus. Keep HTTP 500 warnings local. Name the failed read in every locale for order details, sales and overdue orders. Show empty only after success.

Shorten [A1799](https://github.com/clintongormley/waitron/blob/caecc8748987cf065349571cbcbb51fb02a23284/docs/backlog/architecture.md#a1799-one-of-each-round-2-loading-couldnt-load-nothing-here). Exclude Menus and Venue settings › Business. For each PR post **READY FOR LANE P** with uncommitted pictures of every changed state (390/1280 px × light/dark × English/Spanish). After `finish-branch` and Lane P’s pass on that revision, request landing with the PR heading and report path (rule 7).

### A2147 PR 1 · Check card payments and Orders

- [ ] **“One retry for lists and the chosen day”** (`payments-screen.test.ts`, `backup-audit.test.ts`, cleared row). One “Can't reach the box.” with **Try again** under the heading, even for SumUp alone. Retry affected reads once. Keep lists usable. Preserve the existing `keptRead` treatment for local comparison failures.
- [ ] **“Retry the open order”** (`order-detail-dialog.test.ts`). Use `FirstListRead` (grey shapes at 300 ms, waiting at 5 s) and `dashboardReadNotice` inside the window. Use `keptRead` over retained details. As in Printers, show one outage panel in the open window, retry the current `getOrder` and any unreachable list reads together, and restore remaining list failures on close. Ignore late replies after switching orders. Keep delivery refusals separate (`order-detail-dialog.delivery.test.ts`). Preserve the `working_order.not_found` message without retry and linked orders’ `order-unavailable` handling (`orders-screen.test.ts`).

Design rule change: Payments shows one panel under the heading even for SumUp alone. As in Printers, the open order takes the page’s outage panel and returns it on close.

```
Land-check:
product: 75-130
tests: 140-230
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders.ts
- apps/dashboard/src/i18n/strings/orders-gl.ts
- apps/dashboard/src/screens/orders-screen.ts
- apps/dashboard/src/screens/orders-screen.test.ts
- apps/dashboard/src/screens/payments-screen.ts
- apps/dashboard/src/screens/payments-screen.test.ts
- apps/dashboard/src/widgets/backup-audit.ts
- apps/dashboard/src/widgets/backup-audit.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/dashboard/src/widgets/order-detail-dialog.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.delivery.test.ts
- docs/backlog/architecture.md
- docs/superpowers/plans/2026-12-18-d-a1799-final-retries.md
```

### A2147 PR 2 · Overview, Units and special-day hours

- [ ] **“Sales and overdue orders recover independently”** (`dashboard-overview-screen.test.ts`). One outage panel under the heading retries only failed reads. Keep figures and the other error when one recovers.
- [ ] **“Retry the failed Units read”** (`units-screen.test.ts`). Follow `orders-screen.ts` for the table’s `readError` or a panel above it when the list succeeded. Retry failed units, languages or linked Products without adding history. Reset `#productsAddressRead` before retrying a link. Keep Close focus on opening Products. Remove the obsolete read flag and line.
- [ ] **“Retry keeps painted hours”** (`special-day-painter.paint.test.ts`). Use `readFailure` and `firstReadNotice` above the grid. Keep the error for outage detection and retain `season-error` for the painter and save suites. Clear `seasonAsked` and return `readSeasonDays` for current dates. Ignore late replies. Restore season hours behind edits without saving.
- [ ] Remove only these three `.error` rules and exemptions. Verify with `pnpm exec vitest run scripts/shared-refusal-lines.test.ts scripts/product-file-size.test.ts`.

Design rule change: Overview shows one panel under the heading. Units shows read failures in the table or above a loaded list. Season hours shows the panel above the grid.

```
Land-check:
product: 100-175
tests: 155-260
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/overview.ts
- apps/dashboard/src/i18n/strings/overview-gl.ts
- apps/dashboard/src/screens/dashboard-overview-screen.ts
- apps/dashboard/src/screens/dashboard-overview-screen.test.ts
- apps/dashboard/src/screens/units-screen.ts
- apps/dashboard/src/screens/units-screen.test.ts
- packages/venue-service/src/dashboard/special-day-painter.ts
- packages/venue-service/src/dashboard/special-day-painter.paint.test.ts
- scripts/shared-refusal-lines.test.ts
- docs/backlog/architecture.md
- docs/superpowers/plans/2026-12-18-d-a1799-final-retries.md
```
