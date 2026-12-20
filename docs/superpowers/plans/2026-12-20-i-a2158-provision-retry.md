# A2158 · Retry Provision after a readiness refusal

## Reuse search

- `rg 'activateFirstSetup\(|recoveryDelivery\.consume|assertReady\(' apps packages` found one fix point. Web `first-fiscal-activation.ts:139` and CLI `first-setup-command-activation.ts:60` share `activateFirstSetup`. Keep both adapters. `first-setup-command-deployment.ts:252` only checks production readiness.
- `git blame` on activation lines 116–120 and test 272, `git log` and `docs/operations/a679-changed-checks.md:2539–45` trace the order to A679 (`4e318802f6`). Confirming you kept the pack grants one activation. Moving readiness first breaks test 200’s requirement to check permission first. Allowing repeat use by attempt ID breaks single use. Follow `first-setup-preparation.ts:150–154`’s check-then-spend pattern with the pack’s own checks.
- Reuse the status refresh in `first-setup-session.ts`, the fiscal-test refusal in `setup-app.ts:2311` and the existing kept confirmation (`apps/server/src/first-setup-recovery-delivery.test.ts:441–477`). Test 272 reproduced a spent grant, not a browser dead end. The command checks readiness before the pack (`cli.ts:380–391`) and a later process cannot resume (provisioning README:109).

**Current design** · Keep the screens on main under DESIGN.md:2521–25. The 7 December 2026 decision is the fallback rule for screens without a drawing. It does not approve these layouts.

**Pieces used** · Keep `apps/setup/src/screens/{fiscal-test,email,review,initial-setup}-screen.ts`, their existing fields and buttons, the pack confirmation and the refusal above actions (`packages/ui-core/src/components/wt-form-actions.ts`). No new words or layout.

## One PR pending the watcher’s decision

1. In `setup-app-first-fiscal.test.ts` extend the journey through pack confirmation using `checkActivationReply`. Refuse Provision with `setup.fiscal_test_required`. Follow the existing owner and resume controls. Record where returning to Fiscal test, confirming the same pack and reaching Done fails. If it already works, stop and report that result. Keep lost replies and changed ownership or revision on recovery.
2. **Recommended if fresh confirmation stands.** For that explicit refusal in `setup-app.ts`, refresh the session and reuse the Fiscal test route only for the same owner, attempt and revision still at `consumption-intent`. After a successful test follow the existing steps including fresh pack confirmation. Assert two submissions on the same attempt, a fresh confirmation and Done. Keep A679’s single use and both command checks unchanged.
3. **Only if the watcher clears retry without reconfirming instead.** Expect one confirmation in the journey. Explicitly replace test 272’s second refusal with two readiness calls, one provision and one publication after retry. Preserve unchanged state, zero identities and no writes on refusal, and test 200’s missing permission refusal. In `first-setup-recovery-delivery.ts` share validation with a read-only check. Under the existing lock in `first-setup-activation.ts` check all grants, await readiness, then consume before calling provision. Test that checking leaves the grant usable once, another attempt fails and expiry still applies. Reuse the same browser route with readiness retained only after unchanged refresh. Add a dated pointer to the A679 record. No retry after preparation failure or across command runs.

Run the named files before and after with `pnpm --filter @waitron/setup exec vitest run setup-app-first-fiscal.test.ts first-setup-session.test.ts` and `pnpm --filter @waitron/provisioning exec vitest run first-setup-activation.test.ts first-setup-recovery-delivery.test.ts cli-first-setup.test.ts`. Check the production command refusal at :1086. Remove only the resolved Provision sentence in the backlog. Two run-it reviews and lane P before watcher landing.

Estimate 15–35 product and 35–75 test lines for routing alone. If the watcher selects the grant change, use the larger estimate below and narrow the block to the chosen route before building.

Land-check:
product: 35-65
tests: 75-140
files:
- apps/setup/src/setup-app.ts
- apps/setup/src/setup-app-first-fiscal.test.ts
- packages/provisioning/src/first-setup-recovery-delivery.ts
- packages/provisioning/src/first-setup-recovery-delivery.test.ts
- packages/provisioning/src/first-setup-activation.ts
- packages/provisioning/src/first-setup-activation.test.ts
- docs/operations/a679-changed-checks.md
- docs/backlog/self-service-refusals.md
- docs/superpowers/plans/2026-12-20-i-a2158-provision-retry.md
