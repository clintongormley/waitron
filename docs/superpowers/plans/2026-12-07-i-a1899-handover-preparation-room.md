# A1899. Check the spare’s preparation room before handover

A spare with a nearly full module preparation record can run out of room while choosing its new fiscal identity. During a controlled handover, refuse the copy before the spare accepts it and asks the old box to give up filing. This is the existing room estimate, extended to the spare’s own record for each module that activates on promotion. [Backlog discussion](../../backlog/replication-cloud.md#the-module-preparation-file-grows-with-every-write-and-a-handover-cannot-promise-room-in-it), [A1724 probe in PR #4839](https://github.com/clintongormley/waitron/pull/4839).

`boot.ts:2923` gives comparison the enabled module descriptors. `handover-compare.ts:359` currently passes only incoming revisions to the room check. `handover-destination-duty.ts:497` waits on refusal before `accept`, and only `copy_accepted` reaches the signed acceptance post. `handover-source-api.ts:276` records relinquishment after that post. The old box has already stepped down by comparison. This check comes before it gives up filing to the spare.

**Scope.** One read-only comparison check. Fiscal records, chains, series, filing, state formats, history growth and proving how a deployed spare reaches the seeded history size are outside this task.

## Task. Include the promotion modules in the room check

**Files and estimated changed lines.** About 10–15 production lines in `apps/server/src/handover-compare.ts` and `packages/provisioning/src/module-preparation-state.ts`, 25–40 test lines in `apps/server/src/handover-compare.test.ts`, and 50–65 documentation lines across this plan, `docs/backlog.md` and `docs/backlog/replication-cloud.md`.

- [ ] After Claude’s plan review and watcher clearance, reproduce the later refusal on the base in a disposable checkout. Apply the temporary patch published in PR #4839 and run `pnpm --filter @waitron/server exec vitest run src/handover-minute-history.test.ts -t 'A1724 measures local retained' --reporter=default`. Expect the empty incoming list to pass the old size check, the incoming fiscal revision control to be refused, and `spareSelects` to refuse `setup.attempt_invalid` after switch-on leaves too little room to save the selection. Repeat with the generated archive capped at ten rows and expect both size checks to pass and selection to succeed. Keep the output in the lane receipts and the temporary patch out of the PR.
- [ ] Add “refuses a nearly full promotion record with no incoming revisions” under “the retained selections.” Use `rig()`, its signed indicator with an asserted empty revision list, and `seedModuleRecord` to leave about 1 KiB in the spare’s fiscal record using only `retained`. Assert that `compareRow()` returns `handover.preparation_state_too_large`. A small fiscal record and the same large retained payload in a module without standby activation should each return `{ ok: true }`. Run `pnpm --filter @waitron/server exec vitest run src/handover-compare.test.ts -t 'the retained selections'` and see the new refusal assertion fail with `{ ok: true }` while the controls pass.
- [ ] In `settingsRefused`, pass the enabled names with `provisioning?.standby?.activate`, the same descriptor field `promote.ts:214` uses. Unconfigured fiscal operations omit `recovery` and `dormantSetup`. Give `modulePreparationMergeFits` an optional `readonly string[]` third argument for those names, defaulting to empty. Check the union of those names and incoming revision names using the existing full-record check, shared prepared-byte check and reserve calculation. Return the existing refusal. Use the existing helper tests for the arithmetic.
- [ ] Run the focused suites below and check the reported test counts. `handover-fetch` checks that this refusal keeps the spare in `prepared`. The controlled case checks the successful route to relinquishment. Run both fiscal suites and the invoice-series writer guard unedited.

  ```sh
  pnpm --filter @waitron/server exec vitest run src/handover-compare.test.ts src/handover-fetch.test.ts src/handover-minute-history.test.ts
  pnpm --filter @waitron/server exec vitest run src/handover-controlled.e2e.test.ts -t 'M1 relinquishes filing to M2, which records it and asks for the start that places'
  pnpm --filter @waitron/provisioning exec vitest run src/module-preparation-state.test.ts
  pnpm --filter @waitron/fiscal-verifactu exec vitest run --project node src/write-path.e2e.test.ts src/inmutabilidad.test.ts
  pnpm exec vitest run scripts/write-path-tables.test.ts
  ```

- [ ] Delete the completed entry, empty bundle and both index links in the implementation PR. Keep A1724’s measurements as a dated baseline with both historical link anchors. Handover requires two Claude run-it reviews and watcher clearance.
