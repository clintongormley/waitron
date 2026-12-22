# A2158 · Clock and recovery pack · #6708

## Reuse search

- `secondClockChoices`, `X-Waitron-Setup-Owner` and `sessionStorage` led to `first-hour.ts`’s automatic retry and `clock-wait.ts`’s list. Reuse both. Restore and handover require different proof.
- `packNotShown`, `savePackRecord` and `markRecoveryPackReceived` led to Done’s restart check and Dashboard’s `api/{account,backup}-api.ts` and `widgets/recovery-pack-dialog.ts`. Share their sign-in, make, confirm and lost-confirmation handling. `fresh-sign-in.ts` assumes an existing session.

## Current design

- [A2158, What a person sees, steps 8–9](../specs/2026-12-20-a2158-first-setup-one-review-design.md), frames `4-time-window` and `5-done-pack`, owner 20 Dec 2026, supersede [A2030’s tick and password](../../../DESIGN.md#current-drawings). Watcher 22 Dec 08:52 requests two changes. Get owner approval for new placements first.

## Pieces used

- Keep `wt-box-time-dialog.ts`’s waiting slot and venue times. Share `screens/login-screen.ts`’s password form and `screens/done-screen.ts#recoveryPackStep` through `packages/ui/src/`, including words, `wt-input.ts`, `wt-form-actions.ts` red line, `wt-master-key-box.ts` and `wt-button.ts`. Update both shared-piece guides.

## Watcher decisions

- **Second device blocked.** A separate browser lacks the first tab’s proof (`first-setup-session.ts:158,265–276`, `setup-first-fiscal-api.ts:513–528`, `first-setup-preparation.ts:121`). No address or password found to join. Recommend internet-only wording pending proof. No new authority or handoff without watcher clearance.
- **Receipt.** Setup saves the key before replying, even without a PDF (`master-key-record.ts:67–72`). `recovery-pack-record.ts` records creation. Dashboard’s `/received` activates a replacement before display (`recovery-pack-dialog.ts:264–266`). Neither records use. Recommend first Download, Print or Copy (`wt-master-key-used`). Agree how to persist a pending flag across restart and replacement, and how signed-out Setup may clear it for that key. This changes step 9’s local-only rule. Keep normal delivery password-free and publication independent.
- **HTTPS.** Keep same-origin HTTPS (`setup-first-fiscal-api.ts:297`, `backup-recovery-pack-api.ts:119–129`). Confirm secure return via `/setup/connection` if trust or address changes, and sign-out after recovery on shared boxes. Never submit over HTTP.

## Checks and changes after Claude’s plan read and watcher clearance

Run each suite red then green with `pnpm --filter @waitron/<package> exec vitest run <file>`.

- [ ] **2 · 20–50 product lines, 40–90 test lines.** Extend `setup-first-fiscal.route.test.ts` and `first-hour.browser.test.ts`. Four Chromium and 70 server tests passed on cbc57793f9, including the second browser’s Start again and a refused clock request. Use only wording cleared by the watcher. Replace both old sentences in all locales. Test automatic continuation on sync.
- [ ] **4 · 350–600 product, 350–650 tests.** Drop Provision’s reply in `setup-app-first-fiscal.test.ts`. In `setup-app.ts` replace the Backups detour with Done’s restart wait even if setup routes disappear. Preserve interrupted recovery. Never replay Provision. Use the new administrator’s email and freshly entered password at `/management-api/session`. Require fresh `system.manage` access. Recheck pending, make and confirm one replacement via `backup-recovery-pack-api.ts`, then show the unchanged pack in place. Keep secrets in memory only.
- [ ] In `dashboard-app.ts` offer the same step on administrator sign-in until receipt. Test closure, refusal, competing tabs and no repeat after use in `dashboard-app.setup-pack.test.ts` and `done-screen.recovery-pack.test.ts`. Prove HTTPS across restart, stale-session refusal and recovery with the resulting key in `boot.backup-recovery-pack.test.ts` and `first-fiscal-setup.e2e.test.ts`.

Keep [B, C1 and C2’s checks](2026-12-20-a2158-first-setup.md#pr-b--screens). Give lane P real pictures in encounter order, English and Spanish, 390/1280, both themes. Record `Design rule change:`. Request landing after lane P passes. Owner looks again.

Whole PR including the original work and allowance for items 1 and 3.

Land-check:
product: 1500-2100
tests: 2450-3150
files:
- docs/superpowers/plans/2026-12-*-a2158-*.md
- docs/backlog/*.md
- docs/developers/*.md
- docs/operations/first-live-fiscal-setup.md
- apps/setup/src/**
- apps/dashboard/src/dashboard-app*.ts
- apps/dashboard/src/api/*-api.ts
- apps/dashboard/src/screens/login-screen*.ts
- apps/dashboard/src/widgets/recovery-pack-*.ts
- apps/dashboard/src/i18n/strings/*.ts
- apps/server/src/guide/*/aeat-certificate.md
- apps/server/src/first-*.ts
- apps/server/src/setup-*.ts
- apps/server/src/*recovery-pack*.ts
- apps/server/src/master-key-record.ts
- apps/server/src/boot.setup-routes.test.ts
- apps/server/src/fiscal-readiness*.ts
- apps/server/src/module-operation-host*.ts
- apps/server/src/testing/staged-hour-restore.ts
- apps/server/test/*.ts
- apps/server/test-durations.json
- packages/db/src/english-only-*-keeps.ts
- packages/db/src/recovery-pack-record*.ts
- packages/fiscal-verifactu/package.json
- packages/fiscal-verifactu/src/setup/**
- packages/fiscal-verifactu/src/*.ts
- packages/fiscal/src/contribution.ts
- packages/module/src/*setup*.ts
- packages/provisioning/README.md
- packages/provisioning/src/*.ts
- packages/store/src/state-layout.ts
- packages/ui/src/*.ts
- packages/ui/src/components/wt-*.ts
- scripts/english-only.test.ts
- scripts/setup-wizard-fiscal-fields.test.ts
