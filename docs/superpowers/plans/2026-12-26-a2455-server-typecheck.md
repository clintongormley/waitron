# A2455 · One Server typecheck at a time on the Mac

## Reuse search

- `rg -n 'runTypecheck|waitron-typecheck|--checkers|A1448' scripts docs/developers/ci-and-gates.md docs/backlog/ci.md` found the shared launcher, its paused compiler fixture and A1448’s missed errors. Simplify the existing lock, reuse the fixture and keep full checks.
- `rg -n 'typecheck|type check|tsc|GOMEMLIMIT' .husky/pre-push .github/workflows/ci.yml scripts/changed-scope.mjs` traced the package commands. Leave selection, the hook and both CI jobs alone.

## Outcome and focused checks · one pull request

Updated Mac checkouts sharing a writable primary lock run one Server compiler at a time alongside at most one other package. A sandbox denied access still warns and runs unlocked.

- [ ] In `scripts/typecheck.test.mjs`, change the two-Server case first. After the first compiler signals readiness, start another checkout with 24 GiB free and a writable second slot in scratch. Require one wait message and the first compiler’s exit before the second starts. Run `pnpm exec vitest run scripts/typecheck.test.mjs --maxWorkers=2` on Mac and observe overlap.
- [ ] Remove polling and the second slot from `scripts/typecheck.mjs`. Wait on the original lock and keep its descriptor in the compiler. Retire the extra-slot cases, memory injection and threshold names. Rerun the file for ordering, cancellation, UI alongside Server, Shared waiting on UI, denied access, exit codes, memory overrides and non-Mac arguments.
- [ ] Rewrite the slot rules throughout “Typecheck memory targets” in `docs/developers/ci-and-gates.md`. Leave `~/Library/Caches/waitron-typecheck.lock.second` at mode 000. Remove only after checking each registered launcher by exact path from `git worktree list` and confirming no worktree retains the old launcher and no old process remains.

## Measurements and decisions for the guide

- [ ] From `apps/server` on one revision, run serially twice per setting with isolated native TypeScript 7.0.2 and 7.1.2 binaries. Use `GOMEMLIMIT=8GiB /usr/bin/lockf -k ~/Library/Caches/waitron-typecheck.lock /usr/bin/time -l "$compiler" -p tsconfig.json --noEmit --checkers "$n"` for 4, 2 and 1. Check help for the default and run it separately if distinct or unclear. Record exit, user plus system CPU seconds and peak resident MiB. Compare both versions and supplied figures, ignoring elapsed time. Among successful settings with lower worst peak than that version’s default and no increase in mean CPU, prefer lowest peak then CPU. Otherwise keep defaults. Test forwarding and explicit overrides before applying a winner to Mac Server on 7.0.2 only. Upgrade separately.
- [ ] Keep incremental off. Require A1448’s missing script or a watcher-cleared equivalent. In a disposable checkout with `--tsBuildInfoFile` under `mktemp -d`, prime Dashboard, rename `WtModal.heading` in `packages/ui/src/components/wt-dialog.ts` and check global tag callers. Confirm 7.0.2’s false pass. On 7.1.2 require plain `tsc --noEmit` to fail with caller errors and both warm runs to fail with those same diagnostics before proposing local reuse. CI stays full.
- [ ] In one paragraph use a separate locked `--listFilesOnly` run to count package versus Server sources. Built declarations could avoid checking dependency bodies but public types remain. Weigh that against ordered builds, subpath exports such as DB’s and stale output after edits or switches. No build.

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
