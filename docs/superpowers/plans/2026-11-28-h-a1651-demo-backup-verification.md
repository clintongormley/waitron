# A1651 · Verify preproduction backups made without a fiscal certificate

Cloud should be able to offer a verified copy of a Demo made without a certificate for its
existing recovery approval flow. The watcher routed this as A1651 at 18:54 on 28 November
(Lane H’s `questions.md`). Claude’s plan read proposed using preproduction as the boundary,
which also serves Prepare. Lane H proposes that scope for watcher clearance.

**Cause.** The VeriFactu certificate check only accepts the empty state for an absent or zero
schema. The server handles those schemas before calling the module. A provisioned preproduction
venue has a migrated VeriFactu schema even when setup never required a certificate. Its missing
credential therefore returns `secret_unavailable`. On 72986f14285f, synthetic Demo and Prepare
captures reproduced that refusal with distinct box and Cloud keys. Demo with a synthetic
certificate passed. The original 6dbebd2f498a verifier reproduced with a shared synthetic key
and the current test fixture’s source-node binding. On main, the intact production control
verified and the control with its credential removed was refused. An intact certificate does
not enter this missing-credential branch. Lane G is confirming why the stored uploads failed.

1. **Fail first.** Add `apps/server/src/backup-verification.demo.test.ts` with `useVenueDb`,
   `provisionVenue` with the preproduction throwaway allocation, `ensureBoxSecrets`,
   `writeTradingEnv`, `createSealedStateRefresher` and the existing `runCloudArchive` helper.
   Bind the request to the real capture and grant. Require `passed/none`, every module and the
   VeriFactu secret check passing, `activation: "not_attempted"` and empty verification scratch.
   The first run must receive `unavailable/secret_unavailable`, as in the traced probe.
2. **Admit the empty state.** In `packages/fiscal-verifactu/src/backup-verification-secrets.ts`,
   use the captured environment already checked against the archive and deployment stamp.
   On both copies, accept a preproduction venue with the credential and certificate-history
   tables present and both the signing credential and certificate history absent. Reuse the
   current empty-history check and keep the immutable comparison and all installed-certificate
   checks. Keep the prior zero-schema handling. File formats, key selection, fiscal chains
   and activation stay outside this change.
3. **Prove the refusal still works.** In the same capture suite, check a Demo whose archive retains
   a certificate installation but lacks the credential. Require `unavailable/secret_unavailable`.
   In `backup-verification-secrets.test.ts` run the existing positive-schema empty-state refusal
   as production. Keep both installed production controls byte for byte. Run the changed,
   installed and compatibility suites, plus the unedited queue gates `write-path.e2e.test.ts`,
   `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` and `till-app-menu-refresh.test.ts`.
4. **Finish.** Expect 8–18 product lines and 130–190 test lines. Confirm the stored refusal with
   Lane G before opening the PR. Update the Juniper paragraph in `docs/backlog/box.md` with
   established findings. Use finish-branch and current-head CI. Give G the exact revision for
   pinned verification and ordinary recovery. The local verifier only checks backup data.
