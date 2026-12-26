# A2455 · One Server typecheck at a time on the Mac

## Reuse search

- `rg -n 'runTypecheck|waitron-typecheck|--checkers|A1448' scripts docs/developers/ci-and-gates.md docs/backlog/ci.md` found the shared launcher, its paused compiler fixture and A1448’s missed errors. Simplify the existing lock, reuse the fixture and keep full checks.
- `rg -n 'typecheck|type check|tsc|GOMEMLIMIT' .husky/pre-push .github/workflows/ci.yml scripts/changed-scope.mjs` traced the package commands. Leave selection, the hook and both CI jobs alone.

## Compiler upgrade · first pull request

The watcher revised the scope on 26 December at 12:50 (Lane H questions). Use the existing package commands and the native compiler selected by `pnpm-lock.yaml`. Keep the root TypeScript 6 alias for linting.

With each version, require Server to report both deliberate assignment errors, one in Server and one in Shared, with identical locations and messages. Remove both errors and compare every package’s full typecheck serially. Name the three return types flagged by TS2883 with the methods they forward to. Supply the advance refusal code in the Till fixture for TS2322. Keep the assertions. Report the 7.1 release changes. Leave incremental checking off and keep CI selection unchanged.

```text
Land-check:
product: 3-3
tests: 6-6
files:
- apps/till/src/widgets/bill-pay-dialog.ts
- apps/till/src/widgets/bill-pay-draft.ts
- apps/till/src/widgets/extra-cancel-sheet.test.ts
- packages/adjustments/src/dashboard/adjustment-report-address.ts
- pnpm-lock.yaml
- docs/developers/ci-and-gates.md
- docs/superpowers/plans/2026-12-26-a2455-server-typecheck.md
```

## One Server slot · second pull request

Updated Mac checkouts sharing a writable primary lock run one Server compiler at a time alongside at most one other package. A sandbox denied access still warns and runs unlocked.

- [ ] In `scripts/typecheck.test.mjs`, change the two-Server case first. After the first compiler signals readiness, start another checkout with 24 GiB free and a writable second slot in scratch. Require one wait message and the first compiler’s exit before the second starts. Run `pnpm exec vitest run scripts/typecheck.test.mjs --maxWorkers=2` on Mac and observe overlap.
- [ ] Remove polling and the second slot from `scripts/typecheck.mjs`. Wait on the original lock and keep its descriptor in the compiler. Retire the extra-slot cases, memory injection and threshold names. Rerun the file for ordering, cancellation, UI alongside Server, Shared waiting on UI, denied access, exit codes, memory overrides and non-Mac arguments.
- [ ] Rewrite the slot rules throughout “Typecheck memory targets” in `docs/developers/ci-and-gates.md`. Leave `~/Library/Caches/waitron-typecheck.lock.second` at mode 000. Remove only after checking each registered launcher by exact path from `git worktree list` and confirming no worktree retains the old launcher and no old process remains.

Expected additions cover the launcher and tests below. Removing the old cases could cut about 100 test lines.

```text
Land-check:
product: 4-25
tests: 15-55
files:
- scripts/typecheck.mjs
- scripts/typecheck.test.mjs
- docs/developers/ci-and-gates.md
- docs/superpowers/plans/2026-12-26-a2455-server-typecheck.md
```
