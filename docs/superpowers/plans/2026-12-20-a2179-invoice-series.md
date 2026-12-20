# A2179 · Keep the invoice number, drop the separate series

## Reuse search

At `61f95850d760` I searched apps, packages, scripts, deploy and docs with `rg -i 'serie|sèrie|série|prefix|purpose'`, then traced `allocation.series`, `seriesCode`, error keys and command output. Extend `setup/recovery-hour-words.ts` using emergency clock explanations and automatic restore waits where accurate. Avoid “Starting in” before Continue.

## Current design

[DESIGN.md](../../../DESIGN.md) · Owner approved `pB-recovery-{390,1280}` (one-of-each round 13) on 2 Dec 2026, A1612 restore check/wait/failure drawings and A2020 clock window on 13 Dec. Elsewhere retain main’s layout (7 Dec rule). Keep `S/101` intact (§ Invoice and document numbers, undated).

## Pieces used

Retain `setup/check-venue.ts` rows/focus, `clock-wait.ts` choices/countdown, `ui/src/components/wt-{button,form-actions,box-time-dialog,disclosure,notice}.ts`, `dashboard/dates.ts`, server `guide-pages.ts` cards and custodian’s rows/print table. No new formats.

## Inventory and tests · two PRs

Use every existing translation, including Galician where present. Run each group’s `.test.ts` files before and after with package-local `pnpm exec vitest run`. First demonstrate the unwanted label or bare code, then verify its absence alongside the retained behaviour.

| Surface and files under `src` | Tests and controls |
| --- | --- |
| Setup `handover-screen`, `recovery-copy` via `recovery-allocation`, and `restore-check` share fiscal `setup/recovery-hour`. Remove selected heading/list. Override inherited second-clock, wait, taken minute, earlier clock/device, in-use and date-range language locally. | `recovery-hour{,-automatic,.a11y}.browser`, `handover-screen.activate` preserve focus, automatic restore/emergency and controlled tick → Proceed → Continue → one activation. |
| Setup `i18n/strings/finish{,-gl}` both restore clock states, server `i18n/start-clock-waiting` earlier device and `i18n/recovery-page` refusal title/body. | `done-screen`, `start-clock-waiting-page`, `recovery-surface` retain confirmation and retry. |
| Fiscal dashboard `conflict-recovery{,-strings}` remove completion list and lead-in. In `fiscal-filing-screen` and `strings{,-ca,-gl}` drop history’s duplicate label and separator. Reword both `put-right-words` refusals and till `i18n/codes`. | `conflict-recovery`, `fiscal-filing-screen`, `codes` retain success, full number, date, discovery time and failed correction outcome. |
| Custodian `offline-app` candidates and both printouts in `documents` and `strings` retain purposes without codes. Preserve codes and purposes in signing inputs. | `offline-app.browser`, `custody-state.browser`, `strings` retain installation choice, reservation rows, environment labels and validation. |
| In provisioning `cli.ts` hide all four series flags from help. Update the stale comment in `default-series-codes.ts`. Replace standard/corrective prompts with the full/full-corrective pattern `resolveWithoutPrompt` plus `DEFAULT_SERIES_CODES`. Skip `create-series` only when printing `describeVenueAction` from `venue-plan`. | `cli{,-first-setup,-owned-entry,-same-hour-entry}`, `venue-apply` verify prompt order, blank/omitted defaults S/F/SR/FR, explicit overrides, duplicate refusal and stored counters. |
| Change only terminal output in setup success lines, `restore-command.ts:561` failure and `initial-hour-setup.ts:173,177` waits. Leave logs alone. | `initial-hour-setup`, `first-setup-command`, server `first-fiscal-launch`, `provision-seed-order`, `recovery-module-operation.fiscal`, `restore-command` retain timing, installation and reasons. |
| Server guides `{en,es,ca,ca-ES-valencia}` × `backup-recovery` (device history, wait, failure, old box, AEAT), `servers`, `aeat-certificate`, `fiscal-filing`. Align hour-recovery and server, provisioning and deploy READMEs. | `guide-backup-recovery`, `guide-content` keep actions and `{#series}` links across 16 files. |

**Decision.** In [setup decisions](../../backlog/setup.md#decisions-and-deliberate-limits) supersede recovery wording at 400–411 and 460–469. Quote the owner (Lane G queue, 20 Dec 2026) “That removal should have covered all occurrences” and “no invoice series anywhere. it isn't useful info”.

**Watcher boundary.** Record separately in setup decisions. Lane G questions.md, watcher 20 Dec 2026 22:16, “keep purposes on both custodian printouts and offline rows, drop the series codes, keep full invoice numbers, raw evidence, signing inputs, diagnostic logs and explicit CLI overrides.” Keep the four flags working for scripts. Help and confirmation omit the codes even with overrides because both are displayed to people. Preserve installation IDs, recovery downloads, filing JSON and raw print evidence. Register PDF has only test callers and is outside this item.

**First setup stays with A2158.** Leave Your shop, Fiscal setup, Review, Setup complete, First setup status, shell and initial-owner strings, the setup defaults file and first-live-fiscal-setup.md alone. The defaults guard compares values. Keep release.md’s internal description of installation changes. Leave shared first-setup words intact. In recovery reuse the matching fields of `emergencyClockWords` (whySecondClock, later, deviceLater, laterAfterSet, inUse) and existing automatic waits. One test checks every value in `recoveryHourStrings` and `emergencyClockWords` across all five languages for absence of serie, sèrie and series.

### Draft wording for recovery and correction

| Key | English | Spanish |
| --- | --- | --- |
| Controlled whyWait / minuteTaken / newCodeIn | Waiting to confirm the box’s time. / This minute has already been used. Waitron will try again when the countdown ends. / Trying again in | Esperando a confirmar la hora del servidor. / Ya se ha usado este minuto. Waitron volverá a intentarlo cuando termine la cuenta atrás. / Nuevo intento en |
| rangeBlocked / restoreInUse | This date is outside the range Waitron supports. / Waitron could not restore this box. | Esta fecha está fuera del intervalo que admite Waitron. / Waitron no ha podido restaurar este servidor. |
| done.clock_needed / waiting_for_clock opening | The box needs you to confirm its time again. | El servidor necesita que confirmes la hora de nuevo. |
| Start later / recovery title | This device’s time is earlier than the time chosen for this restore. / The box could not finish starting. | La hora de este dispositivo es anterior a la elegida para esta restauración. / El servidor no ha podido completar el arranque. |
| conflict_recovery.complete | Identity switched. | Identidad cambiada. |
| no_corrective_series / no_full_corrective_series | Waitron could not issue the corrective receipt [invoice]. Nothing was sent. The case stays open. | Waitron no ha podido emitir el ticket rectificativo [la factura rectificativa]. No se ha enviado nada. El caso sigue abierto. |
| Till no_corrective_for_node | Waitron could not record the correction to the simplified invoice. | Waitron no ha podido registrar la rectificación de la factura simplificada. |

Delete the recovery chosen heading and list, conflict codes, redundant recovery action sentence and history.not_issued.series. Keep guide actions and remove explanations of codes.

## PR A · Guides and operations

Keep links and actions in all four languages. Run the existing guide tests. Expect 40–100 lines of guide and operations copy and no new tests. Submit to the watcher’s gate.

Land-check:
product: 0-100
tests: 0-0
files:
- apps/server/src/guide/*/backup-recovery.md
- apps/server/src/guide/*/servers.md
- apps/server/src/guide/*/aeat-certificate.md
- apps/server/src/guide/*/fiscal-filing.md
- apps/server/README.md
- packages/provisioning/README.md
- deploy/README.md
- docs/operations/hour-recovery.md
- docs/superpowers/plans/2026-12-20-a2179-invoice-series.md

## PR B · Screens, refusals, setup tool, custodian and setup decision

Estimate 180–330 product and 100–220 test additions. Repeat the search, inspect English and Spanish in both themes at phone and desktop widths, obtain Lane P review and route to the owner through the watcher.

Land-check:
product: 180-330
tests: 100-220
files:
- packages/fiscal-verifactu/src/setup/recovery-hour*.ts
- packages/fiscal-verifactu/src/dashboard/*.ts
- packages/fiscal-verifactu/src/custodian/*.ts
- packages/fiscal-verifactu/src/allocated-lifecycle*.ts
- packages/fiscal-verifactu/src/initial-hour-setup*.ts
- packages/provisioning/src/cli*.ts
- packages/provisioning/src/default-series-codes*.ts
- packages/provisioning/src/venue-plan*.ts
- packages/provisioning/src/venue-apply*.ts
- apps/setup/src/i18n/strings/finish*.ts
- apps/setup/src/screens/*.test.ts
- apps/till/src/i18n/codes*.ts
- apps/server/src/i18n/*.ts
- apps/server/src/restore-command.ts
- apps/server/src/start-clock-waiting-page.test.ts
- apps/server/src/recovery-surface.test.ts
- apps/server/src/first-fiscal-launch.test.ts
- apps/server/src/provision-seed-order.test.ts
- apps/server/src/recovery-module-operation.fiscal.test.ts
- apps/server/src/restore-command.test.ts
- docs/backlog/setup.md
