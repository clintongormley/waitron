# A2179 · Keep the invoice number, drop the separate series

## Reuse search

At `61f95850d760` I searched apps, packages, scripts, deploy and docs with `rg -i 'serie|sèrie|série|prefix|purpose'`, then traced `allocation.series`, `seriesCode`, error keys and command output. Extend `setup/recovery-hour-words.ts` using emergency clock explanations and automatic restore waits where accurate. Avoid “Starting in” before Continue.

## Current design

[DESIGN.md](../../../DESIGN.md) · Owner approved `pB-recovery-{390,1280}` (one-of-each round 13) on 2 Dec 2026, A1612 restore check/wait/failure drawings and A2020 clock window on 13 Dec. Elsewhere retain main’s layout (7 Dec rule). Keep `S/101` intact (§ Invoice and document numbers, undated).

## Pieces used

Retain `setup/check-venue.ts` rows/focus, `clock-wait.ts` choices/countdown, `ui/src/components/wt-{button,form-actions,box-time-dialog,disclosure,notice}.ts`, `dashboard/dates.ts`, server `guide-pages.ts` cards and custodian’s rows/print table. No new formats.

## Inventory and tests · one PR

Use every existing translation, including Galician where present. Run each group’s `.test.ts` files before and after with package-local `pnpm exec vitest run`. First demonstrate the unwanted label or bare code, then verify its absence alongside the retained behaviour.

| Surface and files under `src` | Tests and controls |
| --- | --- |
| Setup `handover-screen`, `recovery-copy` via `recovery-allocation`, and `restore-check` share fiscal `setup/recovery-hour`. Remove selected heading/list. Override inherited second-clock, wait, taken minute, earlier clock/device, in-use and date-range language locally. | `recovery-hour{,-automatic,.a11y}.browser`, `handover-screen.activate` preserve focus, automatic restore/emergency and controlled tick → Proceed → Continue → one activation. |
| Setup `i18n/strings/finish{,-gl}` both restore clock states, server `i18n/start-clock-waiting` earlier device and `i18n/recovery-page` refusal title/body. | `done-screen`, `start-clock-waiting-page`, `recovery-surface` retain confirmation and retry. |
| Fiscal dashboard `conflict-recovery{,-strings}` remove completion list and lead-in. In `fiscal-filing-screen` and `strings{,-ca,-gl}` drop history’s duplicate label and separator. Reword both `put-right-words` refusals and till `i18n/codes`. | `conflict-recovery`, `fiscal-filing-screen`, `codes` retain success, full number, date, discovery time and failed correction outcome. |
| Custodian `offline-app` candidates and both printouts in `documents` and `strings` retain purposes without codes. Preserve codes and purposes in signing inputs. | `offline-app.browser`, `custody-state.browser`, `strings` retain installation choice, reservation rows, environment labels and validation. |
| In provisioning `cli.ts` hide all four series flags from help. Update the stale comment in `default-series-codes.ts`. Replace standard/corrective prompts with the full/full-corrective pattern `resolveWithoutPrompt` plus `DEFAULT_SERIES_CODES`. Skip `create-series` only when printing `describeVenueAction` from `venue-plan`. | `cli{,-first-setup,-owned-entry,-same-hour-entry}`, `venue-apply` verify prompt order, blank/omitted defaults S/F/SR/FR, explicit overrides, duplicate refusal and stored counters. |
| Remove series from `allocated-lifecycle` seed summary and reports reaching both CLI success paths and restore logs, `initial-hour-setup` waits/failures, CLI certificate stop and server `restore-command`. | `initial-hour-setup`, `first-setup-command`, server `first-fiscal-launch`, `provision-seed-order`, `recovery-module-operation.fiscal`, `restore-command` retain timing, installation and reasons. |
| Server guides `{en,es,ca,ca-ES-valencia}` × `backup-recovery` (device history, wait, failure, old box, AEAT), `servers`, `aeat-certificate`, `fiscal-filing`. Align hour-recovery and server, provisioning and deploy READMEs. | `guide-backup-recovery`, `guide-content` keep actions and `{#series}` links across 16 files. |

**Decision.** In [setup decisions](../../backlog/setup.md#decisions-and-deliberate-limits) supersede recovery wording at 400–411 and 460–469. Quote the owner (Lane G queue, 20 Dec 2026) “That removal should have covered all occurrences” and “no invoice series anywhere. it isn't useful info”.

**Watcher boundaries.** Keep purpose alone on both printouts? [Paper custody](../../developers/paper-custodian.md) is historical (19 Oct 2026). Recommend keeping full numbers on receipts, invoices, searches, device evidence, alerts and reports (session interpretation), installation IDs, explicit flags, raw diagnostics (`formatAppError`, hook codes, log tail), recovery preview/download, filing JSON, signed data, `emergency-attempt.ts` printout and `register-pdf.ts` title/rows (only test callers found). Leave Your shop, Fiscal setup, Review, Setup complete and First setup status to A2158. No changes to fiscal operations.

**Size and landing.** Added lines below. Repeat search, inspect English and Spanish in both themes at phone and desktop widths, obtain Lane P picture review and route to the owner through the watcher.

Land-check:
product: 85-170
tests: 100-220
files:
- packages/fiscal-verifactu/src/setup/recovery-hour*.ts
- packages/fiscal-verifactu/src/dashboard/*.ts
- packages/fiscal-verifactu/src/custodian/*.ts
- packages/fiscal-verifactu/src/allocated-lifecycle*.ts
- packages/fiscal-verifactu/src/initial-hour-setup*.ts
- packages/provisioning/src/*.ts
- packages/provisioning/README.md
- apps/setup/src/i18n/strings/finish*.ts
- apps/setup/src/screens/*.test.ts
- apps/till/src/i18n/codes*.ts
- apps/server/src/i18n/*.ts
- apps/server/src/restore-command.ts
- apps/server/src/*.test.ts
- apps/server/src/guide/*/*.md
- apps/server/README.md
- deploy/README.md
- docs/operations/hour-recovery.md
- docs/backlog/setup.md
- docs/superpowers/plans/2026-12-20-a2179-invoice-series.md
