# A1274 — Keep the former main box stopped after it loses `node.db`

## Reuse search

- `rg -n 'relinquishFiling|stepdown|node\.state_missing' apps/server/src` found the acceptance route and boot guard to extend. Stepdown and Carry on keep their database checks. Stepdown happens before the spare accepts the final copy.
- `rg -n 'HANDOVER_DIR|writeFileDurable' apps/server/src packages/{handover,store}/src` found the local folder and durable writer to reuse. Final-copy files predate acceptance. The replacement mark serves a separate boot hold and restore flow.
- The `A1274` and `Slice 5` searches in `docs/backlog/replication-cloud.md` and `docs/superpowers/plans` found A947’s lost-node guard and A1018’s acceptance flow. Reuse both and their existing test suites.

**Finish line.** Lane I queue A1274 asks for proof outside `node.db`. After a controlled takeover, the former main box that loses that database must stop before Carry on, sales or filing, even with its old chart. In a simulation on `8824a33ba2`, the spare recorded a sale and the old box reported `acceptingSales: true` after HTTPS Carry on. No live filing was tested.

**Current design.** Keep the plain recovery page. `DESIGN.md:1676–1678` lists frames `pB-recovery-1280.png` and `pB-recovery-390.png`. The owner chose “Card, like setup (Recommended)” on 2 December 2026 in [round 13](../specs/2026-12-02-one-of-each-ui-design.md#round-13--features-built-twice-a1817), lines 1532–1538. That choice covers the look only.

**Pieces used.** Under `apps/server/src/`, keep the card and styles in `guide-pages.ts`, Retry, details, masked log and declaration link in `recovery-surface.ts`, and the `node.state_missing` entry in `i18n/recovery-page.ts`. Shorten its explanation in English and Spanish to say what this box lost and why it stops. Check both in `recovery-surface.test.ts`.

## Steps and checks in `apps/server/src/`

1. **Save proof before the spare gets permission.** In `handover-source-api.ts`, after validating the first acceptance inside `relinquishFiling`’s transaction, save a file before committing the relinquishment. Extend `stop-mark.ts` with `HANDOVER_DIR/relinquished-<source UUID>`, the shared `nodeId` validator, `mkdirDurable`, `writeFileDurable` and `syncFolderHolding` on the directory so even a previously created folder reaches disk. A failed folder sync or file write leaves no new event and withholds the reply. Both replay paths keep returning the stored bytes. First add “a failed proof write withholds relinquishment and an acceptance retry succeeds” in `handover-relinquish.test.ts`. Preserve the two-post and lost-reply reboot tests. Give the existing “no later state” restart case the file at `source_stepped_down` to cover a crash before commit with the restriction intact.
2. **Refuse before asking the spare.** Pass `config.stateDir` from `boot.ts:1915` into `refuseLostNodeState` in `node-state-missing.ts`. With no role row, check this box’s file before any chart return. Only ENOENT means absent. If present and the signing key is missing, throw `node.state_missing`. Otherwise retain the existing checks. Share the file check with the replacement mark. Keep the existing ENOTDIR case in `stop-mark.test.ts` and the first-box and restore controls in `boot.node-state-missing.test.ts`. Run `pnpm --filter @waitron/server exec vitest run src/handover-two-boxes.test.ts src/handover-relinquish.test.ts src/boot.node-state-missing.test.ts`. All must pass without unhandled errors. The red “losing node.db” case (`6c35133094`) resolved a waiting start. Tracing the failing `peerKeyOf` call found `credentials.missing` at `start-peer-check.ts:285` during that restart, after the proposed stop.
3. **Check existing cleanup.** `packages/store/src/state-layout.ts:293–298` excludes the folder from backup and marks it for deletion on reset. Check reset and rejoin under a new ID with the two-box suite. Delete A1274 from both backlog files and put the restore risk under A1425 in `docs/backlog/replication-cloud.md`.

**Limits.** Preserve existing restore behaviour. A restore can supply its own `node.db` (`restore.ts:445–451`). A pre-handover backup with the same ID and key could still let two boxes sell. Blocking that restore changes recovery policy. An old file can also stop a later legitimate main with the same ID if it loses its database. No protection for loss of both stores or earlier handovers. No chart, protocol, schema or fiscal changes.

**Estimated changed lines.** Production 45–65, tests 100–125 including the 47-line regression, test support 0, backlog cleanup about 16.

**Watcher clearance.** The watcher cleared the plan after Claude’s review on 14 December 2026 at 23:47, then the shorter recovery wording and the startup rule in `CLAUDE.md` on 15 December at 00:28.
