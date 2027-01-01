# A2790 · Setup and recovery words · PR 2 of 4

## Reuse search

`rg` across apps and packages found `restartSlow` shared by settings, reset and the restart page (all keep checking), and `PACK_KEY_LABEL` shared with Dashboard. Change each once. Reuse `NewRecoveryPack` and the existing refusal mappings unchanged.

**Current design** · December 2026 approvals
- [Setup](../../design/setup.md) · [A2158 step 9](../specs/2026-12-20-a2158-first-setup-one-review-design.md) 5-done-pack (20th), A2309 check/done (23rd), A1612 1–9 and 7b (26th), A2330 15–16 and 18–20 (27th), A1159-6 07–08 and 10–14, A2561 01–08 (28th).
- [Restart](../../design/box-plain-pages.md) A2555 (29th). [Overview](../../design/box.md) A2370-8 09/20/21 (28th), Go live A2370-calm (29th). Keep main where unpictured.

**Pieces used**
- `packages/ui-core/src/components/wt-{form-actions,button,spinner,banner,modal}.ts` for refusals, actions, waits, warnings and windows.
- `packages/ui/src/components/wt-{choice-row,box-time-dialog,master-key-box}.ts` for choices, time and packs. Keep [Refusal line](../../../DESIGN.md#refusal-line) placement.

A2785 opened as #8306. Lane I submitted #8294 to the gate first (1 Jan 23:20). Follow rule 4 and `~/waitron-campaign-shared/openai-read/wording/{setup-first,owner-answer}.md`. Words only. Lane D handles §18 later.

- [ ] Under `apps/setup/src/`, fail first on old wording. In `i18n/strings.test.ts` update Spanish handover and five older-version translations. Replace the one-sentence USB ending with **Look again**, retaining USB, box/spare and no Cloud checks. In `screens/handover-screen.emergency.test.ts` keep the changed-copy test’s disabled button check.
- [ ] Apply §§9–17 in `i18n/initial-owner-strings.ts` and `i18n/strings/{start,shell,restore,handover,finish}{,-gl,-eu}.ts`. Match English and Spanish in Catalan, Valencian, Galician and Basque. Preserve placeholders. Give the known cause and available action or automatic retry. Use **venue** / **local** throughout. Keep one §15 `handover.emergency.copy_failed` warning without “Try again” (watcher 1 Jan 22:50, `screens/handover-screen.ts:931–936,1036–1041,1997`).
- [ ] Unlike the draft, avoid claiming a newer version. Older backups can also fail after a migration rebuild (conventions-data.md:4391–4393). All three restore sources can report unrecognised database changes (`packages/provisioning/src/schema-ahead.ts:39–55`). Say this version cannot restore the backup and **install the latest version** or choose another backup. Joining keeps §17’s main-box version. Cloud offers **Check again** only for `state_not_ready`.
- [ ] Omit “Try again” from `copy_unchecked_only` too (Ready to switch, `handover-screen.emergency.test.ts:2005–2025`). For `cloud_restore.recent`, keep the old box off and wait 11 minutes after the last upload before reviewing again (`apps/server/src/restore-stream.ts:55,489`). Match the quoted warning in all five backup recovery guides.
- [ ] **Generate recovery pack** / **Generar paquete de recuperación** replaces `done.pack.make` and Dashboard’s `todo.pack_action` (Overview, retry, Go live’s unsaved pack). Match both guides in five languages. Keep Next, reprint and file actions.
- [ ] Rerun changed suites sequentially with `--maxWorkers=2`, including `setup-app{,-recovery-page}.test.ts` (restore, restart), `screens/{connect-screen,emergency-start-screen,done-screen.recovery-pack}.test.ts` (join limits, Cloud, replacement), Dashboard tests below and `apps/server/src/{start-failure-page.browser,guide-content}.test.ts`. Lane P reads once before push.

Tell Lane P in the PR about automatic restart checks, pack labels, restore and finish wording in setup.md (34, 66, 80, 93, 132–151, 165), box.md (162) and box-plain-pages.md (61). Update the restart quote in conventions-ui.md (1558). Ranges count additions only.

Land-check:
product: 1100-1800
tests: 300-750
files:
- docs/superpowers/plans/2027-01-02-a2790-setup-recovery.md
- apps/setup/src/i18n/initial-owner-strings.ts
- apps/setup/src/i18n/strings/*.ts
- apps/setup/src/*.test.ts
- apps/setup/src/*/*.test.ts
- packages/shared/src/i18n/box-cannot-start.ts
- packages/recovery-pack/src/i18n/pack-words.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/backup-recovery*.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/screens/go-live-pack.test.ts
- apps/dashboard/src/widgets/recovery-pack-dialog.test.ts
- apps/server/src/guide/*/backups.md
- apps/server/src/guide/*/going-live.md
- apps/server/src/guide/*/backup-recovery.md
- docs/developers/conventions-ui.md
