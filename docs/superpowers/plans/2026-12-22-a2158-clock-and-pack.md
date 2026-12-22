# A2158 · Clock and recovery pack · #6708

## Reuse search

- `secondClockChoices`, `X-Waitron-Setup-Owner` and `sessionStorage` led to `first-hour.ts`’s automatic retry and the shared waiting slot in `clock-wait.ts`. Keep both. Restore and handover require different proof.
- `packNotShown`, `savePackRecord` and `markRecoveryPackReceived` led to Done’s restart check and Dashboard’s `api/{account,backup}-api.ts` and `widgets/recovery-pack-dialog.ts`. Share via `@waitron/dashboard-kit` their sign-in, make, confirm and lost-confirmation handling. `fresh-sign-in.ts` assumes an existing session.

## Current design

- [A2158, What a person sees, steps 8–9](../specs/2026-12-20-a2158-first-setup-one-review-design.md), frames `4-time-window` and `5-done-pack`, owner 20 Dec 2026, supersede [A2030’s tick and password](../../../DESIGN.md#current-drawings). Watcher 22 Dec 08:52 requests two changes. Show new placements in lane P’s pictures for the owner.

## Pieces used

- Keep the waiting slot in `wt-box-time-dialog.ts` and the venue times. Use one `wt-input` for the password and `wt-form-actions` for errors. Keep `#recoveryPackStep` in `screens/done-screen.ts` with its existing words, `wt-master-key-box` and `wt-button`. Share the API calls in `packages/dashboard-kit/src/recovery-pack.ts`.

## Watcher decisions

- **Clock decided.** Watcher 22 Dec 09:00 after the failed second-browser check (`setup-app.test.ts:3518`, `first-fiscal-hour-configured.test.ts:207`), “To continue, keep this screen open and connect this box to the internet.” No handoff.
- **Missing pack.** A lost reply leaves the completed attempt without the key in this tab (reproduced in `setup-app-first-fiscal.test.ts:796`). Other errors can show the same message (`setup-app.ts:2204,3146`). No evidence identifies a particular live failure. Recover on confirmed completion without a pack, including after reload.
- **A2260** covers the saved mark and the Dashboard prompt at administrator sign-in in a separate pull request (watcher, 22 Dec 09:05 and 09:26).
- **HTTPS.** Use `/setup/connection` if trust or address changes. In `packages/dashboard-kit/src/replacement-pack.ts`, check HTTPS before sign-in and sign out in `finally` after a full sign-in.

## Checks and changes after Claude’s plan read and watcher clearance

Run each suite red then green with `pnpm --filter @waitron/<package> exec vitest run <file>`.

- [x] **2 · 20–50 product lines, 40–90 test lines.** In `first-hour.ts` override only the box’s own setup wait in every language. Leave restore and emergency words alone. In `first-hour.browser.test.ts` show the cleared line while the server answers but time stays unsynchronised across retries. Check no selection until sync, then automatic continuation. Keep existing server ownership tests.
- [x] **4 · 350–600 product, 350–650 tests.** Drop Provision’s reply in `setup-app-first-fiscal.test.ts`. In `setup-app.ts` replace the Backups detour with Done’s restart wait even if setup routes disappear. Preserve interrupted recovery. Never replay Provision. Use the new administrator’s email and freshly entered password at `/management-api/session`. Require fresh `system.manage` access. Make and confirm one replacement through the shared Dashboard calls, then show the unchanged pack in place. Never persist the password or plain key in the browser.

Keep [B, C1 and C2’s checks](2026-12-20-a2158-first-setup.md#pr-b--screens). Give lane P real pictures in encounter order, English and Spanish, 390/1280, both themes. Record `Design rule change:`. Request landing after lane P passes. Owner looks again.

Whole PR including the original work and allowance for items 1 and 3.

Land-check:
product: 1500-2100
tests: 2450-3150
files:
- packages/ui/index.html
- packages/dashboard-kit/**
- apps/setup/package.json
- pnpm-lock.yaml
- docs/superpowers/specs/2026-12-20-a2158-first-setup-one-review-design.md
- docs/superpowers/plans/2026-12-*-a2158-*.md
- docs/backlog/*.md
- docs/developers/*.md
- docs/operations/first-live-fiscal-setup.md
- apps/setup/src/**
- apps/dashboard/src/api/*-api.ts
- apps/dashboard/src/api/client-routes.test.ts
- apps/dashboard/src/widgets/recovery-pack-*.ts
- apps/dashboard/src/i18n/strings/*.ts
- apps/server/src/guide/*/aeat-certificate.md
- apps/server/src/first-*.ts
- apps/server/src/setup-*.ts
- apps/server/src/*recovery-pack*.ts
- apps/server/src/boot.setup-routes.test.ts
- apps/server/src/fiscal-readiness*.ts
- apps/server/src/module-operation-host*.ts
- apps/server/src/testing/staged-hour-restore.ts
- apps/server/test/*.ts
- apps/server/test-durations.json
- packages/db/src/english-only-*-keeps.ts
- packages/fiscal-verifactu/package.json
- packages/fiscal-verifactu/src/setup/**
- packages/fiscal-verifactu/src/testing/aeat-replies.json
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
