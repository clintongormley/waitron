# A2249. Let small Mac typechecks run alongside Server

## Reuse search

Searching scripts and docs/developers for `waitron-typecheck` and `runTypecheck` found
`scripts/typecheck.mjs`, its test and “Typecheck memory targets”. All 54 member scripts use
that launcher, including the second country-es project. The hook runs the package scripts.
Reuse the exclusive open and compiler-inherited descriptor for both slots, and the paused
compiler in `scripts/typecheck.test.mjs` to check them. Leave the hook and CI alone.

## One pull request

On 22 December, 178 complete launcher/compiler pairs sampled over 3,652 seconds of normal work
had median wait 22 s and run 4 s. Sampling can miss peaks and short runs. Of 35 members seen,
those below 2 GiB accounted for 109 pairs and 5,083 s of overlapping waits. Server reached
8,616 MiB. The other 19 passed sequentially in 686 s including waits, each below 400 MiB
by `/usr/bin/time -l` on its pnpm command. These observations guide selection, not hard limits.

- [ ] In the launcher test, hold Server in one checkout and show UI in another starts before
  release. First see it wait on the old slot. Check a second small package waits behind UI
  and another Server waits on the original file. Keep cancellation and error checks.
- [ ] In the Mac launcher select a sibling lock only for an explicit list of measured workspace
  paths under 2 GiB, relative to the launcher checkout. Keep Server, dashboard, till,
  fiscal-verifactu, venue-service, workforce and unknowns on the original lock, shared with
  older checkouts. Keep the 8 GiB soft target, arguments, exit codes and sandbox warning
  and fallback. Exclusion depends on lock access. No caching or changes to package selection.
- [ ] Run `pnpm exec vitest run scripts/typecheck.test.mjs`. Repeat the same 19 commands in
  order on the branch with other lanes running. Report both timings, competing checks and
  memory in the PR alongside the per-member readings. Require faster completion with real
  contention and verify no two lock-holding Server checks overlap. Update “Typecheck memory
  targets” and link it from the A1449 hook entry in the backlog.

Expect about 60 launcher lines and 45 test lines, at most 150 combined.

Land-check:
product: 10-75
tests: 10-75
files:
- scripts/typecheck.mjs
- scripts/typecheck.test.mjs
- docs/developers/ci-and-gates.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-22-a2249-mac-typechecks.md
