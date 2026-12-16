# C125-4a · Dashboard recovery refusals

## Reuse search

- I checked each block in `apps/dashboard/src/i18n/codes.ts` for `ca-ES` and `ca-ES-valencia`. Return, download and wipe refusals already have regional wording (2979–3088). Keep those. Of 64 `handover.*` entries, 25 lack both languages (3166–3170, 3178–3189, 3340–3408 and 3419–3476). Extend the same catalogue for these and the five codes below.
- `rg -n 'handover\.|dashboardBoxCodeText' scripts/staff-catalogues.test.ts` found the Servers and Backups check skips even the English key when Catalan is absent. Extend it. Keep Dashboard Kit’s `pickLocale` and `packages/shared/src/staff-catalogue.ts` for Valencian inheritance.
- `apps/server/src/{handover-source-start-api,handover-destination-duty,handover-place-copy,handover-emergency-api}.ts` distinguish starting, checking and placing a copy. Some failures precede takeover. Stage their Dashboard text without claiming Servers displays every code. Setup’s `apps/setup/src/screens/handover-screen.ts` and the old box’s `apps/server/src/i18n/restricted-page.ts` own separate messages.

## Current design

Keep [Servers and Backups as built](../../../DESIGN.md#screens-with-no-approved-drawing) (7 Dec rule). Keep the [refusal line](../../../DESIGN.md#refusal-line), frame `e3` and [A2037 § The red line](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line), approved 13 Dec. No format or layout changes.

**Pieces used.** Under `apps/dashboard/src/`, keep `screens/servers-screen.ts` and `widgets/recovery-pack-dialog.ts`, their `packages/ui/src/components/wt-{dialog,master-key-input,button}.ts` controls and `packages/ui-core/src/components/wt-form-actions.ts` for the refusal above the buttons.

**Finish line.** Both [stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) previews explain why recovery stopped and whether the copy was kept. One PR, 80–110 product lines and 55–85 test lines, about two hours to open.

## Build and verification

- [ ] **Fail first.** In `scripts/staff-catalogues.test.ts`, select all `handover.*` by name in `dashboardBoxCodeText`, plus `node.spare`, `fiscal.chain_handed_over`, `provisioning.database_ahead`, `promotion.break_glass_invalid` and `restore.archive_resource_limit`. Keep all existing groups. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts`. Expect 30 missing keys.
- [ ] In Dashboard `i18n/codes.test.ts` check both tags through `codeMessage`. Distinguish an accepted copy kept but needing room for another whole copy, the old box stopped awaiting space, and a missing copy. Check «aquest/este», the permission against `t("permission.node.manage", locale)` and the spare’s unavailable screens and data. Check both size and disk limits and a shared sentence inherited from Catalan. Extend `i18n/chain-handed-over.test.ts` with both sentences about the former main box and new tax records.
- [ ] In `widgets/recovery-pack-dialog.test.ts` reuse `open({ kind: "check" })` and `type`. Reject `checkBackup` with `restore.archive_resource_limit` (507, `apps/server/src/backup-recovery-pack-api.ts:95`). Check the rendered footer matches the regional message, the key stays unmarked and retry sends the same key. Keep wrong-key feedback on the field. Run the Dashboard command below and see English fallback first.
- [ ] **Stage words only** in `i18n/codes.ts`. Use Catalan plus differing Valencian forms. Reuse «servidor de reserva», «servidor principal anterior» and «clau mestra» from `i18n/strings/{servers,backup-recovery}.ts`, «ha pres el relleu» from `apps/setup/src/i18n/strings/handover.ts` and the former main box wording from `apps/till/src/i18n/codes.ts`. Preserve automatic retries, copy checks and filing consequences. Give no next steps. Keep English, Spanish, Galician, controls and recovery logic unchanged.
- [ ] **Verify.** Rerun the root check and `pnpm --filter @waitron/dashboard exec vitest run src/i18n/codes.test.ts src/i18n/chain-handed-over.test.ts src/widgets/recovery-pack-dialog.test.ts src/screens/servers-screen.handover.test.ts src/screens/servers-screen.return.test.ts`. Check passing counts. Inspect Check backup and the existing waiting-return dialog in both previews at 390 and 1280 px, light and dark. Check wrapping and reachable buttons. Keep key pictures locally for Lane P.
- [ ] Update only the recovery sentence in `docs/backlog/languages.md`. Leave public recovery pages, Fiscal filing’s own messages, guides, mail and exports open. Run `pnpm --filter @waitron/shared exec vitest run src/locales.test.ts` to confirm only Spanish and English are offered until all surfaces including the till pass release checks.
