# A2307 · Warn when a prep station has no printer or screen

## Reuse search

Lane A reproduced DE1 (`receipts/a2297/walk.md`). Checked `origin/main` `ff5d36310a15` against `50022a03ce45` here.

- Import disables printers (`packages/provisioning/src/configuration-transfer.ts:976`) and leaves devices behind. Live startup removes the demo (`demo-printer.ts:47–49`). Extend `previewOf`. Keep assignments in Add printer (`print-printers-routes.ts:138–140`).
- `kitchen-ticket-plan.ts:139` returns no jobs without a mapping. Reuse `printerMappings` and extract `waitingDishesQuery`’s paper check alone. Its hour limit and `kitchenWork()` lose old or collected dishes. Read assigned Station views via `VENUE_SERVICE.readDevicesKitchenScreens`. `readStationScreens` misses tills and passes.

## Current design

- `DESIGN.md` Order screen `b1/b6`, quieter order §§1–2, 10 (owner, 9 Dec 2026). Patterns, A798 strip picture 2 §§4.2, 6 (12 Oct) and bell List rows (13 Dec). Import and Box status follow main. New pieces need an owner-approved drawing first.

## Pieces used

- Setup’s `screens/configuration-preview-screen.ts` paragraph/list, dashboard’s `widgets/alert-row.ts` with Go to Prep stations and `screens/box-status-alerts.ts`, till’s `widgets/notice-strip.ts` with +N. Words only.

## PR 1 · Import and warnings

Three hours total. Claude reviews, then the watcher clears the plan. For each step see the named case fail, make the smallest change and rerun the file. One run at a time, `--maxWorkers=2`.

1. **Import** (`configuration-import.test.ts`, `configuration-preview-screen.test.ts`). Add top-level `stationsWithoutOutput` to both preview types and fixtures. Under Reconnect list all active stations under “Stations left without a printer or screen”. Resolve `printer_ids` to real printer names, “used the demo printer, for practice only” for demo alone, or station alone. Hide empty lists. Move `DEMO_PRINTER_KEY` from the server to provisioning. Keep table names inside provisioning (as at configuration-transfer.ts:976). Return display names only.
2. **Bell** (`station-outputs-down.test.ts`). Reproduce demo → live → Send and disabled imports. In `stationsWithoutOutput(tx)` check only active stations without active printers or assigned Station views on active devices, including tills seen in the last 24 hours (watcher 23 Dec 10:47). Test that a Pass alone cannot silence it (pass-board.ts:40 and pass-card.ts:352 can hide dishes). From the first unprinted dish fired there, `stationOutputAlertSource` emits one `station.no_output` error per station. Test silence before Send and for held, made-here, cancelled, abandoned or successfully printed/resent dishes. Serving and collection leave it visible. Only dishes fired in the last 24 hours count (watcher, 23 Dec 09:59). Either output clears it. Removing a screen can reveal an unprinted dish within that day. Use the station name even for the default. Keep the bell’s Prep stations action and the existing Printers row link. In `box-status-rows.test.ts` map only this kitchen code to Printers.
3. **Till** (`box-staff-notices.test.ts`). Share that read across tills for ten seconds in `devicePrinterNoticeSources`. On equipment refresh show amber “{station} has no printer or station screen in use”. Keep «Enviado». Check Send through the next fresh read (15 s poll plus up to 10 s cached, excluding network delay). The notice can follow the confirmation. Check station names in `staff-notices.test.ts`, `alerts.test.ts` and the notice guard.

Use English, Spanish, Catalan, Valencian and Galician throughout, including both guides. Lane P checks import, bell, Printers and the sent order in English, Spanish and Galician, both themes, 390 px and wide.

```
Land-check:
product: 135-240
tests: 200-360
files:
- docs/superpowers/plans/2026-12-23-f-a2307-station-output.md
- packages/provisioning/src/configuration-import*.ts
- apps/server/src/demo-printer.ts
- apps/server/src/configuration-import.test.ts
- apps/server/src/setup-api.test.ts
- apps/server/src/setup-recovery-preparation-api.test.ts
- apps/server/src/station-outputs-down*.ts
- apps/server/src/alert-sources*.ts
- apps/server/src/box-staff-notices*.ts
- apps/server/src/guide/*/till-notices.md
- apps/server/src/guide/*/backups.md
- apps/server/src/guide/*/box-status.md
- apps/setup/src/api/client*.ts
- apps/setup/src/setup-app*.test.ts
- apps/setup/src/screens/configuration-preview-screen*.ts
- apps/setup/src/i18n/strings/restore*.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/dashboard/src/screens/box-status-rows*.ts
- apps/till/src/i18n/staff-notices*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/recovery.ts
- scripts/staff-notice-codes.test.ts
```

## PR 2 · First real receipt printer

4. **Ticked profiles** (about 25 lines). In `print-api.test.ts` and `demo-printer.test.ts` add during practice and prove a till using defaults prints on the real printer before and after live startup. Test Add after going live separately. The demo default is then gone (printer-delete.ts:215), so the first real receipt printer fills empty defaults on ticked profiles (watcher, 23 Dec 09:59). In `assignAddedPrinter` replace demo defaults for receipts, slips, invoices and drawers where fitted. List once per affected role before `setProfilePrinterLists`. Preserve real defaults, unticked profiles, explicit choices, A4 and the practice demo listing.

```
Land-check:
product: 20-40
tests: 45-100
files:
- apps/server/src/printer-profile-assignments.ts
- apps/server/src/print-api.test.ts
- apps/server/src/demo-printer*.ts
```
