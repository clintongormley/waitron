# C125-4a · Dashboard filing and handover alerts

## Reuse search

- `rg -n '^  "(fiscal|invoice_correction|chain)\.' apps/dashboard/src/i18n/alert-messages.ts` found 27 fiscal messages. Keep `clock_drift` and `filing_cases_open` (including singular). Stage the remaining 25, both refund incidents and both `chain.set_aside_on_reset` texts. `packages/db/src/alerts.ts` groups corrections and handover with filing.
- `rg -n 'dashboardAlertTopic|alertMessage\(|nav.fiscal_filing|Enviament fiscal' scripts/staff-catalogues.test.ts apps/dashboard/src packages/fiscal-verifactu/src/dashboard` found the shared checks and formatter. Go to reads the module’s English/Spanish label. Match «Enviament fiscal» in `strings/alerts.ts`. Check meaning against [cases and warnings](../../../apps/server/src/guide/en/fiscal-filing.md#cases), [retry](../../../apps/server/src/guide/en/box-status.md#retry-now) and [handover](../../../apps/server/src/guide/en/servers.md#old-box-returns).

In both [stage 4 previews](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), staff can tell what was sent, what waits and why to keep the old box. “Keep the instructions” (owner, 15 Dec 14:02, Lane K questions.md) applies to alerts that refuse nothing. Leave #6109 intact.

**Watcher, 16 Dec 04:35, Lane K questions.md** cleared handover and grouping. Await Claude’s review and watcher clearance of this combined plan before building.

1. Reuse «aquell servidor» (`strings/servers.ts:116,214`, `codes.ts:2740,2742`) and «les còpies de seguretat locals» (`servers.ts:81`).
2. For Lane P capture only the longer missing-records message in one theme, both languages, in the bell, single pop-up and Box status Tax row at 390 px and Alerts at 1280 px. No English or Spanish pictures. Check both themes locally for wrapping, download warning, buttons and filing links.
3. One PR, 85–115 product lines, 95–135 test lines, 2½ hours to open. If over three hours, split by whole topics with handover and filing records first, certificates and refund corrections second.

## Current design

Keep [Shell](../../../DESIGN.md#current-drawings) `nav-a1606-1` through `-10` ([§7](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), 26 Nov), [alert rows](../../../DESIGN.md#list-rows) (13 Dec) and [Box status as built](../../../DESIGN.md#screens-with-no-approved-drawing) (7 Dec).

## Pieces used by file

In `apps/dashboard/src/`, `widgets/alert-row.ts` serves `widgets/alerts-bell.ts` and phone rows in `screens/alerts-screen.ts`. Keep its wide `wt-data-table` and search, `widgets/alert-toast.ts` for `wt-toast` and `screens/box-status-{rows,alerts}.ts` for Tax. `widgets/alert-format.ts` replaces a single-case summary and can append a permitted case link to an incident.

## Red, wording and green

- [ ] **Red.** Add `dashboardAlertTopic(/^(fiscal\.|invoice_correction\.|chain\.set_aside_on_reset$)/)` in `scripts/staff-catalogues.test.ts`. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts` for missing keys and replacement. Extend `i18n/alerts.test.ts` with both full reset texts and the cases below. In `widgets/alert-format.test.ts` use `filingRefusalAlert` and `filingSummaryAlert` to check incident, link and «Ves a Enviament fiscal» against the heading. Run `pnpm --filter @waitron/dashboard exec vitest run src/i18n/alerts.test.ts src/widgets/alert-format.test.ts` and see English fallback.
- [ ] **Filing.** In `i18n/alert-messages.ts` add `ca-ES` and sparse `ca-ES-valencia`. Preserve AEAT outcomes, holds, cancellations, fingerprint, totals, correction and flagged-record warnings. Check raw `{mensaje}` and `{codigo}` (null → —), distinct `{recordEnvironment}` and `{hostEnvironment}`, three reconciliation outcomes with `{numSerieFactura}`, delayed `{count}` and `{hours}`, stopped counts and repeated refusals with hourly retry. Check missing, rejected, expired and expiring certificates, `{date:date}` and `{days}` at 0, 1 and several. Match «Ajustos del local → Negoci» for missing domicile. Stage only `nav.fiscal_filing` and `fiscal_filing.title` in `packages/fiscal-verifactu/src/dashboard/strings.ts`.
- [ ] **Refunds.** Keep `{moneyBack:money}`, `MORE_CA` and the warning against refunding twice. Match till `i18n/strings/{find-bill,corrections}.ts` for Find a bill, Stop here, Finish and Check again.
- [ ] **Handover.** Follow `apps/server/src/{reset-order-api,reset-alert}.ts`. Invoice records or working hours differ. With `recordsMissing: true`, some are missing here, the old databases stay unused and local backups are removed. Both texts say the old main box received instructions to set its databases aside when it wipes. Keep that box. After wiping, its page no longer offers the download. Match Servers’ «aquest/este», «seves/seues» and «tornin/tornen».
- [ ] **Green.** Rerun both commands plus Dashboard `alerts-bell`, `alerts-screen`, `dashboard-app.alerts-text`, `box-status-rows` and `box-status-screen` suites. Check passing counts including English and Spanish. Update only these topics in `docs/backlog/languages.md`. Leave recovery refusals, other incidents, remaining module screens, guides, mail and exports open. No fiscal logic, server, till or control changes. Keep both choices staged until all surfaces including the till pass release checks.
