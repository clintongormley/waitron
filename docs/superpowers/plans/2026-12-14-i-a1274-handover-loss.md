# A1274 — Keep the former main box stopped after it loses `node.db`

## Reuse search

- `rg -n 'relinquishFiling|stepdown|node\.state_missing' apps/server/src` found the acceptance route and boot guard to extend. Stepdown and Carry on keep their database checks. Stepdown happens before the spare accepts the final copy.
- `rg -n 'HANDOVER_DIR|writeFileDurable' apps/server/src packages/{handover,store}/src` found the local folder and durable writer to reuse. Final-copy files predate acceptance. The replacement mark serves a separate boot hold and restore flow.
- The `A1274` and `Slice 5` searches in `docs/backlog/replication-cloud.md` and `docs/superpowers/plans` found A947’s lost-node guard and A1018’s acceptance flow. Reuse both and their existing test suites.

**Ask and finish line.** The watcher’s `~/waitron-campaign-i/queue.md`, A1274, asks for a handover record outside `node.db`. After takeover, the former main box with its old chart and a lost `node.db` stops with `node.state_missing` before Carry on, sales or filing can start. In a two-box simulation on `8824a33ba2`, the spare recorded a sale and the old box reported `acceptingSales: true` after HTTPS Carry on. Vitest also caught `credentials.missing` during the peer check. This did not test a standalone process or live filing.

**Current design.** `DESIGN.md` → Current drawings → The box’s plain pages, frames `pB-recovery-1280.png` and `pB-recovery-390.png`, and [one-of-each round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817), owner-approved 2 December 2026.

**Pieces used.** Card and style from `apps/server/src/guide-pages.ts`. Retry, details, masked log and declaration link from `apps/server/src/recovery-surface.ts`. Failure text from `apps/server/src/i18n/recovery-page.ts`.

## Steps and checks

1. **Save before relinquishing.** In `apps/server/src/handover-source-api.ts`, save proof inside `relinquishFiling`’s existing transaction, after checking the operation and before committing the first relinquishment. Add `apps/server/src/handover-relinquishment-mark.ts` for `HANDOVER_DIR/relinquished-<encoded source ID>`. Use `writeFileDurable` and `syncFolderHolding` on the handover directory so its parent also reaches disk. Failure withholds the reply and rolls back a new event. A crash before commit can leave the file on an already restricted box. Keep both replay paths returning the stored bytes. The event can only commit after the file is saved. In `apps/server/src/handover-relinquish.test.ts`, start with **“a failed proof write withholds relinquishment and an acceptance retry succeeds”**. Keep **“two posts at once record one relinquishment, and both answer it”** and the **“a reboot of M1 between relinquishment and M2’s assumption”** case.
2. **Refuse before listening.** In `apps/server/src/boot.ts` and `apps/server/src/node-state-missing.ts`, add the file to the existing guard when both role and signing key are missing. An intact restriction still takes the restricted start. Only a missing path counts as absent. Run the regression from `6c35133094`, **“refuses a second main start after handing over and losing node.db before the new chart arrives”** in `apps/server/src/handover-two-boxes.test.ts`. In `apps/server/src/boot.node-state-missing.test.ts`, keep **“a first box with no mode row still starts as the sole primary”** and extend **“a restored box with a rebuild marker and a fresh node.db starts”** with the same-ID file and restored signing key.
3. **Keep proof local.** `packages/store/src/state-layout.ts` excludes `HANDOVER_DIR` from backup. Shell and replaced-box resets remove or set it aside. A restore with a signing key must still start even if the same ID’s file remains. Rerun the case in `apps/server/src/handover-two-boxes.test.ts` where **“the old box, reset and joined again under a new id, takes over”**. Delete A1274 from `docs/backlog.md` and `docs/backlog/replication-cloud.md` in the fix PR.

**Exclusions.** Visual changes, wire protocol, migrations, fiscal records and rules, chart changes, and reconstruction of handovers that predate the file.

**Estimated changed lines.** Production 45–65, tests 90–115 including the 47-line regression, test support 0, backlog cleanup about 16.
