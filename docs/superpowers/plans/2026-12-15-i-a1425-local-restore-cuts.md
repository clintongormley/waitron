# A1425 · PR 2 · Local archives and Servers

## Reuse search

`rg 'placeEmergencyCopy|writeValidated|readHistoryNodes|verifyPointer' apps packages docs` found [PR 2](2026-12-15-i-a1425-restore-identity.md)’s shared paths. Reuse part 3’s locked placement, recovery’s key and clock checks and promotion’s reserve, establish and activate steps. The restore hook skips a fresh box (F `allocated-lifecycle.ts:51–62`). Extend both history readers. Handover rows require a person (D `schema/handover/activations.ts:7–25`).

## What can ship

Only unpaired local archives without streaming qualify. C replaces the source box A even on the same hardware. The owner chose “Master key alone (Recommended)” (`questions.md`, 15 December 11:02). Authorise one restore without manager sign-in. Keep PR 1’s confirmations and signed startup check.

**Watcher needed before building.** Agree trusted admission with [A1188 part 4](2026-11-18-a1188-part4-waitron.md#declaration-and-activation) and ordinary archive and stream recovery with Cloud (paused). F `hour-recovery-preparation.ts:41–55` accepts key proof for promotion. Earlier, F `hour-dormant-standby.ts:121–126,208` requires a staff ID and A as source. F `hour-dormant-standby.test.ts:443–478` confirms key refusal. Settle that gap without impersonating staff or editing protected fiscal code.

**Smallest split.** Land 2a then 2b against signed examples. Preparation targets A (`recovery-preparation.ts:145–150`), placement installs A (`restore.ts:440–449`) and promotion requires C’s row (`promote.ts:190–208`). Placement alone leaves C unable to trade. Request one longer PR for 2c–2e (6¾h). Enable setup and command-line restores together at 2e.

## Cuts and failing tests

Estimates give working time and product/test lines. Paths start at `apps/server/src/`, D at `packages/db/src/`, F at `packages/fiscal-verifactu/src/` and UI at `apps/dashboard/src/`. Watch each named case fail before implementing it, then rerun the file.

- **2a · History · 2h · 75/75.** D `history-nodes.ts`, `index.ts` and F `backup-verification-certificates.ts` follow A’s signed replacement in venue settings, excluded from configuration exports. D `history-nodes.test.ts` — “mixed handovers and restores count A once”. F `backup-verification-certificates.test.ts` — “C finds A’s certificate and rejects forged links”.
- **2b · Servers · 1½h · 40/45.** Read 2a’s date in `membership-removal.ts`, UI `api/servers-api.ts`, `screens/servers-table.ts`, `i18n/strings.ts` and `i18n/strings/servers.ts`. `membership-removal-api.test.ts` and UI `screens/servers-screen.test.ts` — “A replaced on date, C current, ordinary removal undated”.
- **2c · Permission · 2h · 75/85.** In `recovery-entry.ts`, `recovery-preparation.ts`, `recovery-module-operation.ts`, `restore-command.ts`, `restore-flow.ts` and `restore-request.ts`, bind the checked archive digest, event, A, fresh C and C’s public key before preparation. `restore-operation-placement.test.ts` — “the key authorises only this archive, event and box”. `restore-flow.test.ts` — “only retries reuse C and its sealed key”.
- **2d · Placement · 2h · 80/95.** Under the venue lock share `emergency-copy-placement.ts` with `restore.ts`. Stage a fresh `node.db` with mirror role, both IDs in one event, restrictions by ID and C’s key sealed with the venue ring. Keep the master-key verifier. `boot.emergency-copy.test.ts` — “`node-entry.ts` and `boot.ts` refuse incomplete or wrong-ID starts with `node.emergency_copy_unactivated`”. `recovery-surface.test.ts` — “neutral wording for either copy” in `i18n/recovery-page.ts`.
- **2e · Switch · 2¾h · 100/110.** `node-operation-preparation.ts`, `promote.ts`, `membership-mint.ts` and `join-requests.ts` admit C at A’s address. After time confirmation, commit C’s new installation, chain and series, the chart naming C primary and A removed, A’s signed statement (venue, IDs, C’s public key, date, term) and print-agent reassignment in one venue transaction. Keep A’s public key and history. Discard its working private key, finish C’s role (`promoted-role.ts`) and publish `trading.env` last (`restore-secrets.ts`). `restore-placement-crash.e2e.test.ts` — “restart after either commit activates C only once”. `restore-fiscal-e2e.test.ts` — “first invoice uses C, A’s hashes stand”. `device-after-offline-restore.test.ts` — “till, printer, agent and reader work without pairing”.

**Limits.** Before switching, reconcile [design §7](../specs/2026-11-07-restore-takes-new-identity-design.md) and CLAUDE.md §5 with the maintainer. Test inherited shifts and C’s separate chain in `packages/workforce/src/restore-continuation.test.ts`, retaining source hashes and fork refusal. Run F `write-path.e2e.test.ts` and `inmutabilidad.test.ts` unchanged. Pin retained IDs for streaming archives, paired and managed copies in `restore-command.file.test.ts` and `boot.setup-routes.test.ts` until PRs 3–4. Leave spare adoption and hosted sign-in alone. Two Claude run-it reviews per PR. Owner lands the switch.

- **Current design.** DESIGN.md’s phone rows (7 December, Servers #5981), recovery card `pB-recovery` (round 13, 2 December) and A1425 §6 (owner, 7 November).
- **Pieces used.** `recovery-surface.ts` card, UI `screens/servers-screen.ts` (`wt-data-table`), `screens/servers-table.ts` (phone row, `wt-lozenge` and note), `formatAbsoluteDate` in `packages/shared/src/date-time.ts`. Check both themes at phone and desktop widths.
