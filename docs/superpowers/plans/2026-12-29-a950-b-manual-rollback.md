# A950-B · Go back automatically after a failed manual upgrade

## Reuse search

I traced overnight rollback through `deploy/README.md` and `scripts/box/upgrades/`.
Extend `openOrGoBack`. Reuse `changeSinceCopy` in `copy.mjs`, `halt` and `restore` unchanged.

- **Current design** — Only the existing shell output changes. The USB installer drawing in `DESIGN.md` covers a separate screen.
- **Pieces used** — Reuse `deploy/waitron.sh`’s `cmd_checked_install`, `die` and status output.

## Finish line

Checked manual upgrades follow overnight rollback rules, replacing the watcher’s
27 December rule and the manual choice in `docs/backlog/box.md:123` (9 November). Close settled attempts even when the new version stays, so later
upgrades can proceed. Lane A handles retries and delivery. No rollback after a
successful start or use of old software on newer data.

## Changes and tests

Watch each changed test fail, then pass.

- **Host** — In `host.mjs`, `prepareImages` records server and print agent health
  before every upgrade. Save `assertSingleBox`’s `hasVenue` on the attempt, outside `images`. Keep manual mode and check the lock at each opening.
- **Failed final check** — In `transaction.mjs`, restore automatically on configured
  boxes, even if already stopped. Do likewise at restart after interrupted checks.
  Keep requires unfinished setup or a copy that fails validation before restore. In the latter case ask once for confirmation. Keep still refuses producer changes.
  Cover both setup states and recovery in `transaction.test.mjs` around line 263.
- **Passed checks but failed to open** — Stay if already stopped before upgrading.
  A failure page counts as running. For a new failure, restore only when comparisons
  before and after stopping and locking both show no change. In `host.test.mjs`,
  test both starting states, a crash, a sale during shutdown, unreadable data and
  the next install through `applyByHand`.
- **Console** — Replace `say_not_opened` with the actual outcome. Remove “The old
  version cannot be put back”. In `scripts/waitron-sh.test.mjs` at line 1048 check
  both failures exit without announcing readiness. Say the old version was put
  back without claiming it runs. For a retained version name the failed part
  only when known. A pending attempt says the upgrade is unfinished. Check
  that wording in the shell, CLI and restart tests. Update the listed guidance.

Watcher clearance, 29 December 16:22 in lane H’s questions.md, also covers the Keep exception above.
Ask the service to recover an interrupted manual attempt. Record a rollback between numbered
versions so the overnight offer skips that release and still accepts another.

Adapt the manual and power-cut rehearsals without adding tests of the rehearsal itself. Once lane A frees the emulator, repeat
`upgrade-goes-back` with manual install for run 2. Kill the new server before it becomes
healthy. Require the old version running with identical sales and fiscal records.
The watcher extended the size range at 17:08 for review fixes only.
Two independent Claude reviews cover restart and data protection. The owner lands B.

```
Land-check:
product: 30-110
tests: 110-240
files:
- scripts/box/upgrades/host*.mjs
- scripts/box/upgrades/transaction*.mjs
- scripts/box/upgrades/cli.mjs
- scripts/box/upgrades/cli.test.mjs
- scripts/box/upgrades/restart.test.mjs
- deploy/box/upgrade-restart.sh
- deploy/waitron.sh
- scripts/waitron-sh.test.mjs
- bench/box-installer/upgrade.mjs
- bench/box-installer/run.mjs
- bench/box-installer/README.md
- scripts/box/upgrade-rehearsal.test.mjs
- apps/server/src/guide/*/box-status.md
- deploy/README.md
- docs/backlog/box.md
- docs/operations/release.md
- .claude/rules/data.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-27-a-a950-go-back.md
- docs/superpowers/plans/2026-12-29-a950-b-manual-rollback.md
```
