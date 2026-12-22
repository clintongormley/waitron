# A2249. Let small Mac typechecks run alongside Server

## Reuse search

Searching scripts and docs/developers for `waitron-typecheck` and `runTypecheck` found
`scripts/typecheck.mjs`, its test and “Typecheck memory targets”. All 54 member scripts use
that launcher, including the second country-es project. The hook runs the package scripts.
Reuse the exclusive open and compiler-inherited descriptor for both slots, and the paused
compiler in `scripts/typecheck.test.mjs` to check them. Leave the hook and CI alone.

One combined project would have to preserve distinct compiler settings and country-es’s
second check. Splitting the lock keeps those commands intact.

## Measurements and selection

On 22 December, 178 complete launcher/compiler pairs sampled over 3,652 seconds of normal work
had median wait 22 s and run 4 s. UI waited up to 816 s. The 29 smaller sampled members
accounted for 109 pairs and 5,083 s of summed waits, which overlap. The remaining 19 members
passed in 686 s sequentially, all reporting contention. Below are resident MiB by member
(packages unless prefixed). Samples can miss peaks. Timed maxima include pnpm.

- The original slot keeps these sampled members.
  apps/dashboard 4565, apps/server 8616, apps/till 5367, fiscal-verifactu 3733,
  venue-service 2424, workforce 2196
- The small slot takes these sampled members.
  apps/setup 1141, adjustments 1101, bookings 1394, composition 1529, core 1038,
  credentials 558, dashboard-modules 1989, db 1898, fiscal 574, fiscal-none 603, handover
  566, identity 862, layouts 952, media 1715, menu 1807, migrations 532, module 598,
  node-db 726, orders-sales 1357, payments 1735, payments-stripe 1097, payments-sumup 1090,
  printing 694, provisioning 1852, purchasing 515, reporting 614, staffing 1913, ui 1089,
  workforce-es 974
- The small slot also takes these members measured with `/usr/bin/time -l`.
  apps/customer-menu 297, apps/print-agent 202, bench/sqlite-failover 166, contract 131,
  country 110, country-es 254, country-gb 111, country-packs 151, dashboard-kit 147,
  diagnostics 111, membership 148, print-agent 155, recovery-pack 141, server-kit 152,
  shared 246, store 350, stream 398, sync-enrolment 111, ui-core 314

The two largest readings across slots sum to 10,605 MiB on this 64 GiB Mac. This is
an estimate, not a ceiling. Remeasure before adding a path or after substantial growth.
The hook’s current `...@waitron/shared` selects 45 members, 39 moving. The incident’s
exact selection is unknown.

## One pull request

- [ ] In scripts/typecheck.test.mjs hold Server in one checkout and require UI in another
  to start before release. See it wait first. Verify two small checks serialize, Server
  and unlisted paths keep the original lock, and listed paths exist via workspaceMembers.
- [ ] In scripts/typecheck.mjs resolve both checkout root (replaceable in tests) and cwd
  to real paths. Use a sibling lock on Mac only for the 48 listed small members.
  Keep older Server checkouts on the same lock, 8 GiB soft target and sandbox warning
  and fallback. Exclusion requires lock access. Keep cancellation and error checks.
- [ ] Run `pnpm exec vitest run scripts/typecheck.test.mjs`. Compare base in a disposable
  checkout and branch with other lanes active. Start the same 19 sequential checks under
  a real Server lock each time. Also time the Shared filter on both. Report contention,
  overlap, elapsed times and memory in the PR. Require faster small checks and no overlapping
  lock-holding Server checks. Explain both slots, readings alongside A1645 and sandbox limits
  in “Typecheck memory targets”. Link from the backlog’s A1449 entry.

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
