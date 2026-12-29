# Lane A · A950 · A box installs new versions by itself at night (pieces 1, 2 and 4)

**Approved:** the watcher, 27 December 2026, 00:06 (`~/waitron-campaign/questions.md`), with no new setting. "Allow automatic installation" exists and is on by default (owner, 29 October). Facts come from `~/waitron-campaign/a950-automatic-installation-page.md`, checked again at 17c9c018e0. **Ran** = tried on 27 December. **Read** = read in the code.

**Not here:** piece 3, going back when a new version passes its checks but does not open. Until that is on main, no version is published.

**Later the same day:** piece 3 is in the [go-back plan](2026-12-27-a-a950-go-back.md). It replaces what this plan says about a version that passes its checks but does not open.

**29 December 2026:** a box that shows its failure page no longer waits for open bills or a confirmed backup at night, and it opens the old version again without waiting for "healthy". The box's own copy is checked before the new version is installed. [How it works now](../../../deploy/README.md#rehearsing-an-offered-install).

## Reuse search

`git grep` in the whole repository for `waitron-upgrade`, `install-offered-upgrade`, `upgrade-result`, `lastOfferedUpgrade`, `clock.sync_off`, `compareReleaseVersions` and `waitron-app.service`; then every `*-alert*.ts` in `apps/server/src`.

| Found | Verdict |
| --- | --- |
| `waitron.sh install-offered-upgrade` | **Used as it is.** The service runs it instead of the check |
| `upgrade-restart.sh run`, started by `waitron-app.service` | **Used.** It already finishes or undoes an interrupted upgrade while Docker runs, with no time limit |
| `waitron-upgrade-recovery.service` | **Not usable at once.** It counts as already started, so starting it again does nothing (**Ran**), and it refuses while Docker runs (Read: `host.mjs:421-435`). It stays the power-cut path |
| `/opt/waitron.upgrade-result.json` | **Used** to remember a version that went back. No new file in PR 1 |
| "Last offered upgrade" on Box status, and its email | **Used.** They already say "Reopened version 1.2.2. The offer was for 1.2.3." |
| The bell: `AlertSource`, as in `clock-sync-alert.ts`, with its words in `alert-messages.ts` | **Extended** in PR 2 with one source of the same shape |
| The host request `upgrade.status` | **Extended** in PR 2 by one field |
| `compareReleaseVersions`, `builtRelease` (`packages/shared`) | **Used** in PR 2 to clear the alerts |

## PR 1: The box installs at night, and does not try a failed version again · `feat/a-a950-nightly-install`

**Outcome:** at night a quiet box installs the version we offer, recovers at once if cut off, and does not retry a version that went back.

**First lines of the description:** "The switch *Allow automatic installation* is already on by default, so from this change every box with an untouched switch installs what we offer. No version is published, so nothing installs until the owner signs one."

**How it works**

- **a. Time limit: 60 minutes** (`TimeoutStartSec=60min`).
  - Why: it is the shortest window a person can save (`cli.mjs:79`). An attempt may close Waitron only until 30 minutes before the end (`cli.mjs:310`), so a stuck one is stopped about half an hour after the window at the latest.
  - It is enough: the three images are 397 MB (**Ran**: asked the registry), so a line above about 0.9 Mbit/s fits.
- **Who puts it right:** systemd's `OnFailure=` starts a small new unit, `waitron-upgrade-interrupted.service`. It runs `upgrade-restart.sh interrupted`: take the upgrade lock, look, release it, then restart `waitron-app.service`, which recovers as it does today. It leaves with 0 and restarts nothing if the lock is busy, or if no `attempt.json` says `"mode":"automatic"`. That skips an empty attempt and an upgrade by hand (**Ran**: all four cases, with real `flock`).

| Cut off | What happens (**Ran**, the real `transaction.mjs`, stopped at each point) |
| --- | --- |
| Before Waitron closes, downloads included | Waitron keeps running, and nothing restarts it. The next attempt or machine start removes the empty folder |
| From the first record, written just before the stop, until the checks end | Old version, old data, recorded as "went back" |
| After "finished", while opening | The new version opens, recorded as "upgraded" |

- **Ran**, real unit files with stand-in scripts, systemd 257 in Debian 13:
  - Recovery starts only after every process of the attempt is dead, even one that ignores the polite stop. `ExecStopPost=` starts too early and failed that case, so it is not used.
  - Stopping the service, a forced kill and a restart of Docker lead to recovery. After a restart of Docker the installation starts again straight after recovery, and the remembered version stops the loop. A shutdown does not; the next machine start recovers.
  - If the recovery itself fails, the next half-hour tick tries it again, also outside the window.
- **`Requisite=waitron-app.service` stays.** The upgrade stops containers, never that unit (Read: `host.mjs:28-73`), and automatic mode ends before `waitron.sh:1297` restarts it. A restart of it from outside cuts the upgrade, recovers, and starts it again (**Ran**); the version is then remembered, so there is no loop.
- **A selling venue is not interrupted.** A failed download leaves no attempt, a cut one an empty folder; neither restarts anything (**Ran**). It matters: the run may already have changed the live `.env` (`waitron.sh:475-476`), so `docker compose up` would replace the running container. After "finished", recovery opens the same version again without stopping it (Read).
- **b. A normal night is not a failure.** "Deferred" leaves with status 75 instead of 1 (still 1 when the tool prints no answer), and the unit has `SuccessExitStatus=75`. "None" is 0 already. A closed window skips the run. None of them starts recovery (**Ran**). The window check must never leave with 75, which would let the installation run. It leaves with 1 (**Ran**); a test pins that.
- **c. The half-hour timer.** systemd holds the timer back until a run ends, so no tick happens during one (**Ran**). Later ticks try again.
- **d. Hand-installed boxes: the timer is switched on at the box's first upgrade** (`systemctl enable --now`, one line), which it needs anyway before it can take numbered releases; the first install places no upgrade units. Otherwise their screen shows a switch that does nothing. `build.sh` names the timer too, instead of relying on Debian's first start.
- **e. A failed version.** If the box's result file says that the offered version "went back", it defers with `version-returned`. A missing or unreadable file means no failed version; the worst case is one more attempt.
  - **Counts:** a failed shutdown (a Docker error once the stop is requested included), copy or check, or a cut from the first record on. A failed shutdown writes nothing today (**Ran**) and would repeat at every tick, so the two "app shutdown" errors now record "went back". A power cut counts because the box cannot tell it from a version that hangs.
  - **Does not count:** paused, window over, not quiet or already stopped (also when noticed while closing), no space, download failed, or a failed trial of the database changes. None of these writes "went back" (Read).
  - **Tried again:** a newer version, or a manual install, which never reads the file. It holds one result, so an older failed version offered again gets one more try. `reset` keeps it.
- **A leftover folder without its record** stops a machine start today: with only `attempt.json.tmp` or `candidate-compose.json` in it, recovery fails (**Ran**). So `attempt.json` is deleted last, and a folder with only `attempt.json.tmp` counts as empty.

**Tasks**

- [ ] **1. A version that went back is left alone; "deferred" is 75.** `cli.mjs`, `transaction.mjs`, `host.mjs` and `bootstrap.sh` in `scripts/box/upgrades/`; `deploy/waitron.sh` (`defer_upgrade_offer`, `upgrade_pending`). Tests first. In `cli.test.mjs`: `defers a version that went back on this box`; `offers a newer version after one went back`; `offers again after an upgrade that succeeded`; `an unreadable result blocks nothing`; `check-upgrade-offer still names a version that went back`; `recovers a folder holding only the unfinished record`. In `host.test.mjs`, through the real command: `a failed shutdown is remembered, a busy venue or a stopped app is not`; `a cut while the finished attempt is deleted leaves its record`. Change the four assertions that pin status 1 (`cli.test.mjs`, `waitron-sh.test.mjs`).
- [ ] **2. The service installs and recovers.** `waitron-upgrade.service`, `waitron-upgrade.timer` (its description), the new unit, `upgrade-restart.sh`, `build.sh`, `waitron.sh` (download, install, enable). `waitron.sh` downloads the new unit only when the release's service names it, so an older commit still installs. Tests first: in `restart.test.mjs`, `an interrupted attempt restarts Waitron after releasing the lock` (the recorded calls show the order); `an attempt cut before Waitron closed restarts nothing`; `an upgrade by hand that waits is left alone`; `a busy lock restarts nothing and leaves with 0`; in `waitron-sh.test.mjs`, `fetches and installs the upgrade units and switches the timer on` (replaces "without switching the timer on") and `the window check leaves with 1 while the lock is held`; in `deploy-image-env.test.ts`, `the nightly service installs, counts 75 as normal, and names a recovery unit that both installers place`.
- [ ] **3. Try the finished units in a throw-away Debian container** with systemd: the cases under "Ran" above, output in the PR. No committed test.
- [ ] **4. Every sentence that becomes false (f).**
  - Guide, the sentence "only checks for offers": `apps/server/src/guide/{en,es,ca,ca-ES-valencia,gl}/box-status.md`, section `automatic-upgrades`, and "supervised overnight upgrade" in section `restart`. There is no Basque guide.
  - `deploy/README.md`: 383 (recovery "once at boot"), 603-604, 626-643 and 681. Add: a box with an older `waitron.sh` installs twice, because the old script brings no recovery unit and does not switch the timer on.
  - `docs/operations/release.md`, "Offer a release to a group": "Publish no version before a box can go back when a new version does not open (A950, piece 3)."
  - `docs/backlog/box.md` (53, 92-103, 190), `docs/backlog.md` (103, 909); a dated line in `2026-12-07-f-a950-overnight-activation.md`: its drop-in is no longer needed.

**Checks:** `cli`, `transaction`, `restart`, `host` and `bootstrap` in `scripts/box/upgrades/`, `waitron-sh`, `deploy-image-env`, `english-only`, `guide-content`, `guide-box-word`, one run at a time with `--maxWorkers=2`. Full review: this is the restart path.

**Size** (product lines): the units 14, `upgrade-restart.sh` 8, `build.sh`, `waitron.sh` and `bootstrap.sh` 13, `cli.mjs` 18, the failed shutdown 6, the leftover folder 10: about 70. If it passes 90, the leftover folder moves to PR 2.

```
Land-check:
product: 55-90
tests: 140-200
files:
- deploy/box/waitron-upgrade*
- deploy/box/upgrade-restart.sh
- deploy/box/build.sh
- deploy/waitron.sh
- deploy/README.md
- scripts/box/upgrades/*
- scripts/waitron-sh.test.mjs
- scripts/deploy-image-env.test.ts
- apps/server/src/guide/*/box-status.md
- docs/operations/release.md
- docs/backlog/box.md
- docs/backlog.md
- docs/superpowers/plans/*a950*
- docs/superpowers/plans/2026-11-11-a993-identity-change.md
```

**Not proven:** the whole path on a real box, with a signed offer (piece 6). Whether Docker keeps the finished parts of a download that was cut off; if not, a slower line never finishes, and PR 2 says so after 14 days. A new version that passes but does not open is started again every half hour (piece 3). A cut in the instant before the first record can leave Docker's own restarts off until the next attempt or start.

## PR 2: The bell says when an upgrade failed or has waited 14 days · `feat/a-a950-upgrade-alerts` · needs PR 1

**Outcome:** managers and administrators see at most two alerts: a version went back, or one has waited 14 days, with the reason. (A third came later on 27 December: [plan](2026-12-27-a-a950-not-opened.md).)

**Current design:** the bell and Box status as built. DESIGN.md lists no approved drawing for Box status. No look changes, except that the row "Last offered upgrade" gets the other rows' amber dot while it has an alert (the watcher, 27 December, 02:50). **Pieces used:** the bell's ordinary alert row, and the alert line in the row "Last offered upgrade". Without that row, on a box that never had an automatic upgrade (`box-status-rows.ts:182`), it counts under "other alerts". New pieces: none.

**How it works**

- **Failed:** the result file says "went back" and its version is newer than the running one. It clears when that version or a later one runs. "Waitron could not be upgraded to {toVersion}. This box still runs {runningVersion}. A power cut can also cause this." (The last sentence: the watcher, 27 December.) It names the version really running, not the saved one.
- **Waiting:** nothing today records since when, or why. The installer writes `/opt/waitron.upgrade-waiting.json`, `{installed, version, since, reason}`. It writes `other` when an attempt may start, and a better reason later, so a run cut off at 60 minutes or a failed download leaves its record.
  - **`since`** is the first night this box saw a newer version it did not install. A still newer version does not reset it, or frequent releases would hide a box that never upgrades; a changed `installed` version does. "Nothing offered", or a release we paused, deletes the file.
  - So the check still asks first whether installing is allowed and the venue is quiet, and its answer stands, but it now reads the offer even when the answer is no (`checkUpgradeOffer` in `cli.mjs`).
  - The night's last tick always says "too late". It stops there, before the offer, so it never replaces a real reason.
  - After a version went back, the 14 days count from that failure when it is later than `since` (the watcher, 27 December, 02:50).
  - The alert shows from 14 days on, while the waiting version is newer than the running one and is not the one that failed. "A newer version of Waitron has been waiting for more than 14 days." Then the reason:

| Reason | Sentence |
| --- | --- |
| `busy` | A bill, payment or refund was unfinished or had just finished. |
| `off` (the switch is off, or both hours are cleared) | Automatic installation was off or had no hours. |
| `space` | There was not enough free space on the disk. |
| `checks` | The new version did not pass its checks. |
| `other` | It could not be installed. |

**2026-12-28 (A2569):** one more reason, `cloud`: "The box could not check with Waitron Cloud whether it could be installed."

- `checks` is the trial of the database changes, run while Waitron is open. Today a failure there leaves no email and nothing on Box status (Read: `transaction.mjs:166-191`).
- No sentence says what to do next (lane rule 4).
- **Languages:** six, as `alert-messages.ts` has: English, Spanish, Basque, Galician, Catalan, Valencian.
- **Who:** `system.manage`, which managers hold and administrators too. The existing email stays as it is; no new one.
- **How A2412's PR C uses it:** C adds `upgrade.system_available` and `upgrade.system_waiting` to this source, with its own dates and sentences. It shares the 14 days, the permission and the row, which takes every code starting with `upgrade.`. Nothing is built for C now. **2026-12-29 (A2412):** built as a source of its own in the same file; its alerts open the **Box system** row.

**Tasks**

- [ ] **1. The box writes down what waits.** `cli.mjs`, `transaction.mjs` (the path), `deploy/box/waitron-box.sh`. Tests first, through the commands that really defer: `a busy night records the version, the first night and the reason`; `a second night keeps the first date and changes the reason`; `a newer version keeps the first date`; `the last tick of the night keeps the reason`; `nothing offered removes the record`; `another installed version starts the date again`; `a run cut off during the download leaves the record`; `cleared hours give the reason off`; `an open bill does not hide that a version is offered`; `not enough room and a failed trial record their reasons`; `upgrade.status answers with what waits`.
- [ ] **2. The alerts on the server.** New `apps/server/src/upgrade-alert.ts`; `box-host-client.ts`, `errors.ts`, `boot.ts` (7 lines under its cap). Tests first: `says nothing at 13 days and warns at 14`; `clears when the running version is the offered one or newer`; `a version that went back alerts once, not also as waiting`; `a manager sees it, a waiter does not`; `a malformed answer raises nothing`; one start of the real server with both alerts.
- [ ] **3. The words and the row.** `alert-messages.ts`, `box-status-rows.ts` (without a change they would land on "Disk space"), `scripts/ongoing-alert-codes.test.ts` (add the file), `docs/backlog/box.md`; one sentence in the five guides. Tests first: `both alerts show on the upgrade row`; `without that row they count under other alerts`; every reason in every language. Look at the bell and Box status in Spanish and Galician, both themes, at 390 and 1280.

**Checks:** `cli`, `host`, `waitron-box-sh`, `ongoing-alert-codes`, `staff-catalogues`, `english-only`, `errors-reachable`, `product-file-size`; `upgrade-alert`, `box-host-client`, `boot.alerts`, `guide-content` in `apps/server`; `alerts`, `box-status-rows`, `box-word` in the Dashboard.

**Size,** beside counted work (#6931: 73 for its source, 16 for words; #7215: 83 and 7): the box 48-58, the server 65-80, words and row 50-60. As built after review, in added lines: the box 76, the server 108, words and row 67, so 251 (41 were removed), and 578 of tests. The smallest cut is still the reason `checks`, which would then read "It could not be installed."

```
Land-check:
product: 228-278
tests: 520-636
files:
- scripts/box/upgrades/*
- scripts/waitron-box-sh.test.mjs
- scripts/ongoing-alert-codes.test.ts
- deploy/box/waitron-box.sh
- deploy/README.md
- apps/server/src/upgrade-alert*
- apps/server/src/box-host-client*
- apps/server/src/boot.ts
- apps/server/src/boot.*.test.ts
- apps/server/src/errors.ts
- apps/server/src/guide/*/box-status.md
- apps/dashboard/src/i18n/alert*
- apps/dashboard/src/screens/box-status-rows*
- apps/dashboard/src/screens/box-status-screen*
- docs/backlog/box.md
- docs/backlog.md
- docs/superpowers/plans/*a950*
```

**Not proven:** that a box offline for weeks hears anything. It cannot know that a version waits.

## Questions for the watcher

**Answered by the watcher, 27 December, 00:35: yes to both.** The failed-upgrade alert also covers a power cut.

1. **May a power cut during the upgrade count as a failure?** The box then waits for our next version. Already asked; the plan goes on with yes.
2. **May the 14-day alert also show when a manager switched automatic installation off?** Recommended: yes. Otherwise nobody hears that such a box falls behind.
