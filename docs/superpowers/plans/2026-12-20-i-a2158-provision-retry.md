# A2158 · Retry Provision after a readiness refusal

## Reuse search

- `rg 'activateFirstSetup\(|recoveryDelivery\.consume|assertReady\(' apps packages` found one fix point. Web `first-fiscal-activation.ts:139` and CLI `first-setup-command-activation.ts:60` share `activateFirstSetup`. Keep both adapters. `first-setup-command-deployment.ts:252` only checks production readiness.
- `git blame` on activation lines 116–120 and test 272, `git log` and `docs/operations/a679-changed-checks.md:2539–45` trace the order to A679 (`4e318802f6`). Confirming you kept the pack grants one activation. Moving readiness first breaks test 200’s requirement to check permission first. Allowing repeat use by attempt ID breaks single use.
- Reuse the status refresh in `first-setup-session.ts`, the fiscal-test refusal in `setup-app.ts` and the existing kept confirmation (`apps/server/src/first-setup-recovery-delivery.test.ts:441–477`). Test 272 reproduced a spent grant, not a browser dead end. The command checks readiness before the pack (`cli.ts:380–391`) and a later process cannot resume (provisioning README:109).

**Current design** · Keep the screens on main under DESIGN.md:2521–25. The 7 December 2026 decision is the fallback rule for screens without a drawing. It does not approve these layouts.

**Pieces used** · Keep `apps/setup/src/screens/{fiscal-test,email,review,initial-setup}-screen.ts`, their existing fields and buttons, the pack confirmation and the refusal above actions (`packages/ui-core/src/components/wt-form-actions.ts`). Reuse the existing kept button with an explicit “I kept the recovery pack” label on retry.

## One PR · watcher clearance on 20 December at 16:19

Keep A679 and both command checks. In setup-app-first-fiscal.test.ts reuse the lost-reply journey. Accept a fiscal test, confirm the pack and refuse Provision with setup.fiscal_test_required. Reconnect already refreshes the session and returns to Fiscal test, but Chromium showed Continue with no Run button.

In setup-app.ts clear the old acceptance and show the existing fiscal refusal above Reconnect. Keep the existing owner refresh, recovery handling and fresh pack confirmation. Repeat the test, email and pack steps. Check two submissions on the same attempt and revision and reach Done. Leave the separate clock refusal open.

Run setup-app-first-fiscal, first-setup-session, first-setup-activation, first-setup-recovery-delivery and cli-first-setup tests. Two run-it reviews and lane P before watcher landing.

**Review on 20 December.** The simulated server accepted a rebuilt pack. A separate browser check found a new creation time and different document and binding digests. The server accepted a repeat registration of the identical pack and refused the changed one for the same key. The watcher cleared this extension at 16:31. Keep only the public reference after successful confirmation in FirstSetupSession, scoped to module, attempt, revision and owner generation. Registration precedes delivery, so do not offer confirmation on registration alone. Replacement stays limited to a lost server key. Pass the reference through an optional member of InitialSetupActions to first-hour. On return ask for fresh kept confirmation and password against that reference. Never regenerate the pack or reuse permission. Check one registration and two matching confirmations in Chromium and a spent grant followed by fresh confirmation and activation on the server. Leave reload, lost confirmation replies, CLI refusals and server rules unchanged. Stop above 150 product lines.

Land-check:
product: 35-90
tests: 70-125
files:
- apps/setup/src/setup-app.ts
- apps/setup/src/setup-app-first-fiscal.test.ts
- docs/backlog.md
- docs/backlog/self-service-refusals.md
- docs/superpowers/plans/2026-12-20-i-a2158-provision-retry.md
- apps/setup/src/first-setup-session.ts
- apps/setup/src/first-setup-session.test.ts
- apps/setup/src/screens/initial-setup-screen.ts
- packages/module/src/setup-contract.ts
- packages/fiscal-verifactu/src/setup/first-hour.ts
- apps/server/src/first-setup-recovery-delivery.test.ts
