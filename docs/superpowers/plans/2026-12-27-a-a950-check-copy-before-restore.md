# Lane A · A950 · Check the saved copy before the live data is removed

**Cleared:** the watcher, 27 December 2026, 13:11 (`~/waitron-campaign/questions.md`): "before
anything live is removed, the copy must hold every file it was recorded with; if not, touch nothing
live and stop with the reason. If the copy's record holds no list today, checking that the databases
the box had are there and open is enough. No new format, no second record." The watcher expected about
15 product and 40 test lines. Stacked on #7515.

**The fault.** `restore()` in `scripts/box/upgrades/transaction.mjs` puts the copy back whatever the
copy holds. `restoreStoppedTree` first removes live entries, so a copy that has lost
`venue/venue.db` ends with no database, and the attempt is recorded as put back.

**The change.** When `marker.copied`, `restore()` checks first, before it stops the box: when a
restore starts again, the stop reads the copy too, and can refuse without naming the file.

- The record lists the folders and files that were copied, so each `copies/<number>` must be there.
- `assertCopyHoldsVenue` in `copy.mjs`: if the copy or the live folder holds `trading.env`, the box was
  set up, and the copy must hold `trading.env`, `venue/venue.db` and `venue/node.db`, none of them
  empty, and both databases must open.
- If not, the restore throws an error that names the file. The check changes nothing live.

SQLite may leave `-shm` and empty `-wal` files in the copy. The watcher accepted that for #7515 (same
section, point 2). Tried on Linux as root: the copy's database and write-ahead file kept their bytes,
and the server's user could read and write what was put back.

**Tests** (`transaction.test.mjs`): `trading.env`, `venue.db`, `node.db` or `copies/1` missing,
`venue.db` empty or all zeros. Each time the live rows and `attempt.json` stay as they were, and the
restore succeeds once the copy is whole, with rows that are only in the write-ahead file. Also a restore
already under way.

**Limits.**

- Any other file lost from the copy is not noticed. That includes a lost `venue.db-wal`: the review
  removed one that held a sale, and the restore went ahead without that sale.
- A database is opened, not read through.
- On a box without `trading.env` in either folder no database is checked. Nothing records whether it
  had one, and an existing test requires the restore to remove a live database that the copy does not hold.
- A box that has `trading.env` but had already lost `venue.db` or `node.db`, or had an empty one, before an
  upgrade by hand is refused too, although its copy lost nothing. Keep remains, unless the upgrade changes
  the producer.
  **29 December 2026:** the copy is now also checked before the new version is put in place. If that
  check fails, Keep is refused, and Restore starts the old version on its untouched data. The attempt
  stays held if that version does not become healthy.
- After a failed check of the new version, an automatic upgrade has no other way on. Nor has an upgrade by
  hand that changes the producer, or whose restore had begun. The box stays closed until the copy is
  repaired. An upgrade by hand whose restore had not begun then also needs Restore run again.

```
Land-check:
product: 15-40
tests: 40-75
files:
- scripts/box/upgrades/copy.mjs
- scripts/box/upgrades/transaction.mjs
- scripts/box/upgrades/transaction.test.mjs
- deploy/README.md
- docs/superpowers/plans/2026-12-27-a-a950-*.md
```
