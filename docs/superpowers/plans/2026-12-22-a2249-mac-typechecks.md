# A2249. Let other Mac typechecks run alongside Server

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

- Server keeps the original slot. The others share a second slot. Largest samples in MiB:
  apps/dashboard 4565, apps/server 8616, apps/till 5367, fiscal-verifactu 3733,
  venue-service 2424, workforce 2196
- Other sampled members in the second slot:
  apps/setup 1141, adjustments 1101, bookings 1394, composition 1529, core 1038,
  credentials 558, dashboard-modules 1989, db 1898, fiscal 574, fiscal-none 603, handover
  566, identity 862, layouts 952, media 1715, menu 1807, migrations 532, module 598,
  node-db 726, orders-sales 1357, payments 1735, payments-stripe 1097, payments-sumup 1090,
  printing 694, provisioning 1852, purchasing 515, reporting 614, staffing 1913, ui 1089,
  workforce-es 974
- The second slot also takes these members measured with `/usr/bin/time -l`.
  apps/customer-menu 297, apps/print-agent 202, bench/sqlite-failover 166, contract 131,
  country 110, country-es 254, country-gb 111, country-packs 151, dashboard-kit 147,
  diagnostics 111, membership 148, print-agent 155, recovery-pack 141, server-kit 152,
  shared 246, store 350, stream 398, sync-enrolment 111, ui-core 314

Server and Till together give an estimated 13,983 MiB (13.7 GiB) on this 64 GiB Mac.
Samples are not ceilings. The hook’s current `...@waitron/shared` selects 45 members.
The incident’s exact selection is unknown.

## One pull request

- [ ] In scripts/typecheck.test.mjs hold Server in one checkout and require UI in another
  to start before release. See it wait first. Verify two Server checks wait for each other,
  as do two other packages. Check apps/server still declares @waitron/server.
- [ ] In scripts/typecheck.mjs read the current package name on macOS. Keep @waitron/server
  on the original lock across checkouts. Give all other packages one sibling lock.
  Keep the 8 GiB soft target, cancellation handling and sandbox warning and fallback.
  Exclusion requires lock access.
- [ ] Run `pnpm exec vitest run scripts/typecheck.test.mjs`. Compare the 45-package Shared
  selection on the base and branch, each with another checkout checking Server during
  normal lane activity. Report contention, overlap, elapsed times and peak memory in the PR.
  Look for faster completion and no overlap between lock-holding Server checks. Explain
  both slots, readings alongside A1645 and sandbox limits in “Typecheck memory targets”.
  Link from the backlog’s A1449 entry.

Expect about 10 launcher lines and 45 test lines, at most 150 combined.

Land-check:
product: 4-30
tests: 25-70
files:
- docs/superpowers/plans/2026-11-28-a1645-mac-typecheck-limit.md
- scripts/typecheck.mjs
- scripts/typecheck.test.mjs
- docs/developers/ci-and-gates.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-22-a2249-mac-typechecks.md
