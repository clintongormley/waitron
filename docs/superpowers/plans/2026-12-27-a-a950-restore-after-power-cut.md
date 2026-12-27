# Lane A · A950 · Putting the old version back survives a power cut

**Cleared:** the watcher, 27 December 2026, 11:49: "Keep it to that phase only: at every other start the check still reads the live folder, with a test that a box with a partner is still refused in both phases."

**Outcome:** if the power goes while a box puts its old version and data back, the next start finishes the job.

## Reuse search

| Found | Verdict |
| --- | --- |
| `restore()` in `transaction.mjs`: starts again from the saved copy, which it never changes | **Used as it is** |
| `assertSingleBox()` in `host.mjs`: refuses a box with a partner | **Used as it is**, pointed at another folder |
| `night()` in `host.test.mjs`: a box with real databases and a stand-in for Docker | **Used** for the new tests |

## What happened, and why

In an emulated box the power was cut while the saved copy was being put back. At each start after that, `waitron-upgrade-recovery.service` ended with "paired upgrades are not available", so Docker never started. The data was safe in the copy.

Before it touches anything, recovery checks that the box has no partner. It read this from the live folder, which was half put back. The databases go back before `trading.env`, which holds the box's own id. Without that id, the one box in the list of machines looks like another box. A half-written `venue.db` stops the same check with "database disk image is malformed".

The check has read the live folder since recovery was written (`31b6b59c32`, 12 November 2026). #7484 (`63b8071770`) did not change the check, but it lets a box go back by itself in one more case, so the dangerous moment comes up more often.

## Cure

While an attempt is recorded as `restoring` and has a copy, the check reads the copy (`copies/0`). The locks stay on the live folder. A copy that names a partner is still refused. In every other phase the check reads the live folder as before: it was the live folder that passed the check before `restoring` was recorded.

## Tests

- `goes back exactly after a power cut at any step of putting back`: runs a real return, notes the files after each removal, each half-written file and each whole file, then recovers from every one of those states, with the files written in either order. Old code: 7 of 27 states fail in each order, 13 of the 14 with the message above. With the cure, none.
- `recovery in phase … refuses a partner named only in the …`: in `restoring` a partner named only in the copy, in `candidate` one named only in the live folder. The second case fails if the check reads the copy in every phase (tried by hand).
- Tried by hand and not kept, because they passed before the cure too and are slow: cuts in the phases `copying`, `candidate` and `committed` (146 states in each order). Also tried by hand: an upgrade by hand, with `restore` run directly or after the start-up recovery.

The test is about 120 lines, over the 60 asked for, because it has to observe every step instead of one picked by hand.

## Not covered

- Nothing here ran on a box or in the emulator. Docker is a stand-in, and the copying program is the Mac's `cp`.
- A file is tried half written at one point only, and files in two orders, not in every order.
- If the recovery program is killed without a restart of the machine, just while `compose.yml` is being replaced, Docker cannot read that file. The next machine start puts it back before Docker runs (read in the code, not tried).

```
Land-check:
product: 3-15
tests: 30-130
files:
- scripts/box/upgrades/host.mjs
- scripts/box/upgrades/host.test.mjs
- docs/superpowers/plans/2026-12-27-a-a950-*.md
```
