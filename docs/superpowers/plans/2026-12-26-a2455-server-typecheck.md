# A2455 · One Server typecheck at a time on the Mac

## Reuse search

- `rg -n 'runTypecheck|waitron-typecheck|--checkers|A1448' scripts docs/developers/ci-and-gates.md docs/backlog/ci.md` found the shared launcher, its paused compiler fixture and A1448’s missed errors. Simplify the existing lock, reuse the fixture and keep full checks.
- `rg -n 'typecheck|type check|tsc|GOMEMLIMIT' .husky/pre-push .github/workflows/ci.yml scripts/changed-scope.mjs` traced the package commands. Leave selection, the hook and both CI jobs alone.

## Outcome and focused checks · one pull request

Updated Mac checkouts sharing an account run one Server compiler at a time. One other package can still run alongside it.

- [ ] **Test first.** In `scripts/typecheck.test.mjs`, simulate 24 GiB free with a writable spare slot in scratch. Once Server signals readiness, require another checkout to wait until the compiler exits. Deny the primary lock with `EACCES` and `EPERM` and require failure without starting a compiler. Run `pnpm exec vitest run scripts/typecheck.test.mjs --maxWorkers=2` on Mac. Expect overlap and an unlocked launch respectively.
- [ ] **Change `scripts/typecheck.mjs`.** Drop memory polling and the spare slot. Wait on `~/Library/Caches/waitron-typecheck.lock`. Report denial and exit nonzero for Server. Rerun to green, retaining checks for lock ownership after launcher cancellation, exit codes, memory overrides, UI alongside Server, Shared waiting on UI, the `.other` warning and unlocked fallback, and unchanged non-Mac routing.
- [ ] **Update “Typecheck memory targets” in `docs/developers/ci-and-gates.md`.** Keep `~/Library/Caches/waitron-typecheck.lock.second` at mode `000` so A2320 launchers wait on the primary. Delete it only when no worktree retains the old launcher and none is running. Old launchers can still bypass a denied primary.

## Measurements and decisions

- [ ] Under the primary lock in `apps/server`, run native `tsc --noEmit` one at a time on the same revision with `GOMEMLIMIT=8GiB`. For TypeScript 7.0.2 and 7.1.2 in `mktemp -d` scratch, compare each default with `--checkers` 4, 2 and 1. Record exits, CPU seconds (user plus system) and peak resident MiB from `/usr/bin/time -l` in the guide. Cross-check the watcher’s figures when available. Ignore elapsed time.
- [ ] Require identical clean results and lower peak memory without higher CPU. Choose the lowest qualifying peak per version, breaking ties on CPU. Otherwise retain defaults. For a 7.0.2 winner, first see the missing flag fail in the fixture, then apply it only to Mac Server and verify explicit flags win. Any compiler upgrade gets a separate PR.
- [ ] **Incremental checks stay off.** A1448’s `reproduce-global-error.py` is missing. Require the original or a watcher-cleared equivalent. On 7.1.2 cache a clean Dashboard check, rename `WtModal.heading` in `wt-dialog.ts` and compare two cached checks with plain `tsc --noEmit` (119 errors on 7.0.2). Propose local reuse only if the full check catches the global tag map callers and both cached checks report the same errors. CI keeps full checks.

**Declarations.** Server could read generated `.d.ts` files for dependencies such as Shared and DB, whose manifests point to `src/index.ts`. That could save repeated checking of implementation bodies. Public types still cost work. Building in dependency order, maintaining export paths and refreshing stale files after edits or branch switches could offset savings. No build or savings estimate here.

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
