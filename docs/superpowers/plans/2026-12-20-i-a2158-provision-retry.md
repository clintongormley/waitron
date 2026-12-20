# A2158 · Retry Provision without keeping the pack twice

## Reuse search

- `rg 'activateFirstSetup\(|recoveryDelivery\.consume|assertReady\(' apps packages` found one fix point. Web `first-fiscal-activation.ts:139` and CLI `first-setup-command-activation.ts:60` share `activateFirstSetup`. Keep both adapters. `first-setup-command-deployment.ts:252` only checks production readiness.
- `git blame` on activation lines 116–120 and test 272, `git log` and `docs/operations/a679-changed-checks.md:2539–45` trace the order to A679 (`4e318802f6`). Confirming you kept the pack grants one activation. Moving readiness first breaks test 200’s requirement to check permission first. Allowing repeat use by attempt ID breaks single use. Follow `first-setup-preparation.ts:150–154`’s check-then-spend pattern with the pack’s own checks.
- Reuse `FirstSetupSession.refresh()` and `setup-app.ts:2311`’s fiscal-test route. Provision requires a refresh after failure and the wizard clears `firstReady` (:2226), forcing another pack step.

**Current design** · Fiscal test, Email and Review retain their main layouts (DESIGN.md:2521, no dedicated drawing or spec, owner 7 Dec 2026). No format changes.

**Pieces used** · Keep `apps/setup/src/screens/{fiscal-test,email,review}-screen.ts`, their fields, preview and buttons (`packages/ui/src/components/wt-{input,combobox,text-preview,button}.ts`) and refusal above actions (`formMessage`, `packages/ui-core/src/components/wt-form-actions.ts`).

## One PR · Red then green

- [ ] **“Retry Provision on the same attempt”** (`first-setup-activation.test.ts:272`). Refuse readiness once with `setup.fiscal_test_required`. Assert unchanged state and revision, zero identities, no provision or publication. Retry without reconfirming. Expect two checks, one real provision and one publication. Today retry returns `setup.not_ready`. Extend :289 to retry after preparation refusal. Keep :200. Reject another attempt before readiness and expiry during preparation before activation.
- [ ] **“Retry command completion”** (`cli-first-setup.test.ts:1086`). Keep all production refusal assertions. Capture the owner as at :800, save matching evidence as at :1033 and retry `completeFirstSetupCommand` in-process. Expect complete instead of `setup.not_ready`. No cross-run resume (provisioning README:109).
- [ ] **“Run the test and press Provision again”** (`setup-app-first-fiscal.test.ts`). Reuse `checkActivationReply` through pack confirmation. Refuse at revision 4. Expect Fiscal test with the reason (currently the owner screen), accepted fiscal and email tests, Review → Provision → Done. Two submissions, identical owner/attempt/revision, one pack confirmation. Changed revision stays in recovery.
- [ ] Share `first-setup-recovery-delivery.ts` validation between read-only `check(owner, module, hold)` and `consume`. Preserve deletion before awaiting. In `first-setup-activation.ts` check all required grants under the lock before readiness. Consume in `beforeTransaction` after module checks, before publication binding increments revision. Recheck owner, generation, attempt, revision, document, staged key and original five-minute expiry. Leave committed retries and fiscal rules untouched.
- [ ] In `setup-app.ts` refresh only on that explicit readiness refusal. Keep `firstReady` and reuse the refusal route only for unchanged ownership, attempt and revision still at `consumption-intent`. Preserve recovery on refresh failure or uncertain replies. Never resubmit automatically.

Run both before and after. Require all cases green.

```
pnpm --filter @waitron/provisioning exec vitest run first-setup-activation.test.ts first-setup-recovery-delivery.test.ts cli-first-setup.test.ts
pnpm --filter @waitron/setup exec vitest run setup-app-first-fiscal.test.ts first-setup-session.test.ts
```

Update both interrupted-setup guides. Remove only the Provision sentence at backlog line 736. Two run-it reviews, lane P check, then request watcher landing.

Land-check:
product: 35-65
tests: 75-140
files:
- packages/provisioning/src/first-setup-recovery-delivery.ts
- packages/provisioning/src/first-setup-activation.ts
- packages/provisioning/src/first-setup-activation.test.ts
- packages/provisioning/src/cli-first-setup.test.ts
- apps/setup/src/setup-app.ts
- apps/setup/src/setup-app-first-fiscal.test.ts
- apps/server/src/guide/en/backup-recovery.md
- apps/server/src/guide/es/backup-recovery.md
- docs/backlog/self-service-refusals.md
- docs/superpowers/plans/2026-12-20-i-a2158-provision-retry.md
