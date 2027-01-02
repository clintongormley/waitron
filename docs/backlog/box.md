# The box: backups, upgrades and recovery — detail

The open entries are listed in [the backlog](../backlog.md), under "The box: backups, upgrades and recovery". This file holds
their full text.

## The box the customer buys probably doubles as a till, so the image ships a screen and a browser

(owner, 2026-09-29: "we probably want the server the customer buys to also serve as a till, which
means that we need to ship Debian with a UI and chromium"). [B3 §9](../superpowers/specs/2026-10-21-b3-usb-installer-design.md)
calls for a full-screen browser on each box. The service and Chromium policy in
`deploy/box/waitron-screen.*` use labwc. The Debian guest trial exposed the address bar
under Cage with Ctrl+N (A2481, 27 December 2026). Before setup, the launcher opens
`/box-screen` with the address and a code to scan from a phone. The page starts in Spanish. You can switch languages with the arrow keys or by selecting a language above the address. A saved setup claim
can keep the screen on “This box is being set up” after the phone closes the page.
The image still needs the service installed and enabled and the choice of Dashboard
or till. Till mode needs to keep the device proof across restarts. An empty profile
would lose the pairing. Include `swayidle` when installing the service. The browser starts with an
empty profile. When the box’s certificate authority changes, the launcher checks
that the new authority verifies the local HTTPS page before restarting the browser.
This also works without input. Otherwise an untouched screen stays open.
After you use the screen, ten minutes
without input restart the browser if the box confirms it is serving. If the box does
not answer, the screen stays open until another period of inactivity after input
or a restart. On an old box showing the new Dashboard after
a switch, normal sign-in expiry applies until the next start. The box offers password
and passkey sign-in. Google sign-in stays on personal devices.
When enabling the screen, update Going live and Servers in all five guide languages
together. Show the code and number address only once the code uses this box’s number.
Before enabling it, check touch-only return from Dashboard links, including email approval
and printing the recovery pack. In the Debian guest both hid the Dashboard until Ctrl+W.
Check the guide on the first physical display too. The guest showed the Dashboard again
after Close while the emulator still showed the guide.

- **The four traps spec §5 lists, each established on the first real build:** the "restore pages?"
  bubble after a power cut, Chromium's own certificate store (the box's root certificate is installed
  there separately), screen blanking and sleep, and the BIOS set to power on when mains returns.
- **The box is specified for both jobs** — server, database and browser — which spec §5 and §6 already
  say; spec §6's memory figure for a page-only machine is reasoning, not a measurement.
- **Open:** whether the box's own screen enrols as a till like any other device or is treated
  differently because it is local, and what address it opens the till at.
- **Related:** the print-agent's AppArmor policy (A129, #862) was chosen on the owner's "we'll be
  shipping with our own OS"; see the [box release step](../operations/release.md#keep-the-sources-for-a-box-release)
  for operating system notices alongside the container image’s `/app/third-party/`.

## a local maintenance account on each box

The 2026-09-11 discussion record
proposed a password printed on a sealed card
([box maintenance and remote support](../superpowers/specs/2026-09-11-box-maintenance-and-remote-support.md),
not an approved spec); B3's revision (2026-10-21) replaces the card for a stick-installed box with a
one-time password an admin opens from the dashboard, used only at the box's own console (B3 design
§11). Its remote-support half is tracked in Cloud and not approved.

## A1016. Keep every box current and backed up

**Owner, 2026-10-22:** "Another super important part of the story especially for on prem is
automated backups. We need to make it incredibly easy for users to upgrade, hopefully even
automatically, and to give them good reasons not to fall too far behind, so that we don't end up
supporting ancient buggy versions."

Three parts:

- **Upgrading takes no effort.** The shorter A950 plan below is approved (owner, 2026-11-09 22:04).
  The checked manual path includes an online trial. A box on a numbered release installs offered versions
  by itself at night, on by default, with an editable 03:00–05:00 local window.
- **Reasons not to fall behind.** Nothing defines how far behind a box may be. To decide: how many
  versions or months back are still supported; what a box beyond that is told, and where (the
  dashboard, the till, an email); and what it loses: Cloud services, new features, help with
  problems. Whatever is decided, a box that falls behind must keep trading, because nothing
  external may block a sale (CLAUDE.md §5).
- **Backups need no setup.** Today the tour's step 13, "Backups: a copy off the box", ticks and
  never blocks (`docs/backlog/setup.md`), so a venue can trade with no copy anywhere but the box.
  To decide: whether a copy off the box is set up by default (Waitron Cloud's backups as the
  one-step choice, a bucket of the owner's as the other), and how loudly a box with no copy, or a
  stale one, says so.

## A2412. Security fixes for the box's own system

**Owner, 2026-12-25:** "we don't just need to upgrade Waitron itself, but also the Debian
installation to keep up with security updates."

- **Update Debian and Docker on a second copy of the system**, so that a bad update can go back to the old one.
  Built: the disk has room for two systems, and starts through Debian's signed files;
  the box updates the second system, tries it once and returns to the old one if a check fails.
  On the main box a manager starts it on Box status. On
  2026-12-29 the emulator showed an update that is kept, from `a` to `b` and from `b` to a new `a`,
  one asked for through the box's socket as the server does it, and the return to the old system:
  when Waitron did not start, when the copy's key, disk entry or kernel was broken, and after a
  power cut. The box's time limits were three times longer there,
  because the emulator is slow. On 2026-12-30 it also showed the way back from a newer Docker
  (29.9.3 to 29.10.2): the old one ran the same containers again, after an update that was kept and
  after a power cut during the trial. Open, in the
  [plan](../superpowers/plans/2026-12-26-a-a2412-one-command-update.md): an update on a disk
  that is not locked was never run in the emulator; and one update on a real box, with its real time
  limits and the plug pulled twice, is needed before the first restaurant (on the list for the
  [next session at the real box](printers.md#bundle-one-session-at-the-real-box-printers-paper-tax-qr-the-drawer)),
  which also needs the installer for real machines (B3-REAL).
- **Before the first restaurant with two boxes** (watcher, 2026-12-30):
  **install a new Waitron version on two boxes** (A950, step 6). The day a box's system updates to
  comes inside a Waitron version.
  [Plan](../superpowers/plans/2026-12-30-a-a950-two-boxes.md), in six parts. The first three are
  built: a newer spare can take over from an older main box, the two boxes can tell each other how
  an upgrade stands, and a spare installs the version its main box names. The fourth
  is built too: at night the main box installs a version once its spare runs it, and goes back by
  itself if the new version waits for a silent spare; by hand, each box can be upgraded; and a main box
  that has waited ten minutes for its spare emails the managers through the restaurant's own mail
  server. A main box installs a build without a release number by hand only while its spare is silent.
  The sixth is built: the main box says when a version did not work on its spare, and the join page says
  when the new box has an older version than the main box, if the new box's own Waitron already has
  this change. The rehearsal, the fifth, ran on 31 December with two boxes as programs on one Mac, both built from the
  same code, the newer one with a made-up change to the data. Its five cases passed: no sale the main box had sent was
  missing on the spare, and the main box went back by itself when the new version could not reach the spare. Two real
  boxes have not been tried: the run could not show the host's restart, its disk, or the installer closing and opening
  Waitron.
- **Update the main box's system by itself at night too**, in the hours and with the switch that automatic
  upgrades already have. A spare already does, between 03:00 and 05:00
  ([plan](../superpowers/plans/2026-12-30-a-a2412-spare.md)); no two real boxes have been tried.
  The spare does so also with automatic upgrades off (watcher, 2026-12-31; not an owner decision). Open: after a
  spare's update went back, the warning stays until its next Waitron version, with nothing to press.

## A2511. A box without a security chip

**Owner, 2026-12-27:** a computer without a security chip may still become a box, once the person has
read that anybody who steals its disk can read everything on it.
[Plan](../superpowers/plans/2026-12-27-a2511-disk-not-locked.md).

- **Built:** the code that starts a disk that is not locked, and adds, changes and retires its
  master key. The installer writes a mark in the disk's header and the option
  `rd.waitron.not-locked` on the kernel command line; only the rehearsal can choose that so far. A
  disk with neither starts as before.
- **Rehearsed:** on 28 December `installed-not-locked` passed on an emulated PC without a chip: it
  installed, then started twice by itself, up to setup, and the disk's header was the same after
  those starts. The image was main of that afternoon plus #7654 and #7663, neither merged when it was
  built, and the rehearsal scripts of #7554. No real computer has been tried.
- **Built:** Box status warns that anyone who steals a disk marked as not locked can read it.
- **Built, not connected:** the installer's page that asks, and the installer's decisions that wait for
  the answer before anything is downloaded or erased. Nothing opens the page yet.
- **Open:** connecting that page to the installer, the phone and the writer. A restaurant also needs
  the installer for real machines (B3-REAL).

<a id="automatic-upgrades-that-can-be-undone-until-the-first-order"></a>

## Automatic upgrades with rollback until a clean, running restart

**2026-12-29:** The [manual rollback plan](../superpowers/plans/2026-12-29-a950-b-manual-rollback.md) supersedes the November Restore and Keep rules below for configured boxes.

**2026-11-09:** A950 is go-live work again. The [two-group plan](../superpowers/plans/2026-11-09-a950-shorter-upgrades.md) is approved (owner, 22:04); Lane F builds its first group after A739 and A840/A842/A848. The owner chose steps 2/3/4/8 first, with no other-project dependency: copy/restore, readiness and a real sale on a disposable copy, online trial migration (A799), and safe manual install-fix-now from current data. Later: signed releases (A940/B3), timer/window, status/email, then pairs needing a new A947 upgrade-hold decision. No btrfs requirement. First-group host status/logs do not promise email; the owner accepts no email when neither version starts. Any copy-sale refusal fails readiness. Manual failure offers restore/keep (**2026-11-24:** the copy is told its time is synchronised, and an upgrade that changes the producer offers only restore: A993); automatic failure restores by itself. Cloud hold, password-checked manual go-back, proof-of-close and backup-stream handoff are after-first-venue work. Full venue upgrade qualification remains UNVERIFIED / NOT RUN.

**14 November update:** the manual path includes an online migration trial before stopping a running app. A failed trial aborts before downtime; a pass still requires the stopped checks and mandatory sale. An already-stopped app uses those final checks directly. The manual command now connects the stopped-tree controller, readiness/copy-sale checks and retained host runtime to the installed oneshot boot gate and recovery before Docker, with Docker retaining ordinary restart policies; its host-console choices are Restore and Keep. Later work still includes automatic windows, status/email, signed release activation and pairs. The current-build synthetic Linux rehearsal is separate from historical releases and physical-box qualification. The whole shell `install` entry on an existing box remains runtime-unqualified: driver fetch/bootstrap, unit and Docker drop-in installation on non-recipe boxes, host refresh and candidate download/build/pull; see [checked manual upgrades](../../deploy/README.md#checked-manual-upgrades).

**19 November update.** The box's release-list code can verify a signed offer and select a newer
release from the first group that matches. The default applies only if no group matches. The
selector can refuse a replay after a later offer or pause. The
[release workflow](../operations/release.md#offer-a-release-to-a-group) publishes the signed file
and checks the exact bytes on GitHub. You can [check a numbered box's signed offer](../../deploy/README.md#checking-the-signed-upgrade-offer)
from its retained installer. It keeps the most recent verified offer, including a pause, on the
host outside the rollback copy. Losing that file loses its replay history. The first
real publication remains open in the
[staged-offer plan](../superpowers/plans/2026-11-19-a950-staged-offers.md).

**21 November update.** You can run a [supervised offered install](../../deploy/README.md#rehearsing-an-offered-install)
on a numbered standalone box in the quiet window. Before the first offer to a
restaurant, rehearse the installed command and measure the 04:30 cutoff on the physical box. The
new release’s stopped-data check reads the old release’s database. Keep that read working if any
of the trading columns change, or offered installs will defer.
Box status shows the latest offered upgrade or rollback once the box reopens. The baseline
release needs this read before the first offer, so it can show a rollback after it
reopens.

**1 December update.** The [two-commit rehearsal](../superpowers/plans/2026-12-01-a950-branch-prerelease-rehearsal.md#1-december-2026-two-commit-rehearsal)
used the installed command to build and check a candidate on a standalone Debian preproduction
virtual box. A signed numbered release-to-release upgrade and physical-box qualification remain open.

**27 December.** A box goes back by itself when a version installed at night does not open and nothing was
written since ([plan](../superpowers/plans/2026-12-27-a-a950-go-back.md) and
[what a start writes by itself](../superpowers/plans/2026-12-27-a-a950-go-back-writes.md);
[when it stays](../../deploy/README.md#rehearsing-an-offered-install)). The rehearsal `upgrade-goes-back` passed in
the emulator that day, and so did `upgrade-power-cut`. With a backup bucket only the going back was tried, not
the power cut while the new version opens. The going back with a bucket passed once more on `main` with the
check of the saved copy ([#7532](https://github.com/clintongormley/waitron/pull/7532)). Four later runs of it
failed before the going back: twice the copy to the bucket never started, once the old server did not close in
time, and once the tool container's `/run` folder was full. On 28 December it passed with a bucket, on `main` with a
slow copy program asked again ([#7649](https://github.com/clintongormley/waitron/pull/7649)) and a longer time
to close ([#7663](https://github.com/clintongormley/waitron/pull/7663)). The runs without a bucket, among them
the power cut while the new version opens, and `upgrade-power-cut` were last made on 27 December, before those
two changes and before the check of the saved copy. Still open: those runs again; a second version that is a different build; and the whole path on a
real box with a signed offer. Before the next run, tighten two checks in `bench/box-installer/upgrade.mjs`:
`noAttempt` passes when `find` cannot read the folder (it could read it on 28 December; the same line stands twice more in that file), and `copy_off` reads
the whole log when `docker inspect` fails.

**Historical design summary, 2026-10-29; retained receipts, superseded delivery requirements.**
The approved design (27 October 2026, replaced on 9 November) follows the
owner's 28 October answer: rollback closes automatically only after a successful restart of
the new version, a confirmed clean database upgrade and confirmation that the system is running
and answering. This supersedes the earlier “until the first order” title and sequence, including
older summaries elsewhere in this file. Automatic rollback remains required before go-live
(owner, 2026-10-21). “Rolling back is not a fix.”

The host keeps business writes and external effects suppressed during validation, durably records
closure after fresh successful checks, then releases normal requests and duties. No first order,
first real change, scheduled action or acceptance button closes rollback. A healthy checked version
does not wait overnight for staff. Sign-in, clock-ins, PIN changes, refunds, filing and qualified
backup publication are no longer held by the updater after closure. A later failure preserves
current state and needs repair; the saved old state is never offered after closure.

Approved clean-database requirements cover the actual packaged enabled migration sets and dependencies,
no incomplete/ahead sets, database integrity, foreign keys, full protection definitions and
identity/fiscal/workforce/history/allocation preservation. Running checks require fresh local
TLS/listener and representative passive menu/config/history responses bound to the same candidate,
boot and attempt. Health/setup/recovery 200 or a started process alone is insufficient. No venue
test sale or forced staff login is required. These are **UNVERIFIED acceptance requirements**.
The 29 October owner approval sets automatic-on with an editable **03:00–05:00 local**
default for every venue. No initial administrator selection is needed. Both fields remain
required as a valid pair when configured; clearing both explicitly saves an unset window,
which blocks automatic and manual application without affecting downloads or sales. Defaults
never overwrite that saved choice. Pause keeps the saved hours. The end is the latest reopening boundary.
Verified downloads and ordinary sales continue while application waits. Wait for actual close/report and archive completion for that day’s close
episode on the actual primary, then all quiet checks and the full trial plus rollback budgets.
Late/failed/missing/unknown work defers application without cancelling it or gating sales.

The designed timeline distinguishes the configured business-day start and dated labels, reports
on close with no fixed scheduled time, selected backup schedule, actual next due and completed
status, update window and reopening boundary. Source-only inspection at
`288213aef2b66189480c341954dc7dfaea256fdd` supplements the unchanged historical inventory in
the design: backup `auto` uses the business-day boundary +30 minutes + stable 0–10 minute jitter;
it does not prove close/report completion. The inspected daily-report read is on demand and the
frozen-close function has no production app caller in that inspection. No rollover report
scheduler is assumed or proposed. The design cites source lines and the caller search.

Approved contracts require qualified day/node/term/settings/data-bound completion receipts and a
final admission fence, on-demand close/report completion where no job is scheduled, and deferral
when required reporting or backups are disabled/unavailable. A local snapshot or standby’s
disabled archive duty cannot stand in for the primary’s completed archive. Cross-midnight/DST,
clock/cutover edits and stale-day evidence have explicit deferral rules. Automatic-on, bounded
attempts/quarantine, spare-first and these receipt/policy choices have whole-design approval.

The design retains B3's five encrypted subvolumes, complete stopped-state inventory, old images
by immutable digest plus container references, logs/host evidence outside rollback and the
monotonic start-again overlay (2026-10-29, A1206: the start-again note it builds on is retired;
re-plan the overlay before building). Closure/rollback races and lost completion answers use a durable
host journal; uncertain evidence stops admission rather than guessing. RESTORED retires that
attempt's restore permission before old service reopens. Normal work needs no per-operation
updater roundtrip. Bucket/spare publication stays frozen during validation, with qualified
handoff after closure. The spare closes its own boundary before following newer primary data;
the primary keeps selling while it validates. Mixed-version contracts and A947 membership remain
gates. External outages do not block successful local closure or ordinary sales.

App updates remain separate from B3 host/TPM updates. Before freezing sales, A950 uses the signed
manifest and A1049’s [version check](../../deploy/README.md#checking-the-signed-upgrade-offer).
This replaces the separate hold by digest in `scripts/box/upgrades/discovery.mjs`
(`deps.hold.check`). Cloud stays off the sale path. Non-B3 disks need a separately qualified
whole-state copy adapter. Failure reporting stays local with existing authorised
notifications; A9/Cloud reporting and A1016 backup/support choices remain separate.

The source inventory is explicitly historical READ evidence at
`9d5853c310e691ed558d80a8a12d0dbddccab2e7`, not today's runtime. Later source changes prove no
A950 behaviour. That historical inventory qualified no A950 Linux, VM, TPM, btrfs, bucket or two-box runtime;
B3 hardware/trust holds remain gates (A799 is folded into A950's new plan, owner 2026-11-09).
The mockup brief and EN/ES copy (removed from the repository on 2026-11-02) retained the existing
validation/restoration/completion views and added eight rendered and visually inspected window-settings
views. The sliced implementation plan of 29 October
has owner approval (option A). Cuts 1–2 add isolated settings, dated-window, bounded-discovery, attempt-journal and startup-decision libraries. After cancellation, discovery waits for one immediate callback and one timer callback before deciding whether to retry; unfinished work keeps the discovery slot. Its fake-clock cancellation and cooperative-deadline tests wait for each attempt and deadline to be armed before advancing time; native cancellation cleanup runs between advances. The cancellation test polls with a zero interval and checks that synchronisation leaves its fake clock unchanged. The cooperative cases also cover an adapter admitted on the next event-loop turn. Both fixture groups abort and await their discovery in `finally`; forced-assertion controls leave the following discovery able to run. The separate uncooperative-timeout fixture still needs `finally` cleanup that settles its deliberately non-cancelling adapter after a failed assertion. The journal retains one attempt’s immutable hash-linked records and terminal facts behind an injected fixed-root, exclusive-turn, no-follow IO contract. A publication marker keeps failed flushes/read-back under inspection. Startup decisions cover design §6 and require further checks or recorded transitions; they issue no trading permit. The verifier, hold and journal IO boundaries have no production adapters, and no installed updater or timer calls them. B3 must qualify actual root/disk/mount identity, caller authentication, exclusion, IO and power-loss durability. Later controller work must preserve terminal evidence when allocating another attempt namespace, resolve interrupted publication through authoritative evidence, and rebind fresh terminal startup checks before issuing any new-boot release. Floor/publication/input digest references still need their real immutable documents from cuts 3/5. An intact incomplete freeze must be durably abandoned before the old service reopens; elapsed restore budgets now lead to inspection. JournalIo reserves `.turn` inside its namespace: a future production adapter must use that name or keep its lock outside the namespace. Remaining work includes the production close/report receipt
producer, archive completion integration, account-free Cloud hold contract, B3 host/image/trust
qualification, and released A947 stream/spare/membership interfaces in that historical route.
For the next build, follow the new plan above rather than those superseded dependencies. Reuse settings/window policy after removing retired clock-digest inputs; keep old discovery/journal/admission and A799 download helpers unwired instead of fabricating their inputs. A799 has no separate delivery. Offer it to a restaurant only after the new route's applicable real checks pass on the exact releases and platform.
The historical route described here remains **UNVERIFIED / NOT RUN**. Follow the current manual-path rehearsal linked above for its separate synthetic Linux checks.

The checked manual path retains a stopped copy, requires a successful disposable-copy sale with the copy told its time is synchronised, and on a configured box automatically restores a failed final check. As of 29 December, a manual upgrade also goes back if the new version fails to open and the [comparison allows it](../../deploy/README.md#checked-manual-upgrades). Keep requires unfinished setup or an unusable copy and refuses a producer change. The release job signs and attaches the release file. The retained installer checks it before downloading a numbered release. A checked numbered upgrade refreshes the keys and verifier. The [offer publisher](../operations/release.md#offer-a-release-to-a-group) signs and reads back the staged offer. A prerelease such as `1.3.0-rc.1` has its own declaration and can be published for checked manual installation. Older lines have [release tooling for maintenance branches](../operations/release.md#cut-a-release-on-an-older-line). Automatic offers take stable releases. You can [check the signed offer](../../deploy/README.md#checking-the-signed-upgrade-offer) on a numbered box. The overnight timer applies an offer during the quiet window and rolls back a failed candidate, also one that does not open ([exceptions](../../deploy/README.md#rehearsing-an-offered-install)). Box status shows the latest completed offered install or rollback. Administrators can save, pause or clear the installation window in Box status. The [preproduction rehearsal](../superpowers/plans/2026-12-01-a950-branch-prerelease-rehearsal.md#1-december-2026-two-commit-rehearsal) exercised checked install and Restore between commit builds. A signed numbered release-to-release upgrade on a physical box, the first signed publication and live offer, and a trial of two real boxes are still open. Two-box venues still cannot change software producer (A993), which is built for single boxes first (owner, 2026-11-22). The password-checked go-back must refuse an upgrade that changed the software producer once its new fiscal installation has opened (A993 plan, decision 2): the old version would write that installation's first record under the old producer. Before the first offer to a restaurant, measure the timer, download and trial and use the measured preparation time to set the minimum window. After the first venue come the password-checked go-back, proof-of-close and backup-stream handoff. Historical release migrations still need qualification. The [two-group plan](../superpowers/plans/2026-11-09-a950-shorter-upgrades.md) records the owner's 9 November decision; the [area detail](#automatic-upgrades-that-can-be-undone-until-the-first-order) retains earlier designs, decisions and library limits.

**Open (A2301, 2026-12-23):** an upgrade is refused while a change of the business-day start is saved but
not yet in force: its trial sale stops with `hours.clock_change_conflict`, because no round-the-clock
week can be saved then. It works once the change has taken effect.

## Can the version before still read the data

**Decide before the first real venue.** An older version refuses data that a newer one has changed, so
once something is written after such an upgrade the box can only go forward. The files that change the
data were touched on 27 of the 30 days before 29 December 2026. Decide whether every release must
leave the data readable by the release before it, for instance by adding in one release and removing
only in a later one.

## Resetting a box without a terminal

- The owner asked on 2026-10-02 for a reset on the dashboard and probably on the recovery page.
  People with Manage boxes can reset a standalone Demo or Preparation box from its own dashboard.
  After a failed start, anyone who can reach the standalone box’s HTTPS recovery page can
  confirm a reset there without signing in if the box can verify its eligibility. It keeps its
  certificate. Production boxes cannot use this reset.
- Open: cover boxes that joined another box and the separate production USB erase, including
  the warning when the disk is locked (owner decision, 2026-12-20).


## `resolveSafeEntryPath` (`apps/server/src/state-secrets.ts`) is unchanged, and nothing chmods the staging folder

- `resolveSafeEntryPath` (`apps/server/src/state-secrets.ts`) is unchanged,
  and nothing chmods the staging folder that the archive restore's two entries outside `secrets/`
  (`manifest.json` and `db.dump`) are checked against; it receives nothing and keeps an existing
  folder's mode. Still open, not fixed, by the owner's choice: `unpackStateFiles`'s walk and file
  write go by path, so a folder inside the destination swapped for a symlink during the unpack is
  followed. The A41 run-it review reproduced an outside folder being set to 0700 and receiving the
  secret that way. It needs someone able to write inside the destination. `tightenTlsDir`
  (`box-secrets.ts`, A52) leaves a linked `tls/` and the folder it points to as found, by the
  owner's choice, and a link swapped in for the state folder or a folder above it is followed; a
  folder its owner cannot read is changed by path after an `lstat`, and a link swapped in between
  the two would be followed. The restore itself (`stageSecrets`, `restore-secrets.ts`) refuses none of these on the state folder it is given: a symbolic link, another user's
  folder, or something that is not a folder. The lock-file measurement kept in `db-wipe.ts` names no engine version
  or platform.

## Backup & restore — carry-forwards (B2)

The image ships with backups OFF, deliberately.

- After a restore, confirming a reopened bill’s card leaves the bill open. Closing returns `copied_bill.unanswered`, and answering `normal` skips closure too (`apps/server/src/copied-bill-answer.ts:84`, Lane L’s #6699 experiment 6).
- When one confirmation issues both an advance and a final receipt, the handheld shows only the advance. Dashboard lists the undelivered final receipt (Lane L’s #6699 experiment 3).

Scope the flat `resolvers` map by module when a second `nonDbState` module lands; generalise
archive entry routing off declared source ids when a second non-DB source lands.
Physical power loss during database placement remains unqualified. The placement kill tests in
`restore-placement-crash.e2e.test.ts` qualify restart decisions only. A failed folder flush after
publication is logged and restore finishes with the matching new identity; durability is then
unconfirmed (watcher, 2026-11-16 12:48, Lane J questions).

## Box image constraints (B3)

- **A setup box's `/health` returns 503 by design** (no duty loop); a liveness probe must gate on
  `/setup-api/status` (200), or it restart-loops an unprovisioned box.
- **Prove the B3 preboot recovery certificate on phones.** The recovery name and redirect
  certificate in [B3 §7.5](../superpowers/specs/2026-10-21-b3-usb-installer-design.md) need the
  intermediate's limits and separate key from [A1573](setup.md#a1573-a-box-certificate-that-cannot-vouch-for-other-websites-on-android).
  Check the actual preboot issuer, redirect chain and key reuse on Android and iOS.
- **The box image carries the WireGuard link.**
- **The box image keeps its clock synchronised, with no terminal** (A798). The server reads
  the time service through the box's host service (`apps/server/src/box-host-client.ts`) and
  reports "unavailable" when that service does not answer. Every start of a box that files records waits for its time to be
  confirmed, so the image should also keep time through a power cut (hardware with a battery-backed clock), and set
  it as soon as it is online. Since A798-B slice 10, `waitron.sh install` runs `timedatectl
  set-ntp true` and says so, or says that unless another time service runs nothing keeps the clock
  right; since A1420-HANDS-ON-FIXES it also sets the hardware clock to keep UTC (`timedatectl set-local-rtc 0`); and the
  running server asks the host to switch it back on whenever it reads it switched off, waiting from a minute up to an hour after failed tries
  (`apps/server/src/time-service-kept-on.ts`); the image makes it standing.
- **Identity on a standby:** `persons` and `webauthn_credentials` are `state`, so a standby can
  authenticate the venue's people on failover; re-establishment is PIN-re-prompt v1.
- Kiosk options to package: Chromium in the box image, every box (the owner's decision in B3's
  answers, 2026-10-21, B3 design §9), and, later, Fully Kiosk resale for dedicated tablets. Cloud-managed device enrolment is tracked in the
  [Cloud backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md). Once you choose the till,
  the design calls for the screen service to open it in a full-screen
  browser. You sign in with your till PIN. Four traps to establish when the image is built
  (the crash-restore dialog, Chromium's separate certificate store, screen blanking, BIOS power-loss
  behaviour) in
  [2026-09-18-handheld-and-till-hardware-decisions.md](../superpowers/specs/2026-09-18-handheld-and-till-hardware-decisions.md)
  §5.

## A venue preparing to go live sends real email through SMTP (owner 2026-10-03) — OPEN

**A987: build the approved local email route.** The owner approved the two-route design on
2026-10-22: use Waitron Cloud or your own SMTP server, with no Cloud account required for SMTP.
The [dated design amendment](../superpowers/specs/2026-10-22-a987-prepare-venue-email-design.md)
and [implementation plan](../superpowers/plans/2026-10-22-a987-prepare-venue-email.md) govern the
build; the original design's unanswered questions and earlier permission descriptions are historical.
The [account-delivery amendment](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-08-a987-account-delivery-details.md)
covers the account result messages and recovery actions.

Prepare requires a usable route before setup completes outside development. Live asks again;
configuration export carries no mail settings or secrets. Outside Demo, open System → Email.
Demo uses the top bar's Email inbox. The sender display uses the venue's name. Keep current
invoice documents, outbox outcomes and public reset privacy.

Cut A supplies the structured failure classifier, bounded account sends and reminder adapters;
its diagnostics preserve rejected versus unknown outcomes. Cut B shows those diagnostics beside
the relevant field or at the bottom of both SMTP forms, with the matching English and Spanish
guide. Cut C opens Prepare settings, adds admin removal and Settings navigation, and shows stored
settings separately from invoice capture on development boxes. The Prepare wizard can test SMTP
or, signed in to Cloud, leave the mail server blank. Demo's
inbox link is offered publicly and to signed-in admins. Users and Account settings distinguish queued, captured and unconfigured
account mail; throttled invitation actions say nothing changed.
Ordinary SMTP and the Settings test use the venue name with the configured mailbox; setup tests
retain their own sender. A saved server takes priority for invitations, password resets and
email-change codes, including on development boxes. With no saved server, a paired box, practice or live, can
use Cloud for those messages when a fresh grant says enabled. Outside development, Demo uses
the practice inbox, and Cloud sends nothing for a Demo that signed in to Cloud during setup. Cloud does
not know that a Demo connected by code is one, so its invitations, password resets and email-change
codes still go through Cloud. One optional boolean in the existing private Cloud state
remembers whether relay was enabled: null, unreadable or expired authority defers only after an
enabled read; otherwise the normal route remains available. Confirmed local revoke remembers off. BOX-EMAIL-RELAY's
local signed-client and worker checks are separate from live qualification: the joint test must
still prove three real deliveries and link/code consumption, SMTP after off, and a refusal while sales
continue. Cloud's published interface is #1254 at
`34a0731e39aa38e5922e3f7ed5167441cafe21a5`; D102's former release gate is replaced by this concrete
joint test. In Prepare, a setup signed in to Cloud can leave the venue's mail server blank, with
nothing to approve (D779). Cloud then also sends old-address,
security and role-change notices, for a live box too. The box now supplies facts for selected box alerts and, on a
live box or one configured for test filings, certificate expiry reminders. Both need the compatible
Cloud release. The box alerts also have a joint inbox check pending. The full-disk alert uses
direct mail, and the unusable-clock alert
uses the box's own mail route. Setup finishes whatever Cloud answers, and its last page says whether Cloud sends.
The hosted test release and live Google qualification remain open.
The owner decided on 2026-11-21 that a paid Cloud plan sends every email the box would send, from
the venue's own domain or a Waitron address. On 2026-11-22 the owner chose five free notice types
in addition to invitations, resets and email-change codes. Since 26 December 2026 there is no paid
level for email: Cloud sends for every connected
restaurant without a mail server, practice or live (D779). [Cloud's note](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog/venue-email.md)
The setup email test issue below remains separate open work.

Prepare can use its own mail server or, connected to test Cloud, send through Cloud with nothing to enable. Settings lets admins save and remove the mail server, with manager reads and actionable SMTP tests. Users and Account settings distinguish queued, captured and unconfigured account mail, and an immediate invitation retry says when nothing changed. Ordinary SMTP and Settings tests use the venue sender name. A saved server takes priority for invitations, password resets and email-change codes. Demo outside development uses the practice inbox, except a Demo connected to Cloud by code, whose messages of those three kinds go through Cloud. A connected Prepare or Live box with no mail server of its own can also send the old-address warning, security notices, role changes and selected box alerts through Cloud. A live box, or one configured for test filings, can send certificate reminders through the same relay. The two new notice classes need the compatible Cloud release, and box alerts have a joint inbox check pending. Left: qualify invitations, resets and email-change codes against the live test Cloud (BOX-EMAIL-RELAY). You can leave the mail server blank in the Live wizard and when going live. Going live keeps any server you saved in practice (D779). To take with a later email pass, the account-security emails still undecided: notify the old address on an own-account email change; notices and wording for other administrator-made security changes (administrator email edits already notify the old address) and break-glass changes; grouping a burst.

## Paid venue email qualification and delivery follow-up (A1679)

Qualify the box's paid templates and invoice attachment through the matching deployed Test Cloud release
and inbox. Include precedence for a saved mail server, temporary pauses,
and the PDF's unchanged bytes. Test Cloud sends for every connected box; nobody approves it (D779).
Production delivery also needs provider qualification and the processor terms.

Allow the manager warning about missing invoices through Cloud email (A2477, D779). Until then it needs the restaurant’s mail server.

Cloud answers that email is on even for a box whose address it cannot use (neither `.local` nor a
private IPv4), so setup's last page and System → Email then say that Cloud sends while Cloud refuses its emails.
Cloud lets only a box pinned in a test Cloud's settings sign in from such an address in setup; a box
whose `WAITRON_MANAGEMENT_ORIGIN` is changed later loses the emails that link to the new address.
Left: Cloud's answer has to say off while it holds no address it can use (D779).

Slice 1b covers the replaced-box, unusable-clock, full-disk and waiting-for-spare alerts. Add a way to resend paid mail held during a pause,
after **Resume sending** (A1787).

Nobody is told when the restaurant's own mail server refuses the login or cannot be reached and an
email is given up (D779 review, 2026-12-25). Most kinds stop after about 17 minutes, before the alert for emails
waiting over an hour, and **Couldn't deliver** lists failures only while Waitron Cloud sends
the restaurant's emails.
Invoices have their own alert.
[Box plan](../superpowers/plans/2026-11-29-a1679-paid-venue-email-box.md)

## A box in first setup still sends a test email through a mail server whose login the caller holds (A987 review, 2026-10-22) — OPEN

During setup, both email test routes refuse a mail server with no username before connecting
(`assertSetupMailLogin`), and send nothing through a server that does not offer a login
(`requireLogin` in `apps/server/src/smtp-send.ts`, answering `email.test_login_required`). The
dashboard's Email page still accepts a server with no login.

What remains open: the route without the owner's header checks no sign-in and takes the recipient
from the request, so anyone who can reach a box during first setup can still make it send a short
test message to an address they choose, through a mail server whose login they hold. With any
username, the route also still connects to whatever server and port the request names, and its
answer says whether that name exists and whether the port answers.

The owner put this on hold on 2026-11-16 and took it off hold on 2026-11-21. Requiring a login
during setup is the watcher's choice (2026-11-21), kept by the watcher 2026-11-24, not asked;
the watcher dropped the setup-claim build because a claim needs no sign-in either. Outside development,
Prepare without a Cloud sign-in still needs a mail server with a login. You can switch to one
without a login afterwards on the dashboard’s Email page.

## Authenticated server-certificate recovery

The public connection page can retry managed certificate repair, reread its inspection and stop
this browser attempt. It cannot replace a separately supplied certificate or diagnose every
persistent certificate-file refusal. A successful reinspection does not establish that a
separately supplied certificate has been replaced: its HTTPS address must open without warnings.

Build a secure owner-authenticated repair route with sign-in at the action, cause-specific
choices and a safe Stop before replacement. Keep keys and filesystem details off the public
HTTP page; do not add password entry there. Cover persistent refusal and separately supplied
certificate replacement through their real startup paths. Linked-layout repair is the separate
entry below. These workflows remain open after the A1089 public-page rework.

## Public TLS repair refuses linked layouts.

Healthy linked `tls/` folders still serve HTTPS,
but a damaged linked folder or managed file cannot be repaired through the public guide.
Decide whether to support links contained within the state folder while retaining archive,
exclusion and path-containment checks; cover the restored-layout startup and repair path.
The public page offers retry, read-only Check again and Stop (A1089); support for repairing
linked layouts remains open. Found by A733's whole-branch review; see the server README's
secure-connection section.


## Guide replacement address settings after a cold restore.

Replace manual configuration of
the public management address and passkey domain with a recovery step that checks they
match the replacement's address. Local certificate repair and authenticated restore entry already
have surfaces. Coordinate naming with A917 and failover addressing with A947.
[Tested steps and remaining limits](../developers/cold-restore-surfaces.md).

## Loose ends left by SQLite slice 2 Task 5 (#569, `@waitron/stream`).

- Amazon S3 is the only real provider's bucket the package has run against (the 2026-10-14
  rehearsal, [receipts](../receipts/a538/README.md), A538-10); the unit tests drive the real S3
  client over a scripted network, and the loop test drives it against versitygw.

## Loose ends left by SQLite slice 2 Task 7 (#619, how current the bucket copy is).

- Restore dates a copy by its newest file (`apps/server/src/restore-storage.ts:91`). Repacking old
  transactions can make that date later than a missing sale. Check the date shown during restore.
- Retire the file-time estimate in `packages/stream/src/supervisor.ts` when the remaining rehearsals
  use Litestream’s position check. The server enables it in `apps/server/src/stream-host.ts:582`.
- A commit that changes no row but writes to the side file, such as a schema change or a pragma
  such as `user_version`, is not reported, so the lag can read low.
- An update that writes the same value, straight after a schema-only commit, is still reported,
  although it adds nothing for the bucket (a test pins it).
- The check that the side file changed was measured on the Mac's filesystem only, not the box's
  Linux one; a commit landing in the same file-time tick after a side-file restart is missed.
- A sale whose write transaction began before the supervisor first subscribed after boot is not
  counted, so the lag reads low for it.
Measured 2026-11-14 on macOS arm64 with Litestream 0.5.18 and versitygw 1.8.0, using the
production configuration and no application writes for 600,265 ms: five-second side-file samples
changed once, then had the same size (284,312 bytes), header and SHA-256 for 119 samples. The
bucket access log counted 12 listings, two reads, four uploads and one batch delete during that
interval. Litestream uploaded a level-2 file at 11:50 while those sampled file readings stayed
unchanged; a known write afterwards changed the header/hash and produced new level-0 objects.
This establishes uploads during that sampled idle period, not continuous file immobility, daily
snapshots or longer compaction intervals.

## A917 — the owner chooses the server's `.local` name instead of `waitron.local`

DESIGNED
2026-10-20 and its three questions answered (where the name is
set, the certificate authority, the old name during a rename;
[design](../superpowers/specs/2026-10-20-a917-box-local-name-design.md)); not built. **Not
scheduled:** on 2026-10-25 the owner said "Put it on the backlog. I'm not sure I want to allow that
change", so whether the name should be changeable at all is open again. Recommended in the design:
named once on the server's first page, before its certificate authority is made; a later rename is
a planned "re-trust every device" event — devices pair again in place of their old entries, and the
old name only points at the new one for 14 days. Five slices; no migration.

If it is built, the rename's new chart must reach a joined spare. Today a box at `waitron.local`
takes its chart address from its node id (`ownContactUrl`, `apps/server/src/box-name.ts`); any other
configured address is used as set. A spare's held chart changes when a till's `#handChart`
(`apps/till/src/api/server-router.ts`) posts a newer one to `POST /api/node/membership`, which keeps
a newer chart (`apps/server/src/node-membership-api.test.ts`, "a newer chart that does not fence it
is held, and the box keeps selling"), or, found by reading, when it joins again. Found by reading: a
spare asks the main box at the address its held chart lists (`askMainBox` in
`apps/server/src/boot.ts`), and so does an emergency switch's check that the old box is silent
(`sourceSilent` in `apps/server/src/handover-emergency-api.ts`), which counts an unreachable box as
silent. An emergency switch on a spare still holding the old address would count a live main box as
silent once the old address stops answering.

## A1483. Native ARM image and installer before go-live

The owner asked on 2026-11-10 at 17:17: “for go live we should support ARM too”. At 21:45: “arm is slow to build and can wait until we are ready to go live. backlog it for now”. Start when go-live is near.

The 10 November `docker manifest inspect ghcr.io/clintongormley/waitron:main` result lists linux/amd64 and an unknown/unknown descriptor, with no arm64 entry. Image builds select `linux/amd64` in `.github/workflows/ci.yml:4475`, `:4528`, `:4547` and `.github/workflows/image-smoke.yml:144`, `:159`. The installer selects amd64 packages in `deploy/box/mkosi.conf:13`, an amd64 repository in `deploy/box/build.sh:17`, and amd64 start files in `deploy/box/build.sh:40-50`.

Plan one multi-platform application image with arm64 smoke, and an arm64 installer that reaches setup in its emulator. Measure build cost and name the shared CI caches it competes with. Keep actual ARM hardware qualification distinct from emulator results.

## B3. The bootable USB installer

The [download](../superpowers/plans/2026-12-27-k-b3-download.md) checks the signed documents and keeps the verified bytes in memory. The running installer still needs to call it and pass those bytes to the writer. The publisher still needs to sign and publish the installer document with the disk.

A2479's `scripts/box/installer-inventory.mjs` lists drives and checks each drive's identity.
Two sticks sharing a single identifier stop the survey. The return command understands NVMe
and eMMC partition names. The [memory installer](../superpowers/plans/2026-12-27-k-b3-memory.md)
packages the survey and runs it separately because checking a blank drive can take minutes.
Connecting the reinstall screen and checking a physical stick remain open. Until the screen is
connected, a new spare with an older version cannot be reinstalled from a stick, although the guide's
Servers page says to do so (A950). When it is connected, the guide's Install Waitron steps must also say
that a box that already has Waitron starts it again unless a key is pressed, and how to confirm the
reinstall.
For the restart step, allow for an unformatted USB drive left plugged in. Without a filesystem
identifier, the installer treats it as a possible return of the stick and keeps waiting.
For row 13, keep unattended erase limited to blank drives and Windows (including BitLocker).
The other-system label still requires the erase word, even if a lost partition entry leaves
FAT and Linux partitions visible (watcher, 27 December 2026 at 00:35, A2479).
Row 14 must run the full blank check in a separate process alongside the download and controls.

- Connect the [source and notice staging step](../operations/release.md#keep-the-sources-for-a-box-release)
  to both builds and check the packed files. Account for Mailpit separately.
- Before the first release sold with a box, ask how the declaration should describe the hardware.

In tests with simulated commands, the [development installer](../../deploy/box/install-dev.sh) checks that the boot partition and
the only partition labelled `WAITRON_PAYLOAD` belong to the same USB stick. It checks the drives
again after reading a blank target and checking the hardware, then mounts the checked payload by its device path.
The [drive checks](../superpowers/plans/2026-12-26-k-b3-drive-release.md) still exclude real
machines. Windows, unknown disks and deliberate reinstall remain open under design §§5.1–5.2.

- Live updates of existing installations keep the practice inbox profile, through both `waitron.sh`’s checked manual-upgrade path and the USB recipe’s updater: `scripts/box/upgrades/host.mjs` restarts it without the production selector (env5 limit; watcher, 2026-11-13 06:07).

The [network display](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-b3-20-network-screen.md) shows the installed host’s wired and Wi-Fi observation on System → Box status. The [first Wi-Fi host cut](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-b3-wifi-host.md) adds installed-host scan/join and a separately reported, restart-persistent boot copy through the existing protected API. [Slice 2a](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-b3-wifi-host-reconcile.md) adds forget and reconciles the boot copy at startup and after operations. [Slice 2b](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-b3-wifi-host-monitor.md) observes outside NetworkManager changes and starts the existing locked worker to refresh the boot copy. The [Box status controls](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-b3-wifi-controls.md) offer scan, join and confirmed Forget through that API, with running and boot-copy outcomes reported separately. Real adapter/restart/power-cut qualification remains open: the owner's session uses the Box status buttons, never a hand-written browser request, to scan, join a visible and a hidden WPA2/WPA3 network, recover from a wrong password, unplug the cable and still reach the box, restart and confirm it rejoins, then cut the power once while the boot copy is being written and confirm it recovers (watcher, 2026-11-14 15:48).

The development console shows Spanish and English together, names the checked venue and warns when its tag marks it Live; missing or unusable tags leave Live status unknown. It returns through a one-time EFI boot choice after 15 seconds. Keys pause it until 120 seconds without typing. The `existing-stick` rig completes Prepare, waits for the real startup counter to clear, and requires a continuous return with USB attached, unchanged disk hash before installed startup, unchanged chip unlock and `/health`. The graphical warning, reinstall controls and physical qualification remain open. [Return cut](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-b3-18b-firmware-return.md).

The [development rehearsal](../../bench/box-installer/README.md) covers installation,
retaining the recovery key, virtual chip unlock and reaching Prepare without Demo.
This remains a disposable development image, with no theft-protection or release-readiness
claim. **2026-12-26 (A2412):** the disk now has room for two systems, and starts through
Debian's signed files; Box status offers an update of the second system. What is open: [A2412](#a2412-security-fixes-for-the-boxs-own-system).
Secure Boot on physical machines, parent experiments (b) and (i), failure/recovery screens, key sheets,
update resealing and real stick/box/Android checks remain release gates. On the physical box, also check that
a network read finishes inside its shipped limit of 3 seconds, a Wi-Fi scan, join and forget inside 12 seconds
each, and every whole request inside 14; the emulator lengthens them (A2412). B3 remains 0/6 parent slices
complete. A950 cuts 4+ can reassess their startup dependency now that #2796 has landed.
Other prerequisites still apply. [Startup plan](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/plans/2026-11-10-b3-15-retained-key-startup.md).

Physical-box checks on the M710q remain open after the
[firmware measurement](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-b3-17-existing-stick.md#measured-on-11-november-2026).

- **Printed-key recovery.** Confirm that you can open the installed disk with the printed venue master key on an Italian keyboard after the security chip refuses to unlock it. Confirm that adding the key to the disk finishes within 50 seconds.
- **Chip enrolment after startup (A1323 PR 8c).** Record whether the running box refuses a chip-only request to add a disk unlock. A refusal with the disk's unlocks unchanged is the expected result. Keep the installer key while this check is open and record any removal as a separate decision.
- **Find a bill's search by guest, phone and email (A2374, #7180), before the first restaurant.** Measure on the box the memory the list takes, how long it takes to build after a start, and how long a search takes. The figures so far come from the owner's Mac in `node:26-slim`, beside other work, with an invented restaurant:

  | | One year, about 115,000 orders | Five years, about 577,000 orders |
  | --- | --- | --- |
  | Memory the list adds | up to 84 MB | 420 MB |
  | Building it after a start, in the background | 3.1 s | 20 to 22 s |
  | A guest's name in two words, 95 of 100 tries | 104 ms or less | 496 ms or less |
  | "terrace", every bill of that room | 332 ms or less | 1.8 s or less |
  | "terrace" with the kind Receipt, on a till limited to one room | 525 ms or less | 3.2 s or less |

  The aims were 200 ms for a name and 500 ms for a common word after one year, and 400 ms and 900 ms after five. The watcher accepted the 525 ms, and left the memory and the five-year times to this check (2026-12-25). If a small box cannot hold it, the list can keep the last three years only.

  Measure the Dashboard's Find a customer page there too: it asks the same list and holds up the box's other requests while it answers. After one year on the Mac, 95 of 100 searches for a name took 162 ms or less and for "terrace" 403 ms or less, measured before the last changes to the search. It has not been measured after five years.

APPROVED WITH CHANGES, owner 2026-10-26 ~12:15:
“We don't need the configuration code. It's not a concern. The rest approved.”
[Design](../superpowers/specs/2026-10-21-b3-usb-installer-design.md),
[plan](../superpowers/plans/2026-10-26-b3-usb-installer.md).
Planning slices 1, 2, 3, 5, 6 and 8 is
authorised, and on 2026-11-01 the owner authorised the build, cut one pull request at a time
(see "Built so far" below). Q2 stays answered: Prepare on the SAME box, then an admin freshly
reauthenticates before destructive cutover, saves allowed configuration and starts fresh Live
without USB, OS reinstall, disk/encryption reset or practice database promotion. The encrypted,
host-owned durable handoff and audit survive outside the removed venue. Interruptions continue
the recorded operation and never erase a newly created Live venue. No setup code, private preview,
setup/resume/recovery grant or credential reserves that fresh setup; LAN first claim, including
pending fresh Live, is explicitly accepted. W60's first-claim concern is closed by that decision.
Remaining mode work: Live or restored production venues cannot start same-box re-setup;
installed-box choices use the deployment state. Setup explicitly started with `WAITRON_ENV=production` already hides Demo/Prepare and now
refuses both at the provision route, including supplied operations.

The small downloading stick and three guards stay: disk first in boot order, mandatory USB
removal before restart because firmware can ignore that order, and a stick that finds Waitron
starts it after 15 seconds unless a key is pressed. The encrypted disk, Chromium under labwc,
no desktop, dashboard/till choice and separate later maintenance feature remain in the design.
The local-screen marker only displays the till card; a foreign browser lacks it. Even a forged
marker still needs `hardware.manage` and manager acceptance.

**Seen in the two-box test, 2026-11-18 (owner: "yes" to recording it here): a box with Windows on
its disk does not start the stick on its own.** The spare, a Lenovo ThinkCentre M710q Tiny bought
refurbished with Windows 11 on its disk, started Windows at every power-on with the stick in. Its
firmware offered the stick only from the F12 menu ("Please select boot device": the M.2 drive's
"UEFI: Windows Boot Manager" first, "USB HDD: UEFI OS" last), which needs a keyboard and a screen.
The design already expects this ("A mini PC that came with Windows may start Windows rather than
the stick, so the card names the boot-menu key", design §2), which conflicts with its goal 1, "no
screen, no keyboard". **Owner decision before B3 finishes:** boxes arrive with an empty disk, or
with USB first in the firmware's start order, or the card's promise drops "no keyboard". Not
measured: whether an M710q with an empty disk starts the stick by itself (a QEMU UEFI machine with
a blank disk did).

Every first/later recovery sheet includes the correct disk key and LUKS UUID; restore/spare add a
separate page for the actual destination disk. Proposed storage is a host-root-only `0600` file
under `/var/lib/waitron-host/disk-recovery/` on separate encrypted `@host-state`, outside OS/venue rollback, the database, backups,
bucket, configuration export and snapshotted `@volumes`. First delivery uses a protected internal
host channel without requiring a pre-existing admin; later copies require fresh admin proof and
audit. The cost is that privileged running-host compromise can obtain the retained key; “kept”
no longer erases it. Reinstall makes a new disk/key; configuration cutover keeps the old pair.
The USB never carries it. §7.5 replaces the terminal fallback with a Spanish/English Waitron
preboot screen, local and LAN-reachable. The owner's 2026-10-26 ~13:45/~14:00 CET answers settle
reachability/Wi-Fi and supersede the A/B/C picker. Locked HTTP `waitron.local` redirects straight to
trusted `https://unlock-<installation-id>.waitron.local`; locked HTTPS `waitron.local` uses a
deliberately untrusted redirect-only certificate NOT signed by the box CA. The owner accepts
that one warning only to reach the redirect, never a key form there. The actual disk key is entered
only locally or at the verified trusted recovery hostname. Full URL and fingerprints stay on the
sheet. Normal server certificate/private key and CA signing key stay encrypted; the separate
CA-signed recovery leaf private key and untrusted redirect leaf key stay outside encryption.

The minimal normal Wi-Fi SSID/password and required join fields may be copied unencrypted to
boot; no separate recovery SSID or unlock hotspot. Accepted cost: someone holding the box can
extract the Wi-Fi password. The operator guide must tell the venue to change it after theft.
§7.5 proposes a host-owned fixed-path, durable/atomic update on every Wi-Fi change and cable-only
removal/obsolete-copy cleanup, outside boot-loader-measured bytes. No arbitrary paths, logs, disk
keys, other credentials or credential-bearing URLs. Missing/stale/corrupt/unjoinable copies,
failed updates and power cuts offer honest cable/local-display fallback, not a working-Wi-Fi
promise. The shared 2/4/8/16/32/60-second delay, cap 60 and reboot reset remain the plan proposal,
not numbers explicitly chosen by those owner answers. No sign-in or first-claim authority is added.

Actual Android Chrome qualification is **UNVERIFIED / NOT RUN**. Literal commit
`75f17f9e36125af3a620266a584507420e7197de` records one Android phone accepting a CA-signed
outside-subtree leaf on 2026-09-08, without Android/Chrome versions. That is historical negative
evidence, not proof the recovery leaf passes a hostname mismatch or a current-device pass. The
affected trust design/release is held for requalification: same-device/build explicit-CA-trust
controls must reject the actual recovery leaf at `waitron.local`, reject a matching outside-subtree
leaf, and accept the correct recovery hostname. Retain device/build/trust-store and actual leaf
metadata; Node TLS probes do not qualify Android. Failed negatives block release and any changed
approved behavior needs an owner decision, never silently weaker checks. No new approval question
is pending unless review/Android changes approved behavior. An unsigned startup image still cannot
prove itself honest.

§12 retains the full copy/reconnect inventory, suspended staff, stripped credentials, inactive
office (A4) printers, deleted cloud, demo and switched-off printers, and missing device enrolments. A989's required-language/import readiness must pass before
removal. Reorient and bind actual reset/ownership calls after A1042's release; no stale reset API
is selected here. A940 production releases and actual Linux/VM/TPM/firmware evidence remain gates;
Local Docker availability must be checked before qualification; mocks cannot replace that evidence. Six slices
remain the go-live minimum; no unqualified boot image is published. Time zone still comes from
the setup area and venue details under its history limits, separate from the clock's time instant
(§10, retaining A798's dated pointer). §17's remaining follow-ups stay open, including Debian 14,
large release assets and the A940/A947/A798 coordination.

**Built so far (2026-11-01).** [PR 1](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-01-b3-1-encrypted-disk.md)
(#2370) adds three host libraries under `scripts/box/`, none called yet:

- `disk-state.mjs`: `classifyDisk`, the installer's decision about which disk it may erase, from a
  whole-machine observation. TPM and Secure Boot come back in a separate `hardware` field.
- `rig-contract.mjs`: the bench rig's argument and run-folder rules, and a write-ahead ledger whose
  cleanup removes only what the run recorded.
- `disk-key.mjs`: the retained disk-key store under `/var/lib/waitron-host/disk-recovery/`,
  checking the `@host-state` mount before any file call, storing once per disk UUID, never
  replacing. A sweep checks that the key appears in no returned value, error, log line or other file.

**Built so far (2026-11-03).** [PR 2](../superpowers/plans/2026-11-03-b3-2-preboot-logic.md)
(#2423) adds three more host libraries under `scripts/box/`, none called yet:

- `preboot.mjs`: the preboot unlock gate. `freezeUnlockTarget` decides, once, from PR 1's
  whole-machine observation, which disk may be opened: the one Waitron disk whose encryption UUID
  matches the expected one, carried by nothing else on any attachment, after first start is
  complete. `createUnlockGate` runs one check at a time, and every route that holds the same gate
  shares its wait: the proposed 2/4/8/16/32/60 seconds (`UNLOCK_DELAYS_MS`, spec §7.5, not the
  owner's choice). It zeroes the caller's key array before `submit` returns, and its own copy when
  the attempt ends. The tests cannot see a copy kept in the gate's private variables, and say
  nothing about what an adapter, the browser or the operating system keeps. The fixed `prebootUnlockGate` refuses
  with `adapter-missing` until the Linux adapters exist.
- `preboot-locked.mjs`: what a locked box answers. `freezeLockedTarget` checks the two
  certificates before anything listens: the recovery certificate is signed by the box's CA (by
  signature), names only `unlock-<installationId>.waitron.local` and has its own key; neither it
  nor the CA carries an extended key usage that leaves out server authentication, and the CA's
  validity has begun; the redirect
  certificate is self-signed, names only `waitron.local`, and does not share the recovery
  certificate's key (one carrying the CA's key is already refused as CA-signed or not
  self-signed). `decideLockedRequest` sends `waitron.local` to the one recovery address with a 302,
  refuses other methods (405) and other names (421), and answers plain-HTTP GET and HEAD with 503
  `unlock.remote_unavailable` when `freezeLockedTarget` refuses the set. Host and TLS names outside printable ASCII match nothing.
  Not checked: the recovery certificate's key usage extension (the key operations it allows,
  separate from the extended key usage above). `X509Certificate` has no property for it, and this
  module does not decode the certificate's bytes. A real Node handshake failed for an EC leaf whose key usage was `nonRepudiation` alone
  (TLS 1.2 and 1.3) or `keyEncipherment` or `keyAgreement` alone (TLS 1.2), and such a set still
  answers ready.
- `wifi-record.mjs`: version 1 of the boot copy's Wi-Fi record. `parseWifiRecord` accepts only
  `wpa-psk` and `sae` networks; `createWifiRecordReader` reads only
  `waitron-recovery/wifi.json` under the boot root it is given, never the staging copy
  `wifi.json.next`, after checking that boot mount. A mount check that throws, or whose answer
  throws when read, is `mount-unverified`. The fixed `readActiveWifiRecord` uses `/boot`, which the
  Linux pull request confirms, and answers `mount-unverified` with no file call until that pull
  request adds the mount check.

**Built so far (2026-11-03), PR 3.** [PR 3](../superpowers/plans/2026-11-03-b3-3-installer-policy.md)
(#2426) adds two more host libraries under `scripts/box/`, none called yet. Both are pure decisions:
they take events (a key pressed, a timer firing, an adapter's report) and answer what to do next,
and the real screen, network and disk adapters come with the Linux pull request.

- `installer-policy.mjs`: the installer's decisions. `nextInstallerStep` picks the disk with PR 1's
  `classifyDisk`; no internal disk or more than one is refused. A disk already holding Waitron
  starts the installed box after 15 seconds; a key pressed before then opens the reinstall screen,
  which goes back to starting the installed box after two minutes with no typing. Erasing that disk
  needs the venue's name from its name tag typed (compared after NFC normalisation, which makes the
  composed and decomposed spellings of an accented letter equal), or the erase word, compared
  exactly as typed, when the tag cannot be read. A disk it cannot classify, or a blank or Windows
  disk whose attachment is unclear, also needs the erase word. A box whose TPM (the security chip) or Secure Boot is off
  still starts an installed Waitron. Before any install or reinstall on it, the installer asks, with no
  time limit, and downloads and erases nothing until the answer is Continue (A2511). When the disk size
  is unknown or below 121,000,000,000 bytes, an installed Waitron still starts, but any install or
  reinstall is refused. The stick may
  come out only once the installer is wholly in memory; taken out earlier, the installer stops. The
  clock is set from the network before anything is downloaded; a failed setting, or a time earlier
  than the floor the installer is started with (`clockFloorMs`), is tried again a minute later, as
  is a download that is unavailable or cut short. Only a release that checked out leads to a write; a disk
  erased with no question waits 60 seconds after that check, and a key stops it and offers the choices to
  install now or power off (the spec's «Instalar ahora» and «Apagar»). Each request to find the
  network, set the clock or download carries a new number, and its answer must carry the same number
  back; an answer with any other number stops the installer as out of order (`sequence-invalid`), so
  a late answer to an earlier download cannot lead to an erase. After the write the installer restarts into the box only once the stick is
  out. `installerStatus` gives the public status page the step, whether the stick can come out, the
  stop reason, the disk size problem, the missing chip or Secure Boot only while the installer asks
  about it and, for a too-old installer, the release's version; never a disk id, the venue's name or typed text. The four waits are the spec's calls, in
  one constant (`INSTALLER_TIMINGS_MS`).
- `installer-network.mjs`: the network fallback's decisions. `nextNetworkStep` opens the
  installer's own Wi-Fi network (a hotspot) when no internet has been found after one minute, and
  while it is open tries the internet again every minute. A join a person asks for that fails, or
  gives no internet within a minute, reopens the hotspot, and `networkStatus` says which of the two
  happened. Each join carries a new number, and its result must carry it back; a result for an
  earlier join of the same network state, for example one that arrives after that join ran out of
  time, is ignored. The decisions name the network to join but never carry its password, which stays with
  the adapter. The waits are in `NETWORK_TIMINGS_MS`.

The development recipe and `recipe-setup` rig case were run through TCG emulation on an arm64
Mac with Docker Desktop on 2026-11-10. Later that day,
[B3-13](https://github.com/clintongormley/waitron/pull/2737) added `installed-refusals` and
`installed-setup`, including USB-source installation and two disk-only starts. The other
declared rig cases still need their runners. The 11 November B3-15 development cut adds a virtual
TPM to `installed-setup`, encrypted-root mount checks and actual retained-key enrollment/unlock
adapters. Secure Boot on physical machines, root ownership qualification beyond this disposable rig,
real power cuts, the remaining seal experiments and slice-1 measurements stay open.
PR 2 left for later, from its plan's "Out": the preboot screen and the words for the `explain`
answer; the public CA download and its help page; the key-use record
and the startup-fingerprint check before resealing; the real `cryptsetup`, observation,
boot-mount, certificate-file and listener adapters; joining Wi-Fi; the address fallback; the four
preboot rig cases; and the key-memory measurements.
PR 3 left for later, from its plan's "Out", among them: the installer’s confirmation forms, phone pages, `LEEME`, printed card
and progress figures; entering the master key on the reinstall screen to see the disk’s last sale
and unsent records. A2488 calls the [read-only inspection command](../../apps/server/src/installer-disk-inspection.ts). Packaging still needs to put the inspection command beside the caller and the installer loop needs to connect it to the screen. Other gaps include the keyboard, clock, download, write and boot adapters,
the status page and the source-history floor on reinstall, still gated on A1042.

**Local installer screen (A2486, row 11).** Wait for the confirmation forms in row 13 before connecting this page to the installer. Serve it at a fixed address so the browser can keep the language choice. Bundle `scripts/box/installer-page.mts` with the installer. Pass `installerScreen(state, network, local)` to `installerPage` on each update, with `{ pointer: true }` for a mouse or touchscreen. Connect the page’s `installer-key` event to the policy’s key input, and its `installer-choice` event (`continue` or `power-off`) to the policy’s `choice`. Pass the full web address of the box’s page, for example `http://192.168.1.20/`, to `installerScreen` as `address`, for the code on the page that asks about a disk that is not locked (A2511). Pass `hotspotActive()` to `installerScreen` too: without it the installer's Wi-Fi code never appears. Draw the page again when an attempt to open the Wi-Fi ends. For a phone, pass `{ phone: true, language }` to `installerPage`, and accept only `continue` from it. Keep the venue name on the local screen. Draw the row of language names with the shared `boxLanguageRow` (`apps/server/src/guide-pages.ts`), which needs Basque and the arrows’ hint first.

**Installer Wi-Fi (A2480, row 9).** Connect `scripts/box/installer-wifi.mjs` to the remaining B3 work.
Row 8 supplies `createInstallerWifi({probe})` with an internet check returning the working interface
name or null. Call `find(requestId)` for each network request. While it retries a working profile
(up to a minute), keep calling `tick()` on the timer and
`routeChanged()` on route changes. Pass any returned `online` event to the installer, including
one returned by the phone's `join({ssidHex, psk})`. Row 10 checks `hotspotActive()` before inviting a phone to connect, reads `networkStatus()` and `networks()`
and offers `rescan()`, which briefly disconnects the phone. Handle a rejected join for an unavailable
network (`network.unavailable`) or invalid password (`wifi_record.network_invalid`). Row 3 supplies the stick tools and
Avahi for waitron-instalar.local. Row 27 still needs to check isolation on hardware.

Row 14 calls `handoff({root})` on the verified image before unmounting it. Only the working
Wi-Fi profile goes to the installed system. Its startup worker owns the first recovery copy.
Rows 4 and 14 must meet or replace the `/etc/waitron-dev-luks` condition in
`deploy/box/waitron-network-change.service` for that worker to start on the release disk.

**Built so far (2026-11-03), PR 4.** [PR 4](../superpowers/plans/2026-11-03-b3-4-name-tag-wifi-copy.md)
(#2430) adds one host library under `scripts/box/` and extends PR 2's Wi-Fi record module, none of
it called yet. Like PR 3's, both are pure: they read bytes or settings handed to them and answer
bytes or a plan, and nothing in this pull request reads or writes a real disk header, a boot
folder or NetworkManager.

- `name-tag.mjs`: the name tag is one LUKS2 token (a small JSON record in the encrypted disk's
  header, readable and writable without the key) of type `waitron-name-tag`, version 1, assigned to
  no keyslot, never the header's label or subsystem field. `encodeNameTag` writes its one byte
  form; `decodeNameTag` accepts only that byte form and answers `null` for anything else.
  `findNameTag` reads it from `cryptsetup luksDump --dump-json-metadata` output and answers `null`
  for none, for two or more, and for output it cannot read. `planNameTagWrite` names only
  Waitron's own tokens or a free token number, replaces before it removes, refuses when all 32
  token numbers are taken, and refuses a header holding a token number written other than "0" to
  "31" (for example "007" or "32"). For a
  venue name the tag cannot hold (empty, over 256 code points, or with a control character such as
  a tab) the plan writes no tag and removes any that is there, and the installer's decisions (PR
  3) ask for the erase word on a disk with no readable tag. `usableVenueName` is that name rule;
  the installer's decisions now take it, with its 256-code-point limit
  (`NAME_TAG_MAX_CODE_POINTS`), and the text check under it (`usableText`), which the erase-word
  check uses too, from `name-tag.mjs` instead of their own copy.
- `wifi-record.mjs`: `formatWifiRecord` writes version 1 only in the form `parseWifiRecord` loads,
  from the values it checked, and refuses anything else. `decideWifiBootCopy` turns the box's
  NetworkManager settings, as an adapter would hand them over, into a copy to write or a named
  reason for none: cable only; an open network; NetworkManager's `none` (open or static WEP);
  dynamic WEP; OWE; enterprise; any other security type; a password the host cannot read; a WPA2
  password of 8 to 63 characters outside printable ASCII; a well-formed WPA3 password over 256 bytes
  with no C0 control character or DEL; or another password the
  reader would refuse (`password-invalid`). The reader's three refusals are what become password
  reasons; an error the reader throws is not caught and reaches the caller.

**Built so far (2026-11-03), PR 5.** [PR 5](../superpowers/plans/2026-11-03-b3-5-wifi-publication.md)
(#2432) adds one host library under `scripts/box/`, none of it called yet. Unlike PR 4's, it writes
and removes real files, through file operations a test can replace.

- `disk-key.mjs` exports its default file operations as `hostFileIo`, so both modules share one
  set of default file operations; nothing else in it changed.
- `wifi-boot-copy.mjs`: `createWifiBootCopyPublisher` takes `decideWifiBootCopy`'s answer (PR 4)
  and checks it first: a copy whose bytes `parseWifiRecord` does not load, a reason not on
  `WIFI_NO_COPY_REASONS` (now exported by `wifi-record.mjs`), or any other shape is rejected with
  `wifi_copy.decision_invalid`, before any file call. It runs PR 2's reader first, so the boot
  mount, folder and record rules are the reader's; a copy the reader finds damaged (corrupt,
  unsupported or oversized) is replaced or removed, not refused. It then checks the folder again
  and the staging name `wifi.json.next`. Anything but a regular single-link file at `wifi.json` or
  `wifi.json.next` (a symbolic link, folder, named pipe or second hard link), a symbolic link or
  non-folder at the folder, or a wrong owner or wrong permissions at any of the three refuses with
  no write (`failed`, with the reason), for a removal as for a write. A copy is written to
  `wifi.json.next` with the `wx` flag (fail if the name exists) and mode `0600`, flushed, renamed
  to `wifi.json`, the folder flushed, and read back; a missing folder is made with mode `0700`
  first. An unchanged copy with no leftover staging file is not rewritten, only the two folders
  flushed. Every "no copy" answer, not only cable-only, removes `wifi.json` and any
  `wifi.json.next`, flushes the folder and checks both are gone; with no folder it answers `absent`
  with no write. The folder is never removed, and no other name in it is touched. A failed step
  stops there with no clean-up, and the next publication removes what it left (tested after a stop
  at every step). `status()` answers `pending`, `current`, `absent` or `failed`, with the "no copy"
  reason and the failure, and nothing about whether the box is connected; it is `pending` until the
  first publication finishes and while one runs. Publications run one at a time, in call order.
  The fixed `publishWifiBootCopy` answers a valid decision with `failed` / `mount-unverified` and no
  file call until the Linux pull request adds the boot-mount check.

**2026-11-14 binding:** [Wi-Fi host slice 1](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-b3-wifi-host.md) calls the publisher factory with its installed boot-mount inspector and persists the reported status. The fixed library entry still refuses unverified mounts; the November 3 description above is historical.

**Built so far (2026-11-03), PR 6.** [PR 6](../superpowers/plans/2026-11-03-b3-6-disk-key-letters.md)
(#2433) adds `scripts/box/disk-recovery-key.mjs`, called by nothing yet. It turns the disk recovery key
between the 32 bytes the box keeps and the 64 letters a person reads and types, using systemd's
16-letter set in systemd's order (`DISK_KEY_LETTERS`).

- `formatDiskRecoveryKey`: 32 bytes to systemd's 64 lower-case letters in eight groups of eight
  joined by hyphens, for the sheet.
- `diskRecoveryKeyPassphrase`: the same 71 characters as bytes, in a new array the caller zeroes.
  That text is exactly the passphrase `systemd-cryptenroll` enrols, so the unlock adapter sends
  these bytes rather than what was typed.
- `parseDiskRecoveryKey`: typed text to 32 bytes, in a new array the caller zeroes. Letters are
  read in either case, ASCII only; hyphen-minus, ASCII space, tab, carriage return and line feed are
  ignored anywhere. The first other character is refused as `{ reason: "letter", position }`, its
  place counted in characters (code points) from 1;
  a count of letters other than 64 is refused as `{ reason: "length", letters }`; text over 4096
  UTF-16 code units (`DISK_KEY_TEXT_MAX`) is refused unread, with `letters: null`. A value that is not
  text throws `disk_recovery_key.invalid`. No answer holds a typed character or a key letter.
- Both byte inputs take exactly 32 bytes in a genuine `Uint8Array` (a `Buffer` is accepted),
  checked as the unlock gate checks them, and anything else throws `disk_recovery_key.invalid`.

**Built so far (2026-11-05), PR 7.** [PR 7](../superpowers/plans/2026-11-05-b3-7-host-protocol.md)
(#2474) adds `scripts/box/host-protocol.mjs`, called by nothing yet (2026-11-06: PR 8's client calls
its request writer and reply reader; PR 9's routes call that client): what the server may ask B3's
host service and what the host may answer, as a pure module with no socket, root or NetworkManager.

- Seven requests from Task 3.1's list (`HOST_VERBS`; `first-start.status` is left to the installed
  first-start service); `clock.status`, `clock.set` and `clock.sync-on` stay slice 9b's shell
  handler's (`SHELL_VERBS`), and this module answers them `unknown_request`.
- A request is one line: the verb, one space and one JSON object of the request's fields and then
  `actor`, printable ASCII only, at most 4096 characters, and accepted only in the exact form
  `formatHostRequest` writes, so a duplicate key, another key order, extra spaces or an upper-case
  escape is refused. Refusals: `request_invalid`, `unknown_request`, `actor_invalid`,
  `fields_invalid`. The verb is read before the space is looked for: an empty verb is
  `request_invalid`, a verb not on `HOST_VERBS` is `unknown_request`, and only then is a listed
  verb with nothing after it `request_invalid`.
- The actor is ids only: `{"source":"person","person":<id>}` (1–64 of `A–Z a–z 0–9 -`) or
  `{"source":"server"}`, each request accepting only its listed sources. The host checks the form
  and never a permission; the log entry names the verb's permission (`system.manage`) from the
  module's own table for a person, and `null` for the server.
- Fields: a join takes exactly what the boot-copy writer accepts (`formatWifiRecord`: WPA2 or WPA3
  personal), with the SSID as hex (`isSsidHex`, now exported by `wifi-record.mjs`); a forget names
  one SSID as hex, and whether it is the saved one is the adapter's (`not_saved`); the start screen
  is `dashboard` or `till`; the name tag is `null` or a name `usableVenueName` leaves unchanged,
  with `live` true or false.
- The join check zeroes the byte array `formatWifiRecord` returns, and nothing else. The copy
  `parseWifiRecord` builds to compare against, the WPA3 password's size check and the record built
  for a refused password are left for the garbage collector unzeroed, and the password arrives and
  leaves as a JavaScript string, which cannot be zeroed at all. So the module makes no claim that a
  password is wiped from memory.
- Replies: each request's reply is checked when written and when read back (`formatHostReply`,
  `parseHostReply`), so the server's client can check what it receives by the same rules. A join
  or forget answers only `{"ok":true}` or a refusal, and `network.read` reports the latest change
  and the boot copy's state (PR 5's, its lists now exported by `wifi-boot-copy.mjs`) side by side.
  A scan lists at most 32 networks: 32 of the longest kind make a reply of 3641 bytes with its
  newline, under the client's 4096.
- A wired address is one Node's `net.isIP` accepts, with no `%`; the code has no length limit of
  its own. On Node v26.13.0 `net.isIP` accepted no form longer than 45 characters among those
  tried (the hand cases, and 200,000 random IPv6 shapes).
- `handleHostRequest(line, adapters)` checks that `adapters` holds exactly the eight functions,
  reading each once, then logs the verb and actor, calls the one adapter as a plain function (no
  `this`) with only the checked fields, copies and checks its answer, and answers the fixed
  `host_failed` for any adapter failure or wrong answer, with no adapter error text in it. A canary
  sweep finds the Wi-Fi password only in the join adapter's argument.

**Built so far (2026-11-06), PR 8 (#2495).** [PR 8](../superpowers/plans/2026-11-06-b3-8-host-client.md)
adds `boxHostRequests()` to `apps/server/src/box-host-client.ts`, beside the clock client, called by
nothing yet: one typed method for each of PR 7's seven requests.

- Each request line is the one `formatHostRequest` writes, and each reply is read by
  `parseHostReply`, imported from `scripts/box/host-protocol.mjs` by relative path. A request the
  protocol refuses to write answers `invalid`, and nothing is sent. `tagWrite` always sends the
  server as its actor.
- Every failure is an answer with `available: false`, never a throw: `refused` with the host's own
  word from that request's list, `unsupported`, `missing`, `lost`, `timeout`, `malformed` or
  `invalid`. A reply over 4096 bytes (`HOST_REPLY_MAX`) is `malformed`.
- `unsupported` answers `unknown_request`, for that request only, and `request_invalid` to a line
  over 700 characters, the longest the clock handler reads (`deploy/box/waitron-box.sh:161`). Any
  other refusal, `request_invalid` to a shorter line included, stays a refusal.
- A whole reply line that arrives before the connection breaks is the answer for
  `boxHostRequests()` only; the clock client still answers `lost` there. Tests with a stand-in
  connection and with the real shell handler cover it; on Linux the handler answers a line over 700
  characters and then resets the connection (measured in Docker, the plan's re-map finding 9).
**11 November update:** the development shell uses the longer 4096-character read only when its tag adapter is installed; clock requests still have the 700-character limit. A clock-only installation retains its original short read and Linux reset. The unchanged real-shell client assertions cover that legacy path; the forwarding test covers a complete long tag. [Console cut](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-b3-18a-name-notice.md).

- The two reads wait 5 seconds, the five other requests 20; `readMs` and `changeMs` override them,
  and the tests run both defaults on fake timers.
- Both clients, the clock one included, now treat an empty socket path as no path and ask
  `/run/waitron-box/box.sock` (`isUnset`), and answer `missing` with the error's code for a path the
  connection refuses at once. On Node v26.13.0, `net.createConnection` threw `ERR_SOCKET_BAD_PORT`
  for both `""` and `" "` before connecting, so until this pull request the clock client's promise
  rejected for both (`apps/server/src/box-host-client.empty-path.test.ts`).
- TypeScript reads no types from the `.mjs` module, so `apps/server/src/box-scripts.d.ts` declares
  the exports the server uses; TypeScript does not check it against the module's code (the plan's
  D1): the server's build refuses an export `box-host-client.ts` uses that the module lacks, and the
  types test reads each list it declares. `box-scripts.d.ts` also declares `wifi-record.mjs` and
  `wifi-boot-copy.mjs`, which only the types test imports (2026-11-06: PR 9's `box-host-api.ts`
  imports `wifi-record.mjs`'s `isSsidHex`).
- `host-protocol.mjs` now exports its reply value lists, frozen.
  `apps/server/src/box-host-client.types.test.ts` holds each of the server's value types to the
  matching list, in any order, both through the typecheck and at run time, and sends every listed
  value through the client. `host_failed` is held only as a literal in that test, and `keyMgmt`'s
  two values are not held to any list.
- `ROOT_SCOPE_CONSUMERS` (`scripts/changed-scope.mjs`) names `apps/server` for `host-protocol.mjs`,
  `wifi-record.mjs` and `wifi-boot-copy.mjs`.
- `boot.ts` imports the clock client from the same file, so the server's bundle now carries
  `host-protocol.mjs` and the five modules it reaches (`pnpm --filter @waitron/server build`, then
  `/usr/bin/grep -n "^// \.\./\.\./scripts/box" apps/server/dist/server.js`, on 2026-11-06).

**Built so far (2026-11-06), PR 9.** [PR 9](../superpowers/plans/2026-11-06-b3-9-host-routes.md)
adds six routes in `apps/server/src/box-host-api.ts` that ask the box's host service through PR 8's
client. No screen calls them yet.

- `GET /api/box/network` (`network.read`, answers `{ wired, wifi, change, bootCopy }`),
  `POST /api/box/network/scan` (`{ networks }`), `POST /api/box/network/join`
  (body `{ ssidHex, keyMgmt, psk, hidden }`, answers `{}`), `POST /api/box/network/forget`
  (`{ ssidHex }`, answers `{}`), `GET /api/box/screen` (`{ start }`) and `POST /api/box/screen`
  (`{ start }`, answers `{ start }`).
- All six, the reads included, need a session holding `system.manage`, checked through
  `authorizeSystemManager` before the body's type and keys are checked and before the host is asked
  (on the four POST routes, after the page checks below and the 4096-byte limit), now exported from
  `box-health-api.ts` unchanged, so the full-disk fallback (the same checks again as reads only)
  covers these routes too. Each request names the signed-in person as its actor; a person id that is
  not a UUID is a fault (500) and reaches no host.
- Each body must be a JSON object with exactly its keys, sent as `Content-Type: application/json`;
  anything else answers `management.request_invalid` with `field` set to the first missing or
  wrong key, or to `body` (an extra key's own name never reaches the log, and a body of another type
  names `body`). The type is checked after the session, on the join, the forget and the start
  screen; the scan reads no body and checks no type. The SSID is checked with `isSsidHex`, now
  declared in `box-scripts.d.ts`. Bodies over 4096 bytes are refused the same way.
- The client's answers map to these codes: `missing` and `unsupported` answer 409
  `box_host.unavailable` (`reason` and `detail` kept); `lost`, `timeout`, `malformed` and the
  protocol's four refusals answer 502 `box_host.failed` with that word as `reason`; the host's own
  `busy`, `no_wifi` and `not_saved` answer 409 `box_network.busy`, `box_network.no_wifi` and
  `box_network.not_saved`; `invalid` on the join answers 400 `box_network.password_invalid`
  `{ field: "psk", keyMgmt }`, and on any other route is a 500 fault.
- The join is taken only over an encrypted connection from the box's own page: a socket that is not
  an encrypted `TLSSocket`, another `Origin`, or a `Sec-Fetch-Site` other than `same-origin` or
  `none` answers 403 `box_network.join_connection_insecure` `{ reason: "unencrypted" |
  "other_origin" }`. That check is a middleware that runs before the body-size limit and the session
  check, so a refused join has read none of its body; a test counts the body stream's reads at zero
  both on the routes alone and in a started server, where boot's own middleware runs first. In a
  started server, a join carrying the dashboard's sign-in cookie from a page that is not trusted is
  refused earlier still, by the server-wide check described next. A
  `Content-Type` other than `application/json` is refused after the session check, as
  `management.request_invalid` `{ field: "body" }`.
- The other three changes (the scan, the forget and the start screen) have no page check of their
  own. The server-wide check (`requireManagementChangeFromOwnPage`, `apps/server/src/own-page.ts`)
  refuses a change that carries the dashboard's sign-in cookie from a page that is neither the box's
  own nor a trusted one, with 403 `management.origin_refused`, logged at warn, before any route code
  runs, so it asks the host nothing and reads none of the body. Trusted pages on another address
  are taken ([which ones](../developers/conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it)). Of the box's
  network and screen routes, only the join still demands the box's own page. None of the three
  needs an encrypted connection, since none carries a secret. A change from another page that
  carries none of the dashboard, till or device cookies passes that check and is refused by the session check as 401
  `management_session.required`, or, when its body is over the size limit, by that limit first as
  400 `management.request_invalid` `{ field: "body" }` (the limit runs ahead of the session check in
  `mountBoxHostApi`, `apps/server/src/box-host-api.ts`, and reads a body sent without a
  `Content-Length` to measure it); either way the host is asked nothing. The
  reads are not checked: another page cannot read their answers. Why: SameSite ignores the port,
  so a page served on another port of the box's own name is sent the manager's cookie; a review run
  in real Chromium showed such a page changing the start screen and forgetting the saved network
  with a plain-text body, which no preflight stops, before these checks. In a started server,
  boot's CORS middleware answers that page's preflight with no `Access-Control-Allow-Origin` (a
  test asks for each of the three).
- No part of the join's body is logged or answered. A canary sweep sends a password through every
  outcome (success through a stand-in and through the real client, `busy`, `missing`, `lost`,
  `host_failed`, a refused short password, a stand-in that throws with the password as its message,
  no session, a supervisor, plain HTTP, another origin, an extra key, a refused SSID, a body over the
  limit, malformed JSON and a text body), and finds neither the password, its first 6 or last 8
  characters, nor the short password in any log call or answer, and no console call at all; through
  the real client the password appears once, in the line the host received.
- At most two host calls from the routes at once (`BOX_HOST_ROUTE_CALLS = 2`): a third answers 409
  `box_host.busy` without asking the host, a call frees its place however it ends, and a request
  refused before the host is asked takes no place. No host call runs inside a transaction or a write
  lock: tests take both while a host call waits.
- `boot.ts` builds `boxHostRequests()` (seam `boxHostRequests`) and mounts the routes after
  `mountBoxHealthApi`. A started server with no stand-in answers `GET /api/box/network` with
  `box_host.unavailable` `{ reason: "missing", detail: "ENOENT" }` on a machine with no
  `/run/waitron-box/box.sock`.
- On a mirror or a fenced box the read-only gate refuses the four POST routes with `node.read_only`;
  no exemption was added. Tests: `apps/server/src/box-host-api.test.ts` and
  `apps/server/src/box-host-api.join.test.ts`.

**A box that already holds Waitron, with its TPM or Secure Boot switched off:** the owner decided on 2026-11-03; see [Decisions and deliberate limits](#decisions-and-deliberate-limits).

**For later slices, from PR 1's re-map against main:**

- `bench/` is measured by no test or coverage glob, so the rig's rules live in
  `scripts/box/rig-contract.mjs` and `run.mjs` must stay a thin wrapper over them.
- `classifyDisk` takes a whole-machine observation, not one disk; `kind` has no `refuse-hardware`
  and gains `none`.
- The store's fixed entry points take no path, and there is no replace operation.
- The spec's `deploy/waitron.sh` line numbers have moved; the recipe pull request re-reads them.
- Slice 8's recovery-document files are gone (A1187 part 1 replaced them with the recovery pack);
  slice 8 re-maps onto `backup-recovery-pack-*.ts` and `recovery-pack-card.ts`.
- A lone disk whose attachment is `unknown` counts as internal; PR 3's decisions never erase one
  without something typed (D3). A Waitron disk whose two partition tables were both wiped reads as
  blank; the Linux observation adapter decides how to look for an encryption header in that case.

**For later slices, from PR 2's [re-map against main](../superpowers/plans/2026-11-03-b3-2-preboot-logic.md#re-map-against-main-on-2026-11-03):**

- The installation id in the recovery address must be a new per-disk value made at first start,
  never Waitron Cloud's `installationId` or the fiscal `installationIdentity` (re-map finding 7).
- Task 3.1's host service shows the publisher's state (PR 5) with its reason, because open, WEP,
  OWE and enterprise networks and the password cases get no Wi-Fi unlock in version 1.
- The address fallback widens `freezeLockedTarget`'s one-name rule for the recovery certificate
  and `decideLockedRequest`'s host rule together.

**For later slices, from PR 3's [re-map against main](../superpowers/plans/2026-11-03-b3-3-installer-policy.md#re-map-against-main-on-2026-11-03):**

- A950's [signed release file](../superpowers/plans/2026-11-18-a950-signed-release-file.md)
  uses Ed25519 with SPKI public keys and a PKCS#8 private key. Its signature covers the
  decoded UTF-8 JSON payload, including the source commit and the two published image
  digests. The B3 USB image can use the envelope with a payload of its own, including
  an installer compatibility number. The A950 release payload omits a host-protocol
  minimum and a new-installation flag. GitHub HTTPS vouches for the box script files
  fetched at the signed commit. Revisit signing those files when the key moves out of
  GitHub. The old Cloud-hold discovery adapter remains dormant.
- The installer survey passes the selected disk’s decoded venue tag separately and leaves
  `DiskObservation.nameTag` null.
- The write adapter re-checks the frozen disk's partition table and the disk's size before its
  first write, even after the initial size check.
- The rig cases `install`, `existing-stick`, `damaged-marker`, `two-disks`, `cut-header`,
  `remove-usb`, `disk-write-cut` and `network-fallback` join `RIG_CASES` with the runner that can
  run them.
- Slice 3's host service raises an alert on an installed box whose TPM or Secure Boot is off (the
  owner's decision of 2026-11-03). A disk marked as not locked gets no alert, only the line on Box
  status (A2511).
- The Linux pull request's translation file words `installer.waitron_found` when its `hardware` is
  set. Explain which disk issue prevents reinstallation while the installed box starts.
- The Linux pull request's translation file sets the erase word (the spec's «BORRAR»), passed as
  `eraseWord`. It is one word for both the Spanish and the English screen: a different English word
  would need the policy's option to change (for example, to a list of accepted words), not only the
  translation file (D7). That file also supplies the disk's model and size for the 60-second
  message.
- The network adapter reports `link` whenever a route appears, unasked. Otherwise a cable plugged
  in after the start is seen only at the first probe, a minute after the hotspot opens (two minutes
  in), and a join whose one
  probe is answered before the box has its address reopens the hotspot when the join's minute runs
  out. It never sends the installer an `online` it did not ask for: an `online` outside the
  network step, for example during the 60-second wait, stops the install as out of order
  (`sequence-invalid`), which is safe but ends the run.
- Every adapter result echoes the number of the request it answers: `online`, `clock-set` and
  `release-checked` carry the `requestId` of the `find-network`, `set-clock` or `download` decision
  that asked for them, and `join-result` carries the `joinId` of its `join`. In the installer's
  decisions, an answer to an earlier request that arrives after a newer one stops the install; in
  the network decisions, an answer to an earlier join is ignored. Join numbers start again at 0 in
  each new network state, so the adapter drops any join result left over from an earlier one.
- The boot adapter checks for the stick again just before restarting: a stick put back in after
  the policy has ordered the start is not seen by the policy (guard 3 then catches the restart with
  the stick in).
- On a refusal with no setting of its own (`sequence-invalid`, `usb-removed-early`), the status page
  still shows the firmware or disk size problem, beside the stop reason. The page's wording must not
  present that problem as the cause.
- Decisions recorded for review: a lone blank or Windows disk of unknown attachment needs the erase word (D3); a
  Waitron disk with a foreign encrypted partition is never erased unattended (D18); a typed venue
  name is compared after NFC normalisation, and the erase word exactly as typed (D7).

**For later slices, from PR 4's [re-map against main](../superpowers/plans/2026-11-03-b3-4-name-tag-wifi-copy.md#re-map-against-main-on-2026-11-03):**

- Slice 3's `tag.write` runs `planNameTagWrite`'s steps with `cryptsetup token import --token-id <n>`
  (`--token-replace` for a replace) and `cryptsetup token remove --token-id <n>`, never
  `--key-slot`, inside the host's one header-write turn (so no other header write runs at the same
  time). On "Token <n> in use" it reads the header and plans again. A step refused for lack of
  space is reported, because the plan does not estimate free space (D8).
- Slice 3 writes the tag at installation handoff and whenever the venue's name or Live state
  changes, and chooses which name it holds: the legal name the dashboard banner shows, or a trading
  name.
- Slice 1's recipe: `systemd-repart` v257, read in its source and not run, sets the LUKS2 label to
  the partition's label and sets no subsystem, so the `waitron-box-1` subsystem marker PR 1
  recognises needs its own step. The installed-image writer and header reader remain unbuilt;
  the disposable-header measurements are linked above.
- Decisions recorded for review: a name the tag cannot hold gets no tag, never a cut-down one
  (D4); a power cut while removing a doubled tag can leave one old tag readable until the next
  write (D7).

**For later slices, from PR 5's [re-map against main](../superpowers/plans/2026-11-03-b3-5-wifi-publication.md#re-map-against-main-on-2026-11-03):**

- Slice 3's host service publishes at every unlocked start, before it reports the copy state, and
  after every Wi-Fi change it applies or sees, with `decideWifiBootCopy` of NetworkManager's
  current settings; slice 2's installer publishes the first copy at handoff. Until then the state
  is `pending`.
- The durable pending intent on `@host-state` (the separate host mount inside the encrypted disk)
  is slice 3's, beside the live NetworkManager change it covers. Proposed (D11): it records only
  that a change began and ended, with no password, so it cannot replay an obsolete one and needs no
  key beyond the disk encryption that already holds `@host-state`. Its shape waits for the live
  NetworkManager change it covers, not for a way to test it: PR 1's store shows an `@host-state`
  record can be built and tested with an injected mount check.
- The host reports a live-network change and the copy's state as two outcomes, with recovery
  availability separately (spec §7.5), and treats Wi-Fi unlock as available only when the state is
  `current` (proposed).
- Rig checks: that the flushes keep a new copy and a removal through a power cut on the boot
  partition's real ext4; that no boot-loader-measured byte changes across publications; preboot
  with old, new, missing and corrupt copies after a cut at every step.
- `unlink` of a folder answered `EPERM` on macOS and `EISDIR` on Linux in the plan's probe
  (2026-11-03), so no box code may read a folder from `unlink`'s error.
- Decisions recorded for review: a `wifi.json.next` that is a symbolic link or not a regular file
  refuses with no write, where PR 1's store removes a leftover link, and an unsafe `wifi.json` or
  `wifi.json.next` refuses a removal too, so after a switch to cable-only an obsolete password can
  stay where preboot reads it until root clears the fault (D4); a file operation that throws while
  writing, flushing or removing is `io-failed`, before or after the rename, and any failure or
  mismatch during the read-back or the removal check, its own reads included, is
  `publication-unverified` (D8); every "no copy" answer removes the active copy, not only
  cable-only (D7); a failed step makes no clean-up (D8).
- The publisher works on paths, and `node:fs` on Node 26.13 offers no folder-relative calls
  (`openat`, `renameat`, `unlinkat`). So another process able to write in the boot root (root, on
  a box) that swaps `waitron-recovery` for a link or another folder between the publisher's checks
  and its writes redirects the write or removal there; a redirected removal can then answer
  `absent` with the old copy still under the boot root, and an unchanged copy answers `current`
  without reading the copy again. The finish-branch run-it review reproduced all four on real files
  with the swap injected into a file operation (2026-11-03): the new password written outside the
  boot root, an outside file removed, `current` over a different copy, and `absent` with the old
  password left under the boot root. Slice 3 must keep every other writer out of the boot root
  while it publishes, or the Linux adapter must use folder-relative calls.

**For later slices, from PR 6's [re-map against main](../superpowers/plans/2026-11-03-b3-6-disk-key-letters.md#re-map-against-main-on-2026-11-03):**

- The unlock adapter calls `diskRecoveryKeyPassphrase` on the gate's bytes, sends exactly those 71
  bytes to `cryptsetup` with `--key-file=-` and no newline, and zeroes them; it never sends a typed
  spelling. That LUKS reads standard input without stripping anything is a rig check.
- A refused text never reaches the unlock gate, so it starts none of the gate's waits.
- First start either reads `systemd-cryptenroll --recovery-key`'s printed text back with
  `parseDiskRecoveryKey`, or enrols `diskRecoveryKeyPassphrase` of its own 32 random bytes; both
  routes put the formatted text in the key slot as its passphrase.
- Slice 8's disk-key page is drawn by the host, and `apps/server` receives document bytes only (the
  parent plan's `DiskDocumentDeps`). Proposed: the host draws it with `formatDiskRecoveryKey`'s
  text and a QR code holding that same text, so `parseDiskRecoveryKey` reads a scan of it.
- The screen's words for the `letter` and `length` refusals, in Spanish and English, come with the
  preboot screen.
- The key-use record and the startup-fingerprint check before resealing wait for the encrypted
  installed root’s release-qualified startup route; B3-15 exercises virtual-TPM startup in the disposable development recipe.
- `disk-key.mjs`'s store (reading the record, and writing the key with `writeFile` and `rename`)
  and `wifi-record.mjs`'s reader check their folder and then use the file by path, so a root
  process can swap the folder in between. The installed host's Linux adapters must either open relative to
  the checked folder (`node:fs` on Node 26.13 has no such call, as PR 5's note says) or keep every
  other writer out of those folders while they are used; the Wi-Fi folder is the one PR 5's
  publisher writes, whose other writers PR 5's note leaves to slice 3.
- Decisions recorded for review: a typed text is read more widely than systemd's own normaliser
  (one with a hyphen missing still reads, since separators are ignored anywhere, and the screen
  re-forms it through bytes before `cryptsetup` sees it) (D3); the
  first unreadable character wins over a wrong count, and text over 4096 code units is refused
  unread (D4).

**For later slices, from PR 7's [re-map against main](../superpowers/plans/2026-11-05-b3-7-host-protocol.md#re-map-against-main-on-2026-11-05):**

- The development handler forwards `tag.write` through its installed Node adapter, up to 4096 characters, while retaining the clock's 700-character rule. The other host verbs still need their adapters. A handler without the tag module keeps its older unknown/request-invalid answers.
- Every connection's instance stops at `RuntimeMaxSec=15`. A join and a forget are meant to answer
  once the change has started (D8), so each exchange stays short; how long a scan takes on the
  box's radio, and a join with its address, are rig measurements.
- The Linux adapters are called as plain functions, never with `this` (the dispatcher reads each
  once and calls what it checked), so none may rely on `this`: an adapter that needs state takes
  it through a closure or a bound function.
- The host service holds the latest change, serialises changes (one at a time, `busy` otherwise)
  and publishes the boot copy after each, keeping the two outcomes separate in `network.read`.
- Nothing zeroes the Wi-Fi password end to end (PR 7's note above), so the host service and its
  adapters make no claim that it is wiped from memory unless a later pull request builds and tests
  that.
- `first-start.status`, in Task 3.1's list, is left to the installed first-start service: nothing
  defines its answer or reads it, because the host itself serves first start's failure page while
  Waitron is not yet running (spec §7.3 item 3). That pull request decides whether the request
  exists, and if it does, its answer and who reads it.
- Decisions recorded for review: the permission is named by the verb on the host, not carried on
  the wire, narrowing spec §8's "carries the person and permission" (D7); a join takes WPA2 and
  WPA3 personal networks only, so open, OWE and enterprise networks cannot be joined from Red (D9);
  `tag.write` takes no person actor, narrowing spec §8's "carries the person" (D6).

**For later slices, from PR 8's [re-map against main](../superpowers/plans/2026-11-06-b3-8-host-client.md#re-map-against-main-on-2026-11-06):**

- The installed tag duty adds one pending socket request to the routes' two and the clock side, whose concurrent count is still unmeasured. Recount the combined demand against `MaxConnections=4` and measure a fifth connection. Tag failures retry with the existing job backoff and are logged; a dedicated alert policy remains open.
- The socket's four connections (`MaxConnections=4`): PR 9's routes take at most two (its D7);
  what a connection over four meets is a Linux measurement, in PR 9's list below.
- CI's `bundle-smoke` builds and starts a server bundle carrying the host protocol, so an export
  `box-host-client.ts` uses that the module lacks fails that build (the plan's finding 13). The
  routes now call the client, but `bundle-smoke` requests none of them: it waits for
  `server.listening` and stops the bundle (`.github/workflows/ci.yml`, the job's two start steps).
- Network/screen forwarding still needs its Linux adapters and measurements against the client's 5- and 20-second waits. The tag adapter is a child of the existing shell instance, sharing its 15-second unit limit; the clock's 700-character rule stays.

- Open: the clock client still answers `lost` to a whole reply followed by a broken connection
  (the plan's D5). Its lines stay under 700 characters, so the shell handler reads them whole, but a
  later host could break the connection after answering; whether the clock client should read that
  reply too is undecided.
- Open: `upgrades/contracts.mjs` and `disk-key.mjs` select no package in CI when
  they alone change, though the server's bundle carries them (the plan's D11; the root-scope guard
  states this gap in its header).
- Decisions recorded for review: importing the module with a declaration in the server rather than
  `allowJs`, a package or a TypeScript twin (D1); `unsupported` and `invalid` as the client's own
  words (D3); reading a reply before a broken connection for B3's requests only (D5); the 5- and
  20-second waits (D6).

**For later slices, from PR 9's [re-map against main](../superpowers/plans/2026-11-06-b3-9-host-routes.md#re-map-against-main-on-2026-11-06):**

- The screen pull request (Task 3.2): English and Spanish words for `box_host.unavailable` (both
  reasons), `box_host.failed` (saying that after `lost` or `timeout` a change may still have
  happened), `box_host.busy`, `box_network.busy`, `box_network.no_wifi`,
  `box_network.not_saved`, `box_network.password_invalid` (per `keyMgmt`) and
  `box_network.join_connection_insecure`; keeping a read's and an action's failure apart on one
  screen (the parent plan's "preserved action failure across read recovery"). When a real box
  refuses a join with `box_network.join_connection_insecure` (a box with no certificate, or a page
  not opened over HTTPS), the page says what failed and keeps the choices it offers in view,
  per CLAUDE.md's refusal rule. A dev stack whose box has no certificate answers every join with that code.
- The Linux and kiosk pull requests: the box's own screen must open Waitron over HTTPS with the
  box's certificate authority trusted, or its manager cannot join Wi-Fi from it (PR 9's D6).
  Measure what a connection over `MaxConnections=4` meets, and whether the client reads it as
  `lost` (for a join, a false "a change may have happened"); whether the clock side ever holds more
  than two connections (a read started after a set clears the cache, PR 9's re-map finding 11); and
  how long handler instances outlive the client's timeout (up to `RuntimeMaxSec=15` against a read's
  5 seconds), which lets the routes' two places and the socket's four drift apart (PR 9's D7).
  `EACCES` on a real box reaches the screen only as `box_host.unavailable`'s `detail`, so a box
  whose app is not in the socket's group looks like a box without the service.
- Open: whether a fenced physical box needs Red (today the read-only gate refuses its network
  changes; an exemption would be a row in `READ_ONLY_EXEMPTIONS`). The SMTP and bucket settings
  routes take credentials over any connection, where the join refuses one that is not encrypted.
- Decisions recorded for review: reads under `system.manage`, with the person as actor (D2); the
  answer table (D4); the protocol owning the password rules, with the route naming the field (D5);
  the join's encrypted same-page connection (D6); two places, refused rather than queued (D7); no
  socket-path setting (D8); no read-only exemption (D9); no server-side change log (D10).

**Left open by PR 1's review (#2370):**

- Another process running as the same user can create a recorded file or pid file path before the
  step makes it (or any time before cleanup, if the step never makes it), and cleanup would then
  delete it. Stated in `scripts/box/rig-contract.mjs` and the plan; the Linux rig decides whether a
  separate user or folder closes it.
- The Linux cleanup adapter must check that a VM's process is the one this run started, and that a
  mount at a recorded target is one this run made, before stopping or unmounting it. The library
  cannot check either.
- Each VM boot needs its own pid file path: recording the same path twice is refused.
- If the code holding the disk key calls the store again and that inner call is refused, the outer
  call reports `consumer-failed`, not the inner reason (the store never passes a consumer's error
  through, because it may hold the key).

— Box status scans, joins and confirms forgetting saved Wi-Fi; release gates remain; design approved with changes; [six-slice plan](../superpowers/plans/2026-10-26-b3-usb-installer.md). The owner authorised the build on 2026-11-01, one pull request at a time; (#2370) adds three host libraries under `scripts/box/`. PR 2 (#2423, [plan](../superpowers/plans/2026-11-03-b3-2-preboot-logic.md)) adds the preboot unlock gate with the proposed 2/4/8/16/32/60-second wait, the locked-mode redirect decision and the Wi-Fi record reader under `scripts/box/`. PR 3 (#2426, [plan](../superpowers/plans/2026-11-03-b3-3-installer-policy.md)) adds the installer's decisions and its network fallback decisions under `scripts/box/`. PR 4 (#2430, [plan](../superpowers/plans/2026-11-03-b3-4-name-tag-wifi-copy.md)) defines the name tag (a LUKS2 token of Waitron's own type), its decoder, the finder and a write plan, and the Wi-Fi boot copy's writer and its write-or-why-not decision, under `scripts/box/`. PR 5 (#2432, [plan](../superpowers/plans/2026-11-03-b3-5-wifi-publication.md)) adds the Wi-Fi boot copy's publisher under `scripts/box/`: it writes the copy through a flushed staging file, removes it on every "no copy" answer, refuses an unverified boot mount or an unsafe folder or file name with no write, and reports the copy's state. PR 6 (#2433, [plan](../superpowers/plans/2026-11-03-b3-6-disk-key-letters.md)) adds the disk recovery key's conversion between 32 bytes and systemd's 64 letters, and reading a typed key back, under `scripts/box/`. PR 7 (#2474, [plan](../superpowers/plans/2026-11-05-b3-7-host-protocol.md)) adds the box host protocol under `scripts/box/`, whose request writer and reply reader PR 8's client calls (its answer function is called by nothing yet): seven of B3's requests as checked one-line requests with an ids-only actor, their checked replies, and an answer function that calls injected adapters and never puts a Wi-Fi password in a reply, a log entry or another adapter's argument; the clock requests stay on slice 9b's shell handler. PR 8 (#2495, [plan](../superpowers/plans/2026-11-06-b3-8-host-client.md)) adds the server's client for those seven requests in `apps/server/src/box-host-client.ts`, called by nothing until PR 9: typed answers, never a throw, and a box with only the clock handler read as not taking them. PR 9 ([plan](../superpowers/plans/2026-11-06-b3-9-host-routes.md)) builds it in `boot.ts` and answers six of those requests through routes behind `system.manage`, with the signed-in person as the actor; the development name-tag duty is now bound. The [host network read](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-b3-19-network-status.md) connects the protected API to the installed NetworkManager. Installed host scan/join and restart-persistent boot-copy publication are implemented by [Wi-Fi host slice 1](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-b3-wifi-host.md). [Wi-Fi host slice 2a](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-b3-wifi-host-reconcile.md) adds forget and reconciles the boot copy at startup and after operations. [Wi-Fi host slice 2b](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-b3-wifi-host-monitor.md) observes outside NetworkManager changes through the existing worker. [Box status controls](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-b3-wifi-controls.md) scan, join and confirm Forget through that API. Real adapter/restart/power-cut qualification remains open. The [development recipe](../../bench/box-installer/README.md) installs LUKS2 with five btrfs areas, retains its recovery key and seals to a virtual TPM. Its first disk boot requests a restart with Docker stopped; two subsequent chip-unlocked boots must remove the empty password and reach setup. The rig independently tests the retained key. Setup offers Prepare/Live/existing and refuses Demo. It returns through the firmware's one-time boot choice after 15 seconds; keys pause it until 120 seconds without typing. `existing-stick` completes Prepare, waits for the server's startup counter to clear, then requires a continuous USB-to-disk return, unchanged target hash before installed startup, unchanged chip seal and `/health`. Signed boot/Secure Boot, other-stick and missing-container checks, failure/recovery screens, key sheets, update resealing and physical-device qualification remain release gates. This development cut claims no theft protection. No setup codes: the owner closed W60's first-claim concern. Remaining mode work: no same-box re-setup of Live/restored production venues, and installed-box choices bound to deployment state. Explicit production setup now refuses Demo/Prepare at the route. Every sheet repeats the disk key. Owner ~13:45/~14:00 answers settle locked redirects and the minimal unencrypted normal Wi-Fi copy, with theft/password-change guidance and cable/local fallback; no recovery SSID/hotspot. Android Chrome controls are UNVERIFIED / NOT RUN; historical constraint failure holds the affected trust design/release for requalification. Build/API and hardware gates remain.

## Bundle: Qualify clock confirmation through remote access

1 entry, size M. Its text is unchanged from the index it came from (backlog review, 2026-11-06).

- **A future cloud or proxied primary needs its own clock-witness rule.** Today a venue has no
  cloud primary. Qualify how a future one distinguishes its own device from remote devices
  (design §4.9 h, point 3). Left open by A798-B slice 9 (#2025).

## Bundle: Remaining bucket-copy limits

1 entry, size S, needs a physical box.

- **The bucket copy through an internet outage has not been measured on a physical box.** The
  runs so far were in Docker's Linux machine: sales through the real route at an assumed rate
  ([16 November](../developers/testing-guide.md#local-level-0-growth-at-a-stated-counter-sale-rate-16-november-2026)),
  and made-up writes
  ([18 November](../developers/testing-guide.md#a-start-or-a-restart-of-litestream-during-an-outage-on-linux)).
  Not measured: a physical box's own disk, a venue's real rate of sales, an outage of a venue's
  own line, and the side file reaching a box's 256 MiB limit.

## Decisions and deliberate limits

- **The box's Docker versions change only when a Docker fix matters to a box, or before a minor version
  of containerd would be skipped** (watcher, 2026-12-29, A2412).
  [How](../operations/release.md#change-the-boxs-docker).
- **A live restaurant that opened after a Go live, and then fails at every start before the box
  has deleted `go-live/swap.json`, cannot be restored from a backup on that box (A2370; watcher,
  2026-12-27).** Practice is
  deleted once live has run for two minutes with its time confirmed. The restore command refuses
  (`apps/server/src/restore-command.ts`) while `go-live/swap.json` is there. The box deletes that file
  last, so a disk that does not let go of practice's keys makes the refusal last longer. A backup
  can be restored on another box, and an upgrade to a corrected version is allowed on this one
  (`assertNoGoLive`, `scripts/box/upgrades/host.mjs`).
- **Dashboard on the box’s own screen (A2516, owner, 27 December 2026, “Yes, as drawn (Recommended)”).**
  To save or choose a file, print from the browser or open an outside link, scan the code
  with your phone. Waitron printers still print as usual. Make the recovery pack on another
  device. The box’s Dashboard shows replacement sign-in codes for copying by hand
  (watcher, 27 December 2026, 18:19).
  The box’s Dashboard offers a new problem report only when it can be saved. You can preview it
  there but cannot download it (watcher, 27 December 2026 at 19:30 and 19:49).

- **Waitron Cloud keeps no spare of a restaurant's master key (owner, 2026-12-24 18:01,
  "No spare (Recommended)", replacing that day's 13:17 "Cloud can hold a spare").** Waitron holds no
  restaurant's certificate or payment keys: "so we're storing somebody else's secrets, which makes us
  a target for hackers, no?" (owner, 2026-11-21). A spare would open both. If the box, any spare box
  and every copy of the master key (printed, downloaded or copied) are lost, the copies cannot be
  restored.
  The Recovery pack card and the guide suggest a second printed pack kept somewhere else (A2380).
  Cloud can read the database in the daily copies sent to it, because it holds that database's key;
  the certificate and the payment keys in them open only with the master key. See
  [A1323](#a1323-one-master-key-for-the-venue).
- **A1743. Changing a joined spare’s configured origin requires rejoining** (watcher, 2026-12-01).
  The packaged spare keeps its per-box name through ordinary LAN address changes. After an
  explicit origin change, the main keeps the old address in its signed list. In the HTTPS probe,
  the spare answered on its new port and the main’s next start waited with sales closed
  (`~/waitron-campaign-e/receipts/a1742/spare-address-probe.log`). An automatic update would need
  the boxes to agree on a new signed list while keeping their backup copy current. Use the
  [deployment guide](../../deploy/README.md#the-boxs-environment--deployenv) to recover or to
  remove and rejoin the spare with the new origin.

- **Keep the recovery-key fingerprint in backup status** (owner, 2026-09-25). `backup-supervisor.ts` shows the first eight hex characters of its SHA-256. A reader of that status can compare a guessed key against it.

**A branch install does not clear Docker's build cache (owner, 2026-11-09).** `docker builder prune` also deletes what other software on the machine left (`deploy/README.md` says so where it describes clearing the cache by hand): "no — the step is dropped and `deploy/README.md` stays as it is."

**The server does not refuse `WAITRON_VENUE_DIR` outside development (owner, 2026-11-09).** A box never sets it because the deploy files never name it (guarded by `scripts/deploy-image-env.test.ts`); the variable is listed as a development setting: "the server does not refuse the variable outside development; it is listed as a development setting."

- **A950, step 1b (watcher, 2026-11-18 22:47; kept by the watcher 2026-11-24, not asked).** A numbered install that
  keeps venue data refuses an older release. A confirmed reset may choose an older signed
  release because the wipe discards that data. Fresh and reset installs keep their retained
  verifier and keys. A checked numbered upgrade refreshes both before Apply. A release
  that rotates one key must be signed by a key in both sets. In `scripts/waitron-sh.test.mjs`, “uses both
  signed %s digests in the environment file and during Compose pull and startup” checks the
  two Compose image variables. “checks a release on a provisioned development box and passes
  the signed digests into its upgrade” covers the two arguments used by the checked upgrade.

<a id="one-steady-clock-helper-instead-of-hand-written-clock-step-back-guards"></a>

### Clock reads that keep the wall clock (steady-clock helper, owner 2026-11-01)

**Ask (owner, 2026-11-01, answering #2331):** timers, throttles and watches measure elapsed time on
a steady clock rather than guarding by hand against the wall clock stepping back; each site keeps
its own rule.

**Decision:** in-process waits measure elapsed time on the steady clock. The rows below are saved
dates, a heartbeat shared between processes, orderings, calendar time or declared limits, sorted on
2026-11-23 from each row's rule as the table states it, not by running anything, and keep the wall
clock. The sign-in/account limiter families are outside this inventory; the persisted PIN helper
exception is recorded under
[Steady clocks and persisted sign-in failure times](#steady-clocks-and-persisted-sign-in-failure-times-2026-11-16).

#### Inventory scope

Source inspection on 2026-11-16 at `99a2f741c6694f5b8914bcdf47fd863e341c12d1`, not runtime
verification. Reproduce the source search with
`git grep -n -i -E 'went backwards|step(s|ped)? back|backward' -- apps packages scripts ':!*.test.*' ':!*.spec.*'`.
Multiple guards in one file share a row. The original first slice accounted for
`pin-throttle.ts`, `password-throttle.ts`, `account-rate-limit.ts` and `enrol-rate-limit.ts`, and
the printing slice for `printer-probes.ts`, `printer-bluetooth-commands.ts`,
`apps/print-agent/src/server-ca.ts` and `linux-devices.ts`, and the pairing slice for
`pairing-mode.ts` and the discovery window in `print-api.ts`.
The server's discovery reports now use the steady clock as well (`discovery-listing.ts`).
The tables account for the remaining matched files and exclusions.
This search does not discover every timer: split-line wording and guards with other words can be missed.

Already-steady readers such as `apps/server/src/live-operation-rate-limit.ts` and
`packages/provisioning/src/first-setup-owner.ts` call `performance.now()` directly and are outside
this search.

The unrestricted root search, with the same test exclusions, also matches documentation,
`CLAUDE.md`, `.github/workflows/ci.yml`, `deploy/README.md` and `deploy/waitron.sh`. These describe
history, policy, version ordering or backward compatibility, not additional elapsed-time guards.

#### Other code sites that keep the wall clock

**2026-11-21, os13:** the card refund resend check below now lives in
`resolve` in `apps/server/src/tender-refund-sends.ts`, for both bill and receipt refunds.

These rows keep the wall clock. A persisted date, ordering invariant or calendar rule is not made
process-relative by replacing its clock read.

| Source and function/site | Rule read in the current code |
| --- | --- |
| `apps/server/src/alert-sources.ts` (`undeliveredInvoice`) | The unclaimed alert waits while the queued A4 timestamp is less than two minutes from now in either direction. For a timestamp at least two minutes ahead it reports now. |
| `apps/server/src/backup-schedule.ts:68–75` (`longestFireAheadMs`) | Bound an interval fire by its interval; a calendar fire by the longest allowed weekday gap plus 25 hours. Supplies a calendar schedule's backward-step bound and, for both kinds, the bound on a deadline resumed from the saved Cloud copy; not an elapsed-clock read itself. |
| `apps/server/src/backup-status.ts` (`freshness`, `isOverdue`) | Judge the newest own archive no more than `staleAfterMs` ahead. If none qualifies, report stale; otherwise stale when its age exceeds that threshold and a day has passed since the next planned backup after it (a copy stored within an hour before a planned time counts as that one); if that planned time cannot be worked out, the age decides alone. Archive mtimes are storage evidence, not process timestamps. |
| `apps/server/src/backup-sweep.ts` (`createBackupSchedule`) | A calendar (wall-clock) schedule holds a computed fire fixed while sleeping and recomputes it when now precedes computation and the fire exceeds `longestFireAheadMs`. An interval schedule waits on `steadyNow` and is not a wall-clock row. On startup with Cloud enabled, either kind recovers a future deadline from the saved Cloud capture within that same bound. |
| `apps/server/src/bill-refunds.ts:534–546` (refund recovery) | Resend only after lookup says none, outside the background loop, with provider support and age at least zero and strictly below its resend window. A persisted first send ahead of now prevents resending. |
| `apps/server/src/cloud-archive-target.ts` (`pendingExpired`) | Cloud follows the shared backup schedule since jr10. After a failed publication, abandon a pending capture at age at least one day or more than one day ahead. |
| `apps/server/src/content-suggestion-runner.ts:163–170` (`step`) | Close a stored job as expired at age at least 24 hours or more than 24 hours ahead; otherwise it can continue to occupy the active run. |
| `apps/server/src/invoice-delivery.ts` (`queuedA4Print`, `claimLapsed`) | A queued office test page or invoice print job need not wait for the clock to reach its creation time. Its claim has lapsed at 60 seconds old or more than 60 seconds ahead. |
| `apps/server/src/join-requests.ts:33–58` (`lapsedAt`, `sweepLapsed`) | Delete pending requests strictly older than 15 minutes or strictly more than 15 minutes ahead; endpoints survive. These are persisted request dates. |
| `apps/server/src/order-drafts.ts:1397–1426` (`takenOverFrom`) | Find latest takeover by append-only event `rowid`, not `created_at`; a backward clock must not reorder ownership history. Ordering, not a timer. |
| `packages/fiscal-verifactu/src/certificate-record.ts:39–66` (`recordInstall`, `installsOf`) | Persist installation time as the greater of writer time and previous installation plus one millisecond. Keeps latest-install order across steps and node changes; not a wait. |
| `packages/fiscal-verifactu/src/clock-corrected-incident.ts:27–43` (`recordCorrected`) | Before recording the next clock alert, mark each earlier open alert handled no earlier than its own detection, using the maximum of its date and the new detection. Persisted incident chronology. |
| `packages/fiscal-verifactu/src/drain.ts:87–99,460–468` (`retryDue`, `claimStale`, `readGate`) | Retry at/before now or beyond the one-hour maximum backoff. Abandon a claim strictly over five minutes old or strictly more than five minutes ahead. A flow-control gate beyond its declared AEAT wait is reset and stored as one full wait from now, not sent immediately. |
| `packages/fiscal/src/clock.ts:84–103,162–174` (trusted clock) | Reload compares wall time with saved anchor: negative delta reports a jump and carries zero elapsed time; otherwise carries wall delta. Subsequent negative monotonic delta clamps to zero. A newly trusted time may move backwards. Already uses injected steady time; retain date/confidence semantics. |
| `packages/identity/src/account-action.ts:34–44,160–175,200–208,289–296,363–370` (`latestLiveExpiry`, action readers/sweep) | Reject/delete an unused action whose expiry exceeds now plus its purpose TTL (invitation 24 hours, reset/email change 30 minutes), as well as the normal expiry checks. Tokens/codes live in the database; this is distinct from request spacing. |
| `packages/identity/src/google-oidc.ts:13–17,51–66,100–110` (`latestLiveExpiry`, state issue/consume) | Sweep states expiring before now or more than ten minutes ahead; consumption requires a future expiry no later than that bound. Persisted one-use state. |
| `packages/identity/src/management-session.ts:11,73–75` (session validation) | Refuse `management_session.expired` when absolute distance from persisted last-seen time exceeds 30 minutes; equality is allowed. |
| `packages/identity/src/passkey.ts:45–46,112–115` (challenge consumption) | Refuse `passkey.challenge_expired` when age exceeds five minutes or stamp is more than one minute ahead. Persisted challenge, not this slice; #3528 is separate work. |
| `packages/identity/src/profile.ts:188–211` (TOTP enrollment completion; its lifetime is `TOTP_ENROLLMENT_TTL_MS` in `sign-in-challenges.ts`) | Require a persisted enrollment expiry after now but no later than fifteen minutes ahead, plus the person/id match; a missing or refused enrollment leads to `totp.setup_expired`, a wrong code to `totp.invalid`. |
| `packages/payments/src/reconciliation-schedule/derive.ts:104–166` (`derive`, `claimLapsed`, `retryDue`) | Reclaim a running ledger row strictly outside ±lease; retry at/before now or beyond `longestWaitMs`. Both feed the due-work list; stored dates remain shared inputs. |
| `packages/payments/src/reconciliation-schedule/duty.ts:36–42` (`PeriodDuty` bounds) | Declares parked retry and maximum re-sweep intervals used to judge a stored successor due time. Contract prose tied to `run.ts`/`derive.ts`, not another clock reader. |
| `packages/payments/src/reconciliation-schedule/run.ts:174–184,235–240` (`runOne`, `longestWait`) | Clamp a successful duty's requested re-sweep to the maximum of last backoff, parked retry and declared re-sweep. Without that clamp, the reader would treat it as a backward-step retry at every tick. |
| `packages/printing/src/runtime.ts` (`dueNow`, drawer expiry, invoice selection) | A document claim strictly older than its 60-second lease or strictly more than 60 seconds ahead is reclaimable. Stale drawer jobs end without replay. An ordinary document whose next retry lies more than 60 seconds ahead is due. Only the invoice adapter can claim a receipt linked to an invoice delivery, and only while that delivery is queued. |
| `packages/store/src/venue-holder.ts:37,79–87` (`isVenueHolderFresh`) | Heartbeat is fresh only strictly within ±30 seconds; either endpoint is stale. Heartbeat is a cross-process file rewritten by the holder, not process-local state. |
| `packages/venue-service/src/hours-occurrences.ts:28–44` (`localTimeOccurrences`) | Return every UTC occurrence of a local minute: zero in a spring-forward gap, two in a backward zone-offset change. Calendar calculation, not a duration guard. |
| `packages/workforce/src/chain.ts:109–118` (record writer) | Clamp recorded time to the stored chain high-water mark, then truncate to whole seconds for both storage and hash. Historical chain ordering, not elapsed time. |
| `scripts/box/installer-network.mjs:99–106` (`nextNetworkStep`) | Refuse `installer_network.event_invalid` with `time-backwards` when event `atMs` precedes current state `atMs`. Pure state-transition input ordering; keep its event contract. |
| `scripts/box/installer-policy.mjs:73,458–464` (`nextInstallerStep`) | Refuse `installer.event_invalid` with `time-backwards` for the same decreasing event-time input. Not an in-memory sign-in limiter. |

#### Related descriptions and excluded matches

**2026-11-25:** The Dashboard description of `latestLoadFailed` is now in
`BackupSettingsEvidence` in `apps/dashboard/src/api/backup-api.ts`.

| File(s) from the source search | Classification and rule/meaning |
| --- | --- |
| `apps/dashboard/src/api/client.ts:2225–2227` | Backup-evidence interface description: latest load failure is ordered by recording order, not wall dates. Server implementation is `apps/server/src/backup-settings-evidence.ts`; no duration guard here. |
| `apps/dashboard/src/i18n/alert-messages.ts:289–291`; `packages/fiscal/src/errors.ts:10–12` | Wording/type declaration for the trusted clock's backward-jump report; associated with `packages/fiscal/src/clock.ts`, not two extra guards. |
| `apps/server/src/guide/en/box-status.md:256–260` | Staff guidance for management sessions ending on steps larger than the 30-minute idle bound; describes the persisted session rule above. |
| `apps/dashboard/src/i18n/strings.ts:458,4849`; `screens/dashboard-sales-screen.ts:59,291–296,330,497`; `screens/orders-screen.ts:48,191–203` | Three false positives: reversed From/To ranges and wording. No system-clock step. Paths beginning `screens/` here are under `apps/dashboard/src/`. |
| `apps/dashboard/src/widgets/content-translations-window.ts:120–157` | False positive: native text-selection direction preserved across updates. |
| `apps/till/src/till-app.ts:3087`; `apps/till/src/widgets/till-shell.ts:107` | Two false positives: menu navigation/layout stepping back, not time. |
| `packages/adjustments/src/dashboard/adjustment-report-screen.ts:207,352–363,1081–1089`; `packages/adjustments/src/dashboard/strings.ts:107,273` | Two false positives: reversed report dates and their message/layout. |
| `packages/ui/src/components/wt-data-table.ts:966–976,2902–2905` | False positive: Shift+Tab focus direction. |
| `scripts/published-image-env.sh:31–45` | False positive: do not publish a version/tag backwards after misreading registry failure as absent image. |
| `apps/server/src/testing/hour-test-clock.ts:11–42` | Test support: reject negative/non-finite advancement and move wall and monotonic fakes together. Not product timing despite surviving the filename exclusions. |
| `packages/venue-service/src/testing/clock-change.ts:3–12` | Test support: locate real zone-offset transitions; backward repeats local minutes. |
| `scripts/host-clock-measure.sh:141–154,440–460` | Host measurement support: exercise backward setting and inspect timesyncd's saved clock file. No product guard; do not run it. |

<a id="a1268-part-2-pair-a-persons-entries-by-write-order-after-a-backward-clock-step"></a>

### A1268 part 2 correction validation after a backward clock step

The owner chose to fix correction validation and keep event-time pairing. See the
[workforce decision](workforce.md#a1268-corrections-after-a-backward-clock-step).

### The bucket copy takes one full copy a week (2026-11-18)

Owner, 17 November 2026, 23:18 (picker, "Full copy"): "Weekly, two weeks kept (Recommended)". It
replaces the 23 September 2026 decision "One full copy a day, and a 7-day history window". The box
uploads its whole database to the bucket once a week (Litestream times it at Monday 00:00 UTC,
computed from its source, not run) and keeps sending changes in between
(`packages/stream/src/litestream.ts`, `interval: 168h`, `retention: 335h`). From a generation's
fourth full copy (its third Monday one) it holds two full copies, the older one to two weeks old.
Before that it also holds the copy made when it opened: up to three copies, the oldest up to three
weeks old. The run-it review of this change saw those counts on a compressed run of Litestream
0.5.18, not at the real values.

One other window stays at a week: a generation the box has left is deleted after a week untouched
(`PRUNE_WINDOW_MS`, `packages/stream/src/supervisor.ts`). A second, which listed a recovery pack
under an older key as worth keeping for at least a week after the key changed (`BUCKET_COPY_KEEP`),
went in A1323 PR 9a (2026-12-01), when the Backups card stopped giving a date after which an older
pack may go. The plan moved these to two weeks. The review
found nothing in the owner's answer that asks for it, and with them data would stay in the bucket
about five weeks, past the 30 days
[adviser question P4](../compliance/2026-11-06-adviser-questions.md) proposes. As built it can
stay about four weeks (28 to 29 days, a day or two inside P4's 30; one missed Monday pass goes past
it): up to three in a generation, then 7 to 8 days once the box leaves it (computed, not run).

One cost is a longer restore from the bucket: it downloads up to a week of change files on top of
the full copy. See the 18 November 2026 measurements and their limits in
[the plan](https://github.com/clintongormley/waitron/blob/28f9998ef84db3fb671b1e59a7a5916b0d317da4/docs/superpowers/plans/2026-11-18-weekly-full-copy.md#step-1-results-run-2026-11-18-0151-to-1120-cet).
Lane M's report names another cost: a damaged change file blocks restoring past it for up to a
week, not a day, and the scheduled backup is the fallback.

A spare follows with the same settings (`packages/stream/src/follow.ts`), so a spare catching up
from scratch also reads up to a week of change files.

The owner's idea of comparing hashes so that unchanged data is not uploaded again is not built.
Lane M measured that one day's trading touched 11,126 of 11,926 fixed 1 MiB pieces of the database
and recommended dropping it from this item; the owner set content-named pieces aside to revisit
after time-ordered ids and real venue measurements (17 November 2026, 23:16 and 23:19, recorded in
[setup.md](setup.md)).

### Local-copy growth uses the existing backup and disk warnings

The watcher decided on 16 November 2026, after the two Claude run-it reviews, to keep the existing
bucket-behind and low-free-space warnings rather than add a local-copy size scan and sentence.
The size sentence would arrive after the bucket warning and add no remedy or cap. The proposed
implementation was discarded before publication. The
[Linux measurement](../developers/testing-guide.md#local-level-0-growth-at-a-stated-counter-sale-rate-16-november-2026)
establishes growth,
not whether the low-free-space warning leaves enough time during a long outage; no such timing
qualification is claimed.

### Writes after the reserved final stream stop (2026-11-16)

The shutdown reserve gives Litestream its configured 4.5 seconds within the eight-second
process deadline, with a 100 ms scheduling allowance. Since 28 December 2026 (A2568) an upgrade's
stop has a 25-second deadline, with the same 4.5 seconds and allowance kept at its end. A blocked
event loop can still delay the timer. HTTP admission stays open through `stopWork`: requests or late duties that commit after
the reserve point can miss the final upload. Request fencing and listener reordering remain
outside this change. Claude reviewed the plan twice; the watcher cleared this smaller route
and its stated limit at 19:37 on 16 November.

### Steady clocks and persisted sign-in failure times (2026-11-16)

The first sign-in/account slice uses a shared `steadyNow` for process-local elapsed waits.
`pinThrottleIdle`, `pinThrottleUnlockAt` and `pinThrottleRetryAfterSeconds` retain their wall-clock
meaning: `handover-emergency-api.ts` uses them with failure timestamps stored in `node.db` across
restarts. Do not convert those persisted values to process-relative time.
`first-setup-owner.ts` uses its steady clock for
five-minute password proofs. [Plan and changed checks](https://github.com/clintongormley/waitron/blob/28f9998ef84db3fb671b1e59a7a5916b0d317da4/docs/superpowers/plans/2026-11-16-signin-steady-clock.md).


- **Only the bucket copy's Test and Save on the Backups screen delete their test file the way the
  daily clean-up does, several files in one request** (campaign watcher, 2026-11-16 12:51, lane B
  questions.md, PROBE-BATCH-DELETE). A provider that refuses that request with any answer but 501
  is refused there: a 403 as `access_denied`, anything else as `batch_delete_refused`
  (`settingsBucketProbe` in `apps/server/src/stream-api.ts`). The copy's start, its daily recheck
  and the spare's check keep the one-file delete: a refused check at the copy's start is retried
  until it passes, so such a bucket would get no backups at all, and the recheck would mark a
  working copy's bucket unusable.
  A bucket saved before this check, on such a provider, keeps copying, and each daily clean-up
  that has old files to remove still fails (`stream.prune_failed`). Kept by the watcher 2026-11-24, not asked.
- **The Tax agency row on Box status shows the oldest unsent record's time ("Unsent since"), not
  when sends began failing** (campaign watcher, 2026-11-15 02:28, lane C questions.md; #3266).
  Nothing stores when sends began failing, and an incident's open time would cover only part of what
  raises the unsent notice (a failure marked on one record raises it with no incident open). The
  record's time is true in every case the notice shows. It is the same record time the bell's
  delayed-sending alert and Fiscal filing's "Oldest waiting" read, though over more records: stopped
  and held ones count too. Kept by the watcher 2026-11-24, not asked.

The watcher retained invoice-delivery status’s existing claim-expiry transaction and its 507 refusal
on 15 November 2026 at 06:10 in Lane K’s `questions.md`.
A later watcher clearance at 13:12 supersedes that limit for status reads with no expiry due;
see the [remaining-read plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-full-disk-remaining-reads.md).
Due expiry and floor reconciliation keep their write paths.

### Retry after a full-disk stop

On the full-disk recovery page (`storage.disk_full`), the box retries after five minutes
without a page visit, report download or form submission. The page has no **Try again** (A2555).
A refusal before startup (including `reset.space`), a saved fiscal stop or an incomplete
discard of a restore still needs a manual retry; the page for `reset.space` has **Try again**, which
starts the box and tries the reset again. A numbered release whose failure needs another version does
not retry on the timer either ([which causes](../../deploy/README.md#when-the-app-will-not-boot)). The watcher cleared
[A2501](../superpowers/plans/2026-12-27-a2501-retry-start.md) on 27 December 2026 at 08:44
and clarified failed discards at 09:07 in lane H’s questions.md. This supersedes the manual
retry limit the watcher recorded on 15 November 2026 at 02:18. See the [full-disk plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-full-disk-words.md)
and the same-folder reboot case in `apps/server/src/start-full-disk.e2e.test.ts`.

The bell retries the module staff-notice check on its next read. The Box status page's separate
outbox detail, box/clock sources and device-specific printer checks do not feed that alert.
The watcher cleared this canonical module read at 02:18; this leaves the additional Box status
notes on that page.

### The bucket client's limits (A44, #676)

Recorded as limits by the campaign watcher on 2026-11-11 (A1508); kept by the watcher 2026-11-24, not asked.
`createS3ObjectStore` gives a request up when it has had no reply 30 seconds after it started
(`BUCKET_IDLE_MS`, `packages/stream/src/s3-client.ts`). An answer whose headers arrive within three seconds and whose
body then stalls is not bounded by that limit, only by its caller cancelling the call
(`packages/stream/src/s3-store.cancel.test.ts`), so a call nobody cancels can still wait on it;
the idle limit is per request, not per call, so a listing of many pages, or a bucket
answering each request just inside the limit, can take longer; a bucket that takes more than 30
seconds to answer a request whose body is already sent, such as a delete of 1,000 keys, is cut off;
Amazon S3 answered one delete of 1,000 tiny keys in 1,040 ms on 2026-10-14 (A538-10), and other
providers, and larger or busier buckets, were not measured; and the idle limit's tests run the
handler's below-6,000 ms path, while its production path was measured by hand, not by a test.
On the settings screen, Test and Save each give the storage and customer-key checks together
one minute. Both stop when the browser drops the request (`PROBE_LIMIT_MS`, `apps/server/src/stream-api.ts`).
A check cut off this way, even during its clean-up, can leave its one test object in the bucket,
under `waitron-probe/` inside the configured prefix, since its clean-up runs under the same signal
(`probeBucket`, `packages/stream/src/probe.ts`; `prepareBucketEncryption`,
`packages/stream/src/sse-c.ts`).

### Quiet-box backup read limits

The owner approved [#2524](https://github.com/clintongormley/waitron/pull/2524) for landing on 2026-11-07: a quiet box reads the bucket every ten minutes and Litestream checks for old pieces every five minutes. This accepts up to ten minutes before a quiet box notices a failed bucket, displays an upload its change tracker missed, or starts a daily bucket check after it is due. Old level-0 pieces can stay listed up to five minutes longer.

- **What the box does when its clock is wrong (owner, 2026-11-06, for slice 9c and A1407).** Setting the clock from an accepted source counts as confirming it, so trading carries on, and records dated in the future beyond the margin are flagged for correction. AEAT refusing the latest record as too far in the future stops trading until the clock is reset. Any accepted source showing the clock outside the margin stops trading until it is corrected, and AEAT disagreeing during normal trading is such a source. A start with no internet whose latest record is in the future beyond the margin needs the time confirmed first. Being unable to reach AEAT never stops trading. The margin is one minute. A box whose time service says it is in sync raises an alert rather than stopping when AEAT disagrees.
  - **Superseded in part (owner, 2026-11-10, A1420).** "Being unable to reach AEAT never stops trading" is replaced by: AEAT is not asked at a start; on a box that files records, a start whose time service is not synchronised takes no payment until two devices agree with its clock or a person confirms or corrects its date and time. "A start with no internet whose latest record is in the future beyond the margin needs the time confirmed first" is replaced by: every start with no internet needs its time confirmed first, wherever its latest record is. "A box whose time service says it is in sync raises an alert rather than stopping when AEAT disagrees" (never built) is replaced by: a box whose time service is synchronised is trusted; its start is confirmed without asking AEAT, and AEAT refusing a sale as dated in the future does not stop it (owner, 2026-11-10: "NTP is the answer for now"; A1420 D5, D9); the series check at setup, restore and promotion stopped reading AEAT's time in A1420 PR 4. "…and records dated in the future beyond the margin are flagged for correction" is replaced by: invoices AEAT refuses as dated in the future are to be corrected (A1407); a wrong date AEAT accepts or never sees is not (owner, 2026-11-10). Built by A1420 PR 1a: the start's check and its wait ([detail](../developers/conventions-data.md#every-start-confirms-the-boxs-time-before-it-trades)).
  - **Superseded in part (owner, 2026-11-10, A1420 PR 5).** "Any accepted source showing the clock outside the margin stops trading until it is corrected, and AEAT disagreeing during normal trading is such a source" is replaced by: nothing stops trading for the clock once a start's time is confirmed, except a clock reading before 28 October 2024; a synchronised time service may move it any distance (owner, 2026-11-10: "if we successfully sync the clock using ntp then we continue to sell, it doesn't matter how much the clock changes").
  - **Built (2026-11-13, A1420 PR 2).** AEAT refusing a record as dated in the future stops payments once, on a box whose time service is not synchronised, until a person checks the time or the time service synchronises (owner, 2026-11-10 14:59: "we should respond appropriately by stopping selling and resetting the clock"); later records keep filing (owner, 2026-11-10 15:31: "A future invoice is rejected. We fix the clock we start sending correct invoices, and we send a correction invoice for the refused one. No waiting").
- **A798 slice 9c is not built (owner, 2026-11-21).** 9c would have checked the clock at every
  start and after every change of the clock, stopping sales while it waited. The owner answered "1",
  choosing the watcher's option "Don't build it (my recommendation). Close 9c: what exists already
  covers the realistic cases (the start confirms the time; a synchronised time service is trusted; a
  jump of over a minute without it stops payments; managers are warned when the time service is not
  synchronised and when AEAT's replies show drift; AEAT refusing a future-dated record stops once),
  and you've said you don't want code for things that don't really happen." The gap left, and
  accepted: a box running for days with no internet whose clock slowly drifts.
  A box with internet whose time service cannot keep its clock right still shows `clock.sync_off`.
  On 28 December 2026 the owner retired the warning about the time in filing replies
  ([A2586, part 3](../superpowers/plans/2026-12-28-i-a2586-box-status.md#pr-3--retire-only-the-tax-agency-clock-warning)).

**A798-B clock, disk and printer decisions.**

On 18 November 2026 the owner kept A1420 D8 (see A1407). The owner chose to correct
only sales AEAT refused as future-dated and leave accepted dates unchanged. For a wrong
time on the right day, the owner's answer on leaving it unchanged was “yes probably, tbc”.
The details were still for the adviser to confirm.

Question 8 on the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md) covers
the dating questions
[Q51](../compliance/asesor-questions.md#q51-a-chain-whose-record-times-step-back-once-when-the-boxs-clock-is-confirmed-added-2026-10-21-revised-2026-10-24),
[Q52](../compliance/asesor-questions.md#q52-sales-recorded-under-a-restart-whose-clock-later-proved-wrong-added-2026-10-21)
and [Q60](../compliance/asesor-questions.md#q60-sales-dated-later-than-the-real-time-by-a-clock-that-ran-ahead-added-2026-10-24).
The sheet left out [Q61](../compliance/asesor-questions.md#q61-a-system-that-corrects-its-own-clock-from-a-tills-clock-when-it-has-no-internet-added-2026-11-01)
on setting the box's clock from a till in slice 9b.

The owner's four answers: no reserved
  space on the disk (2026-10-28, A1127: the box now keeps an 8 MiB spare file, released by a start on a nearly full disk, by a start emptying a discarded backup recovery and by the setup repair page's Start again (`waitron.sh reset` also deletes it); a release leaves a marker that holds the till stop until the spare is written back; a trading server never releases it. See [conventions-data.md, "The box's spare file"](../developers/conventions-data.md#the-boxs-spare-file)), a warning and an email at 2 GB free; when a printer stops, every till and
  handheld is told at two minutes. The fourth answer, a stop while the clock reads earlier than
  the last recorded sale, was retired by A1420 (owner, 2026-11-10: "we rely on NTP only").

**Full-disk write stop (owner, 2026-10-21, A798-B slice 3, #1950):** refusing before the card reader on a full disk or a clock before 28-10-2024, and every till write once a save has failed for a full disk or the box started with less than 16 MiB free — the design's wider stop, which the owner chose on 2026-10-21.

- **A box that already holds Waitron but has its TPM or Secure Boot switched off still starts (owner, 2026-11-03).** The stick starts the installed Waitron after 15 seconds so the venue keeps selling; during those 15 seconds the installer's message and the status page no longer name the setting that is off (lane P's drawing notes, 27 December 2026, not an owner decision); slice 3's host service raises the alert. A reinstall on that box was refused until 27 December 2026. Now the installer asks first, once the reinstall is confirmed ([A2511](#a2511-a-box-without-a-security-chip)). Built as the installer's decision D2 in B3 PR 3 (`scripts/box/installer-policy.mjs`, #2426); the 15-second start is kept as built. The 15 seconds, two minutes, 60 seconds and one minute stay the spec's proposals; the owner was not asked about them. ([B3 PR 4's plan](../superpowers/plans/2026-11-03-b3-4-name-tag-wifi-copy.md), D13.)
- **B3 keeps slice 9b's clock requests on their wire and shell handler (B3 PR 7's D1; the lane's decision of 2026-11-05; kept by the watcher 2026-11-24, not asked).** They have landed, the start's time check and the clock set use them, and a box installed by `waitron.sh` has no Node on its host. B3's requests will share the socket, the one-line framing and `apps/server/src/box-host-client.ts`; the shell handler is to forward them to the Node host in slice 3's Linux pull request. The host knows its caller by the socket alone (D2): only root and the app's group can connect, one request per connection, so there is no token to replay; the server is to mint an ids-only actor from a session it authorised, and the host checks its form and logs it, and a compromised server can send any actor, as with slice 9b's requester. ([PR 7's plan](../superpowers/plans/2026-11-05-b3-7-host-protocol.md), D1, D2.)
- **The box's network, screen, system update and USB drive routes send at most two requests to the host service at once between them, and refuse a third with `box_host.busy` rather than queue it (B3 PR 9's D7; the lane's decision of 2026-11-06; kept by the watcher 2026-11-24, not asked).** The host's socket serves four connections (`deploy/box/waitron-box.socket`, `MaxConnections=4`) and how many the clock side holds at once is not measured (PR 9's plan, finding 11). Two rather than one, so a page's read is not refused while a scan runs; refused rather than queued, so no request waits behind a change, which can hold its place for up to 20 seconds. Two places do not hold the total to four; what is still to measure on Linux is in [PR 9's plan](../superpowers/plans/2026-11-06-b3-9-host-routes.md), D7.
- **The server-wide page check looks only at whether a change carries the dashboard's sign-in cookie, not at whether its session is live (A1371, 2026-11-06).** Checking the session would cost a database read on every change, and nothing but a browser sends that cookie: outside tests, its name appears only in `packages/server-kit/src/management-cookie.ts` and that package's index (a search of `apps`, `packages` and `scripts`, 2026-11-06), and `git grep` for it in Waitron Cloud's repository at `6eeb0d953` printed nothing. A change without the cookie passes, so a till on another server, Stripe's webhook and the print agent keep working. [Detail](../developers/conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it)
  **2026-11-15:** the [till origin check](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-till-origin-check.md) extends this presence check to till and device cookies. Trusted venue origins retain access; only requests with none of these cookies bypass it.
- **The page check leaves `GET`, `HEAD` and `OPTIONS` alone (A1371, 2026-11-06).** Another page cannot read their answers, and a CORS preflight must reach the CORS middleware. Two kinds of `GET` still change something when another page sends them: every signed-in `GET` that is not a passive read moves the session's last-seen time (`packages/identity/src/management-session.ts:86-91`), so a page on another port left open in the same browser can keep a session from going idle, though it changes no venue data; and the Google sign-in's return, `GET /management-api/google/callback`, sets a session cookie, as a sign-in arriving from Google must, guarded by its own state cookie. No route takes a WebSocket. [Detail](../developers/conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it)
- **Translations, Cloud controls and time-zone repair by name or number (A1371, A2733, 2026-12-31).** Save, Translate all, local Cloud changes and time-zone repair use the shared page check. Cloud sign-in still starts and returns at the configured name. Repair reads still need the configured or matching address, or a same-origin browser request when there is no `Origin`. Cloud changes and time-zone repair through the staff entrance still require its address. [Detail](../developers/conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it)
- **A page served by another of the venue's servers is trusted through the CORS allow-list, and no started-server test sends one (A1371, 2026-11-06).** The page check trusts every routable server address in the held membership document (`apps/server/src/allowed-origins.ts`), because a till may be served by another of the venue's servers under a shared domain and carry this server's dashboard cookie. Only the allow-list's own unit test sends such an address (`apps/server/src/allowed-origins.test.ts`, "allows the advertised origin and every contactUrl origin, and nothing else"). [Detail](../developers/conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it)
  **2026-11-15:** the started-server Ready test now sends a listed sibling origin and an unlisted sibling control. The listed peer is not running; this qualifies origin acceptance only.
- **Cloud verification keeps worker threads denied (owner, 2026-10-22, A1004).** Only the fresh
  disposable venue copy omits its watchdog; it still takes the venue lock. Ordinary server and
  restore opens retain monitoring. Cloud must pin the implementing release and requalify its
  genuine capture/verification flow before snapshots become available.

- **A counter Send pressed again during a full-disk stop is refused like any write (A798-B slice 3,
  #1950; owner 2026-10-22: choice (a)).** The gate refuses the resend before `placeOrder` can answer
  it with the first placement (`TILL_OPEN_WHILE_DISK_FULL`, `apps/server/src/till-api.ts`), so the
  till says "Not saved" although the kitchen may already have the order; the order is still on the
  bill once space is back. The owner kept this rather than opening the place route at the gate.
  Likewise (choice (a)) the pay, bill and collect screens keep the sale's own sentence, and every
  other screen shows the single full-disk sentence.

- **Litestream's own requests are outside the Amazon S3 rehearsal's request check (A641, #1704;
  owner 2026-10-14: leave it so).** No Node code sends them, so the check in
  `apps/server/src/testing/aws-send-gate.ts` never sees them; in the pause scenario a proxy admits
  only the run's bucket host, in the loop scenario only the AWS key limits them. The runbook
  `docs/developers/aws-backup-rehearsal.md` says so.

- **The rehearsal's 128 MiB upload budget counts only the runner's own fixtures (A538-7, #1648).**
  Litestream uploads straight to the bucket, so the stream loop's uploads are not counted; the runbook
  `docs/developers/aws-backup-rehearsal.md` says so. On Amazon S3 the loop's frozen-transport timing
  stage is always recorded as skipped: the real service cannot be frozen, and the local frozen-request
  check in `apps/server/src/stream-loop.e2e.test.ts` stays separate.

- **Image identity (A490, owner 2026-10-11):** both Waitron images carry their full source
  commit and UTC build time. `waitron.sh install`, `update` and `status` read the running
  containers' image IDs and report commits, requested ref, local build time and GitHub link. The optional
  `/health` or dashboard display is omitted by default. (2026-10-11: A491 sends the build in an
  `x-waitron-build` header on every main-listener response after `/health`; see
  `docs/backlog/dashboard.md` → Decisions and deliberate limits.)

- **Backups make room for themselves (A1167, owner 2026-10-28 and 2026-10-29).** Owner, 2026-10-28:
  "our backup policy needs to delete old backups automatically when we're running out of disk space,
  plus alert the administrator, plus refuse to do a backup if there still isn't enough space, and
  alert the manager." Design:
  [2026-10-28-a1167-backups-make-room-design.md](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/specs/2026-10-28-a1167-backups-make-room-design.md),
  its four questions answered in `~/waitron-campaign/questions.md` ("OWNER ANSWERS — A1167"). On
  2026-10-29 the owner chose that the deletion words give the days the deleted backups were taken
  (the oldest and newest when they differ), and that both backup emails' subjects start with the
  venue's name. How the run, the free-space watch and the start delete:
  [conventions-data.md](../developers/conventions-data.md#a-backup-run-makes-room-for-itself-or-is-refused-before-it-copies)
  and [the backup room note](../developers/conventions-data.md#the-backup-room-note).

- **Backup status reads keep their own storage client per destination (the watcher's decision of
  2026-11-07, A1391; kept by the watcher 2026-11-24, not asked).** The status read holds one client per destination
  (`StatusClients`, `apps/server/src/backup-status-clients.ts`, owned by `BackupSupervisor`), built
  on the first read and lent to every later one; it shares nothing with the running backup's
  clients. A destination whose settings differ by value from the client's (any field, the secret
  included) gets a new client at its next read. A destination no longer configured loses its
  client at the reload, and every destination does when a reload finds no usable settings, or
  settings switched off, or cannot open the venue: then status reads no destination. While status still
  reads one (on a box that is not the primary, without a recovery key, or after a destination
  failed to build) its client is kept. All are closed when the supervisor stops, and reads after
  that build a client each and close it. A replaced or removed client is closed only once
  every listing lent from it has settled, so a read under way on it still answers. Measured in
  `apps/server/src/backup-status-clients.test.ts` against a local HTTPS server: two reads in a row
  on the kept client opened one connection, and two reads each on a new client opened two. That
  test trusts its certificate through the client's own keep-alive agent, and its reads are back to
  back; whether a real bucket keeps the connection open across the Backups screen's 10-second
  reads was not measured.

- **A stored bucket-copy record is not re-checked for a user name, password, query or fragment in
  its address (A1391 plan D1; the lane's decision of 2026-11-07; kept by the watcher 2026-11-24, not asked).** Save through
  Backups, whose PUT checks the address with `readBucketConfig`
  (`packages/stream/src/bucket-config.ts`). **2026-11-15, env6:** the credentials tool now refuses
  `backup.stream` changes, retiring the former CLI exception. The address is in the `backup`
  settings document; only its two access keys stay sealed.

- **Every start deletes a cut-off backup run's leftovers in backup staging, whatever the free space
  (A978, owner 2026-10-21).** A backup run stages a plaintext copy of the whole venue database and
  its encrypted copy in `<state>/scratch/backup`, and its own `finally` deletes them
  (`apps/server/src/backup-sweep.ts`), so a run that is cut off leaves them behind. Owner: "Every
  start deletes them, whatever the free space — so a plaintext copy never outlives a restart. (The
  start never deletes them while a running server holds the venue folder.)" Built in
  `freeSpaceAtStart` (`apps/server/src/start-space.ts`), which keeps them while another
  process holds the venue folder's lock. The limits that remain: a cut-off run's copy stays until
  the next start, or a Free press on the Box status page while no backup run holds or waits for
  the staging turn (A798-B slice 7); where the lock cannot be taken for another reason (measured on a full disk with
  no other holder), the holder file's heartbeat decides, so a holder that died less than 30 s
  before keeps it until a later start (`docs/developers/conventions-data.md`, "Every start takes
  the venue lock"); a box reset also deletes it (`wipe_box`, `deploy/waitron.sh`).

- **Guided Cloud snapshot recovery (D793).** A blank box with no explicit environment uses
  the checked snapshot’s environment. A restored primary offers **Connect to Cloud** while
  reconnection awaits approval. The Cloud portal still needs to offer Live snapshots and the
  full recovery by code still needs a rehearsal (D795). Cloud approval alone does not
  authorize trading or stop another server.

- **Reading a credential does not re-check it against `PURPOSES` — owner decision 2026-09-15.**
  `getCredential`/`tryGetCredential` (`packages/credentials/src/store.ts`) return what was sealed,
  rather than refuse the read, which would stop every venue holding that kind of secret the moment
  a field is added; each reader must check the fields it uses instead. `rotate` re-checks a secret
  against the current list only when it re-seals one: it skips a secret already on the current key
  (`rotateCredentials`, `packages/credentials/src/store.ts`), so an out-of-date one stops a key
  rotation only when it is on an older key, until it is re-entered.

**Task 2b** (#560, the box's own state files locked with the recovery key in `node_sealed_state`; sealed to the master key since A1323 PR 6a).
By design, each box, including a spare or mirror, refreshes its own row at startup and only
the primary runs the backup job (owner, 2026-09-24). A box with a master key configured but
no signing key in its settings keeps the previous encrypted copy. The refresh reports a
backup failure until the key is back. Recovery from that copy (A2561) needs the master key
that sealed it, even if the venue has since changed the master key. See `boot.restore.test.ts`
and the refresh in `boot.ts`.

If the main box loses its settings and cannot read the master keys or its saved copy,
it stops before trading. After a failed inspection, the settings page checks again
when you request its status. It offers no repair while damage prevents a complete
read, even if the damaged table is unrelated and the saved copy is readable.
If the box cannot read its membership either, a previous join or an unreadable join marker triggers
the same start refusal as an unreadable venue database. See the settings recovery cases
in `apps/server/src/first-setup-resolution.boot.test.ts`.

From SQLite slice 2 Task 9b (#642, `waitron-restore restore --from-bucket`):

- A setup-wizard restore whose placement fails is not retried and is not reported on the setup
  screen, nor normally on the recovery page; the code and which database was kept are only in the
  server's own output and in `waitron.log`. **Owner decision 2026-09-25: leave it as it is.**

- **A server started outside the box's entry does not clear `.venue.db-replaced-` folders.
  Decided by the campaign watcher on 2026-11-07 (A1390 question 1): the dev stack is not a
  venue.** Only the box's entry clears them, before the server opens `venue.db`; the dev stack
  starts `src/bin.ts` and leaves them. Boot cannot clear them instead, because its first open
  creates `venue.db` (`clearReplacedDatabases`, `apps/server/src/restore-file-placement.ts`).
- **The first start's bucket pointer read and an operator's restore keep their own time limits and
  codes. Decided by the campaign watcher on 2026-11-07 (A1390 question 2).** 15 seconds and
  `restore.pointer_unreadable` for the read that holds a restored box's first start (it is tried
  again at the next start); 60 seconds and `backup.stream_request_failed` for each bucket call of a
  restore an operator starts. Neither number was measured (`BUCKET_READ_TIMEOUT_MS`
  and `BUCKET_CALL_TIMEOUT_MS`, `apps/server/src/bounded-store.ts`). Two looks in an operator's
  restore take the 15 seconds instead, and their failure is not reported: when the location a backup
  file names was last written (`archiveLocationLastWrite`), and whether a location with no
  continuous copy holds backup files (`holdsBackupFiles`, both `apps/server/src/restore-stream.ts`).
  A1418 slice 2 keeps the 15-second limit for the pointer and generation folder listing together.
- **A restore that fails at the migration or module step, after the database is placed, keeps the
  restored database with the old identity set aside; there is no second undo path. Default taken
  pending the owner (A1390 question 3, 2026-11-07), checked by running it the same day.** Only a
  failure to move the database into place puts the identity back (`placeValidated`,
  `apps/server/src/restore.ts`). What the runs showed, restoring a fiscal venue's archive with
  its recovery operation over a box holding its own database and identity: a broken migration file
  (run through the command line) failed first on the copy the restore checks before placing, so
  nothing on the box changed; only a migration failure that strikes the placed copy alone
  (injected for the run) reaches the step after placement, as does a failing restore hook. There, neither identity starts beside the wrong data: no `trading.env` is left, and the old
  one is kept as `trading.env.replaced`. The command line then prints, for a migration,
  `restore failed: migrations.apply_failed — …; install a version that fixes this, then run the
  same command again: it starts the restore over` (the disk-full line when the engine reported a
  full disk), or `restore failed: restore.hook_failed (module …)` for a hook; a server started now
  comes up in setup mode, and once the cause is gone the same command finishes the restore (pinned in
  `apps/server/src/hour-recovery-placement-1.test.ts`). A restore staged for the box's next start
  now starts from its retained source on every attempt (owner, 2026-11-11, A1308-fl5b), replacing
  A1415's saved-activation decision. Once marked `placing`, retry removes the unfinished
  databases first; a corrupt partial copy does not require a manual move. Every failure keeps
  the request and stops the server, including Cloud completion. Completion removes the request
  last and keeps the independent first-start obligation. An unreadable request stops the box while
  its saved-hashes attachment remains. Boot removes it before serving; damage to a retained record
  after that keeps first start pending without preventing boot.
  An archive holding a migration this version does not ship (as one made before or after a rebuild
  of a starting migration does) is refused with `provisioning.database_ahead` before anything is
  placed, the box's database and identity unchanged (`assertArchiveNotAhead`,
  `apps/server/src/restore.ts`). Three steps run it: the review of a backup
  (`readRecoveryCopyPreview`, `apps/server/src/recovery-backup-preview.ts`), which answers the setup
  page's Review backup and runs first on the command line's `--confirm-sole-recovery`; the setup
  page's staging of an archive file; and placement (`writeValidated`). The setup page words that
  refusal as a backup from another Waitron version. Pinned in
  `apps/server/src/restore-rebuilt-baseline.test.ts` (the review of an archive file, staging, the
  command line with and without a recovery operation, and the staged restore at the next start) and
  `apps/setup/src/screens/recovery-copy.test.ts` (the review's words). The setup page's restore with
  a recovery operation, and a bucket or Cloud review, were not run against such an archive.
  The HTTPS recovery page offers **Discard this recovery**, authenticated with an administrator
  password from the selected backup. Once copying began this removes the partial data and both
  identity files, so you can restore again or set up; it does not recover the previous database.
  Physical power-loss durability remains in
  the [B2 carry-forwards](#backup--restore--carry-forwards-b2).

- **A managed Cloud restore keeps both sealed bucket records (owner answer 2026-10-13, A538-4).**
  A restored or replacement box inherits both `backup.archive` and `backup.stream` (bucket keys
  included); `docs/developers/cloud-connection.md` says so. Owner: "Keep as built: a replacement
  box restored from Waitron Cloud reads `backup.archive` and `backup.stream` and carries on backing
  up to the owner's own buckets with no setup. No backlog item for "drop them"."

- **A917 — the owner chooses the server's `.local` name instead of `waitron.local`** — DESIGNED; not scheduled; not built.
  [Detail](box.md#a917--the-owner-chooses-the-servers-local-name-instead-of-waitronlocal)
- **A device's or an administrator's time is self-reported.**
  [Detail](box.md#a-devices-or-an-administrators-time-is-self-reported)
- **`resolveSafeEntryPath` (`apps/server/src/state-secrets.ts`) is unchanged, and nothing chmods the
  staging folder**
  [Detail](box.md#resolvesafeentrypath-appsserversrcstate-secretsts-is-unchanged-and-nothing-chmods-the-staging-folder)
- **A950 is go-live work, and A799 is folded into it (owner, 2026-11-09; supersedes the 2026-11-06 decision that both come after the first venue).** Owner: "it's required for go live and needs to be bullet proof. i don't want to lose this one. the first live venue is going to be remote so it will be difficult for me to fix. i need upgrades to be solid." A799's trial of the new release's database changes on a copy of the live data is A950's step 4, now; testing against real older releases is kept from go-live onwards. After the first venue, as points under A950: the password-checked go-back button, proof-of-close, and the backup-stream handoff.

## The Amazon S3 delete and archive rehearsal's open edges (A538-9)

Left open by #1668, in
`apps/server/src/testing/` (`aws-request-recorder.ts`, `s3-delete-scenario.ts`,
`s3-archive-scenario.ts`) and the runbook `docs/developers/aws-backup-rehearsal.md`:
(1) the archive round trip proves download and decryption with the master key, not a full
`waitron-restore restore <file>` placement against Amazon S3; (2) the delete scenario's "a failing listing is recorded" case uses
a stand-in backend, so that failure no longer runs through the real S3 storage code; (3) the
step-name checks compare against hand-written lists, so a step added later is not caught;
(4) the bucket-settings setup and the setup/teardown block are repeated across the four
`*.aws-rehearsal.test.ts` files and the local loop and pause tests — share them.

## 2026-10-23 A799 build authority and history selection

**Cut 3, 23 October 2026:** restricted gzip framing, external-inventory checks,
bounded retrieval, release/source/asset binding and credential-closure contracts
are implemented with injected HTTP and placement adapters. The [archive contract](../../bench/real-upgrade/README.md#admit-sealed-archives-before-candidate-access)
names the conservative private modes, supplied inode reports and later adapter
obligations. No real private download, filesystem placement, image or capture is
qualified. Four further cuts and the separate execution gates remain open.
The following cut-2 and cut-1 paragraphs retain their earlier checkpoint status.

**Cut 2, 23 October 2026:** pure typed facts, issued-F1 coverage declarations,
keyed record/relationship comparisons and complete schema-definition comparison
are implemented. Exact reviewed nullable-field, table-rename and schema mappings
require explicit source/candidate/migration context. The [comparison contract](../../bench/real-upgrade/README.md#compare-original-records-before-making-another-sale)
describes the accepted shapes and their limits. No database or image is opened by
these functions. The remaining five cuts, qualifying captures and execution gates
remain open. The first-cut status below records its earlier checkpoint.

The owner authorised building every published A799 plan cut on 23 October 2026
with “Go ahead and build.” This supersedes the earlier planning-only authority
below; runtime, capture, A760 reset, migration, upload, provider and trusted CI
activation retain their separate gates.

The first cut adds metadata admission, required release selection and pending SQL
classification. The [rig README](../../bench/real-upgrade/README.md) records its
executable examples, the trusted ancestry input boundary and two plan adjustments:
`classifyWork` takes a set-qualified epoch explicitly to reject missing baseline hashes, and
`parseFacts` travels with cut 2's typed facts/schema/coverage model rather than a
shallow placeholder in cut 1. Pending journal IDs remain explicitly unknown until
observed. These changes add no product writer or execution path.

Keep A799 open. The qualification index is empty; the remaining six cuts and their
real capture, issued-full-invoice, migration, continued-sale and containment/access
checks remain unqualified. Historical approval records below retain their dated
meaning.

## 2026-10-22 current A799 approval: design agreed for plan preparation

**A799 planning milestone, 22 October 2026:** you approved the complete design
for preparing the [implementation plan](../superpowers/plans/2026-10-22-a799-real-upgrade-testing.md)
only (owner answer relayed at approximately 17:25). The plan is a separate approval
artifact. Build, historical capture, image execution, migration, A760 reset, upload
and F1 enablement remain outside that planning authority. Keep A799 open until the
plan's preservation, issued-F1 and real pending-migration checks have run. The dated
proposal below remains historical.

This addendum takes precedence over the earlier A799 approval questions below.
Earlier content is retained unchanged as history.

## 2026-10-22 CURRENT A799 addendum: F answered; complete design for planning review

This addendum takes precedence over the previous CURRENT A799 addendum and historical
Upgrade testing area below. The entire earlier file remains unchanged apart from this
insertion. **Only A–F's precise scopes are agreed; the full design, plan and build remain
unapproved.** Earlier unanswered questions and alternatives are historical, not live choices.

The owner answered F on 22 October at approximately 12:30 in Lane F's `questions.md`:
every candidate runs from the oldest supported release and previous retained source release,
counting equal endpoints once. The oldest stays required until the owner explicitly retires
it and names its replacement. **No automatic rolling window.** Keep every original release
bundle and expectation set, including retired sources.

Imagine qualified R1/R2/R3/R4 sources and candidate R5 within one post-A760-reset history.
Without an actual retirement, require **R1 to R5 and R4 to R5**. A hypothetical explicit
owner decision retiring R1 and naming R2 as replacement effective for R5 would require
**R2 to R5 and R4 to R5**. No specific retirement is approved. Retain every R1–R4 original
and expectation set. Endpoint runs supply no passing result for unrun releases; retirement
changes neither exact comparisons nor any published support guarantee.

A–E remain unchanged: invented venue history written by the frozen older product through
normal supported paths; B's required endpoints; each bundle/facts in its own Waitron GitHub
Release with checksums in Git and private CI download verification through existing access
still pending; required issued F1 preservation of its original recorded customer name/address;
and exact old-product-assigned IDs, invoice numbers, dates and timestamps. A fresh capture
with different values gets its own version and independently reviewed expectations. The
candidate never supplies expectations. If the old product cannot issue F1 normally, identify
the prerequisite from evidence and leave A799 open. No unpaid order, F2, restart, new sale,
new writer or F1 enablement replaces that check.

The [complete design for review](../superpowers/specs/2026-10-19-a799-real-database-upgrade-testing-design.md)
keeps A760 execution/reset authority separate, requires a qualifying post-reset capture and
a distinct later candidate applying pending migrations through normal boot in that same
history. Same-image runs are restart-only. Keep optional-module-off cases, independently
frozen expectations, exact raw fiscal bytes and node/SIF/series identity, whole stopped-state
capture, isolated disposable copies, exact comparisons and a separate new-sale result.
Missing required inputs or prerequisites block runtime work rather than loosen requirements.

**One next question: do you approve this complete design for preparing the implementation
plan, with all conditions preserved?** Recommend yes. That authorises **PLAN ONLY**, a
documentation-only plan separately reviewed and landed before a later build decision.
It approves no unwritten plan, build, capture, runtime probe, migration, reset, upload,
release-bundle publication, fiscal change or F1 enablement. Landing the plan grants none
of those authorities. The future plan must evaluate actual interfaces/identity seams,
availability, budgets, containment and private CI access through existing permissions.

Static F/design boards (removed from the repository on 2026-11-02)
were rendered and individually inspected in both languages, themes and widths. Native SVG
text-bounds and overlap checks passed. Source observations at
`87f19d4bc98d2fb7925e886228430cabfc490a9b` remain historical and **UNVERIFIED at runtime**.
This documentation answer supplies no runtime, capture, upgrade, new-sale, size or access
result and makes no A799 completion claim.

---
## 2026-10-22 CURRENT A799 addendum: assigned values agreed; support boundary open

This addendum takes precedence over the historical Upgrade testing area immediately
below, which remains byte-for-byte intact. **Only A–E's precise scopes are approved;
the full design, plan and build remain unapproved.**

The owner answered **KEEP THE ASSIGNED VALUES** on 19 October at approximately
21:22 in Lane F's `questions.md`. Keep each capture's old-product-assigned IDs,
invoice numbers, dates and timestamps, comparing those exact facts on every upgrade.
A fresh capture with different values is a new versioned bundle with independently
reviewed expectations. Keep every original; the candidate never supplies expectations.

[Question F and worked R1–R5 example](../superpowers/specs/2026-10-19-a799-real-database-upgrade-testing-design.md):
keep the oldest supported baseline in the same post-reset history until explicit
owner retirement with a named replacement (recommended), or propose a rolling window
of the three most recent retained source releases? **Neither boundary is approved.**
B still selects oldest supported plus previous retained: R1/R4 for R5 without
retirement, or R2/R4 under the proposed R2/R3/R4 window. Deduplicate equal endpoints.
Retirement removes a supported test starting point, never its original bundle or
expectations. It changes no exact comparison or published guarantee; an unrun release
has no passing evidence. Static E/F boards (removed from the repository on 2026-11-02)
were rendered and individually inspected in both languages, themes and widths. Native SVG
checks found no text outside the canvas or overlapping text. Ask only F next.

A keeps an invented venue written through the frozen older product's normal paths.
C keeps bundles/facts in their own Waitron GitHub Releases, checksums in Git and
private CI access verification through existing access still pending. D requires an
issued F1's original customer name/address to survive before A799 closes. If the old
product cannot issue it normally, identify the evidence-based prerequisite and leave
A799 open. No unpaid order, F2, restart, new sale or new fiscal writer fills that gap.

A760 execution/reset remains separate. Qualifying post-reset capture and a distinct
later candidate applying pending migrations remain required, as do optional-module-off
cases, independent expectations, raw fiscal bytes and node/SIF/series identity.
Preservation and a separate new sale stay distinct. Source reads at
`87f19d4bc98d2fb7925e886228430cabfc490a9b` remain historical and **UNVERIFIED at
runtime**. This revision supplies no runtime evidence or authority to capture or migrate.

---

## Upgrade testing — blocking before go-live (owner, 2026-09-26)

**A799 design proposal, 19 October 2026:** the [design](../superpowers/specs/2026-10-19-a799-real-database-upgrade-testing-design.md)
and worked-example boards (removed from the repository on 2026-11-02) await owner
agreement. Recommend an invented venue captured after an immutable older image writes it through
product paths, with independently frozen facts and a separate candidate copy. Supported captures
begin after A760’s approved squash/reset; this proposal does not execute that operator job or
authorize an upgrade across it. Implementation, an actual pending-migration case and issued-F1
coverage remain open. The existing synthetic walk stays complementary and unchanged. The detail
below records the gap that prompted the design, not a new runtime measurement.

- **Upgrade testing — blocking before go-live (owner, 2026-09-26).**
  (2026-11-07, A1422) Since A760 the walk starts at the squash epoch and `RESETS` is empty; the old
  steps named below are history, readable with
  `git show f519799de0:scripts/fixtures/a760-history/<set>/<file>`.
  `scripts/migration-upgrade.test.ts` walks one database through every shipped migration in date
  order, with the change feed installed between steps, and since A164 (#970) carries two synthetic
  rows per table through every step. The steps that cannot carry those rows are listed in the test's
  `RESETS`, where the walk restarts from an empty database. One is a real loss rather than a refusal:
  core `0012_printer_calibration` rebuilds `drawer_opens` without copying its rows (read from the
  migration; the guard's two rows were gone after it), so a box holding drawer-open records when it
  took that migration would have lost them — inferred, not run on a box. Whether the owner's box held
  any then was not checked.

  What it still does not cover, each needed before a real venue is live:
  - **Rows.** Still open: rows the product itself writes. The synthetic rows hold a few generic
    values, so a migration that fails only on values the product writes and they lack passes — a
    unique index two real rows break where these two differ, a required column real rows leave empty
    while these hold a value. Seed a realistic venue (the demo seed at least) at each step for that;
    the product's writers name today's columns; whether they can write an older step's schema was
    not tried.
  - **A real old database.** Every step here is built by this image's own migrator from today's
    change-feed and append-only lists; a snapshot of a box at an earlier release, upgraded by the
    new image, is the test that matches what a box does.

  The synthetic walk's work budget follows its step count (A489) and is spent in its own
  processor time (A751); see
  [the timing receipt](../developers/ci-and-gates.md#the-upgrade-budget-counts-the-walks-own-processor-time).

## Backup data verification and Cloud release

The A850 interface checks a private restored copy without running ordinary restore hooks or
acquiring fiscal authority. The server builds `dist/backup-verification.js`; the production
image copies it and its dependency notices. Its local authority tests use an encrypted archive
with actual sale history and every generated owner. These checks do not qualify Cloud's
container or menu admission.

Keep Cloud snapshots unavailable until its integration uses the implementing pinned release,
validates the complete private result, confirms its own child and scratch cleanup, and admits
only a current claim. Setup uses version 2 with the running build's verification target, and
accepts a copy checked by a build whose migrations are the same or fewer
([the rule](../developers/conventions-data.md#backup-data-verification-has-a-separate-authority-boundary)). The [pinned local trial](https://github.com/clintongormley/waitron/pull/4417)
recovered a checked snapshot with the continuous source absent and Cloud acknowledged it after
restart. Qualify the published build separately before enabling its snapshots.

Fresh synthetic Demo and Prepare captures with separate box and Cloud keys reached VeriFactu's
`secret_unavailable` check because they had no signing credential and no certificate history.
The verifier accepts that empty state in preproduction. Lane G confirmed the missing credential
caused the refusal of both retained Demo uploads. Verify those uploads on the pinned build and
rehearse ordinary recovery before enabling snapshots. In the isolated Juniper rehearsal, identify
the check behind its same-key `secret_unavailable` result and verify a new capture with separate
box and Cloud keys on the pinned build before enabling its snapshots.

**A1017, 2026-10-22:** the existing `archiveHost()` / `archiveCommand()` fixture is qualified
for a separately authorised ordinary restore at Waitron `0ee4ec275461cae439b74ef62bfba884b9466d12`.
Use the
[fixture recipe and qualification limits](../developers/authorised-cloud-restore-fixture.md).
The separate local setup trial records its own capture-to-recovery evidence. It distinguishes the
verifier's non-activation from the ordinary restore's authorised fresh fiscal allocation;
the existing Cloud refusal is retained, not converted to a pass by this independent receipt.

The current release trust list contains no historical Cloud or paper public roots. A historical
signature requiring an absent reviewed root remains unsupported. External vault-key custody
also needs its separately versioned archive contract. Full-history work under the configured
resource limits and Cloud's actual isolation, deletion and admission remain joint release checks.
See [the plan's release gates](../superpowers/plans/2026-10-20-a850-backup-verification.md#exact-remaining-owner-and-release-gates).

## A device's or an administrator's time is self-reported.

Whatever their browser sends counts:
  a scripted request can send any time, and "nobody types a time" is true of the screen only.
  What limits it: devices must be enrolled and come from two different network addresses; an
  administrator must be signed in and, outside development, not on the box.
  Slice 9b (#2331) changed what such a time can do: an administrator's time, and during a stop
  found at start-up a till's time confirmed by the staff member signed in on it, can now SET the
  box's clock, while two devices alone no longer can, and slice 9b alerts and emails every step it
  verifies or sees move the clock by more than a second. A scripted request from any staff member
  signed in on an enrolled till during such a stop can set any time from 28-10-2024 to 2100, with
  that person named ([Q61](../compliance/asesor-questions.md#q61-a-system-that-corrects-its-own-clock-from-a-tills-clock-when-it-has-no-internet-added-2026-11-01)). Left open by A798-B slice 9 (#2025).

## A1323. One master key for the venue

As of 2 January 2027 (A2785), the button called **Make a new master key** below is [**Generate a new master key**](../operations/recovery-document.md#generate-a-new-master-key).

- **Asked for (owner, 2026-11-04):** "ideally we'd just have one master key which unlocks everything".
- **Designed with the owner on 2026-11-21 (13:58 to 14:40) and 2026-11-23. Built, and nothing uses it yet (#4150): making a master key, printing and reading its 28-symbol code, and working out its check value, sealing public key, id and name. Also built (#4156): a `master_keys` table in venue.db (append-only). Since PR 3a every setup kind makes the master key and writes its row, setup's last step (Recovery pack) and the pack's first page show it, and the Backups card's Make a new master key makes a new one. The master key authorises restore and the invoice identity conflict switch. Restore takes the copy’s key, and backup verification checks that a copy holds one. Since PR 4a backup keys are numbered and worked out from the master key: setup writes key 1, Change the backup key on the Recovery pack card takes the master key and writes the next, and Make a new master key writes the next from the new key. The box's backup files name their master key, its day and the key number. Since PR 4b Restore from backup, its review step and the `restore` command open a backup file with the master key (`--master-key-file` or `WAITRON_MASTER_KEY` for the command), and the emergency switch opens a current backup file with the spare's own key, asking for the master key only for a file under an older one. Since PR 4b-2 the recovery pack has no archives page and its attached file has no `backupKey` or `archiveCode` field; `restore --from-archive` is gone, and on the command line you restore an archive in off-box storage by downloading it and running `restore <file>` with the master key. Since PR 2c a joining spare makes no key of its own, the joining page asks only to print the box's QR code and the node recovery pack is gone. Since PR 3b-field the master-key field on restore's review, its key step and the invoice identity conflict page is one field that takes the key typed or from Choose the recovery pack PDF, read in the person's browser; the restore clock page takes the key typed; and a wrong key's refusal names the key to use. Since PR 3b-box-key there is no box key: setup and Backups make none, no pack has a box-key page, and node.db holds no recovery key. Since PR 3c that field also offers Scan the recovery pack, which reads the pack's master-key QR code with the device's camera; the restore clock page has no scan. Since PR 4c the server can ask the box's host to mount the USB drives plugged into it read-only at `/run/waitron-drives` and to release them. Since PR 4d the server lists the backup files on those drives, newest first by the time in each file's name (`POST /setup-api/recovery/drives` on a box being set up, `POST /api/node/handover/emergency/drives` on a spare, behind the switch's `node.manage` sign-in), and setup's check, recovery stage and restore and the emergency switch take a file on a drive: setup's restore copies it onto the box's disk first, while the check, the recovery stage and the switch read it where it lies, and setup's restore and the switch release the drives once their file is staged. Since PR 4e-1 Restore from backup and the emergency switch pick the backup file from that list, with Look again, instead of uploading it from the browser (since A2323, 2026-12-26, Restore from backup also takes a file uploaded from the browser, up to 4 GB; the switch does not); the list words `box_host.busy`, `box_host.unavailable` and `box_host.failed`, and Restore from backup and the emergency switch word `restore.drive_file_unreadable`. Since PR 4e-2 those routes take no file in their own body; since A2323 setup's three take the id of a file uploaded to `POST /setup-api/recovery/upload`. Since PR 4e-3 the restore pages have no environment field; the box takes the copy's own, shown on the review step. Since PR 7 there is no Cloud emergency code: while emergency start in Cloud is available, the pack's first page carries a QR code for the venue's Cloud address beside the master key's; the till's Cloud start card says the current master key is needed; and Backups' Print the recovery pack asks for the current master key and prints a pack that shows it. Since PR 4f Make a new master key keeps the box's current master key and backup key until the new pack reaches the browser: the browser sends the key back, and only then does the box take it and write the next backup key from it, so a pack lost on the way leaves the current key in use. Since PR 5 Restore from my backup location and the restore command use the storage credentials and the master key. The recovery pack carries neither the bucket credentials nor a bucket restore code. Since PR 6a the box's row in `node_sealed_state`, which travels in the bucket copy, opens only with the master key, and backup verification no longer opens it.** It changes the fiscal authority check, so the owner lands it. Build it beside A1187 and A1188, which change the same restore steps.
- **The restore clock page takes the master key typed only, for now (watcher, 2026-11-24 22:39).** PR 3c left this page as it was: bringing the PDF back there, read in the browser, and any scan there wait for the owner (the plan's O4). Reading the PDF on the box put the PDF library behind a page anyone on the venue's network can reach without signing in.
- **Decided (owner, 2026-11-23): the printed master key leaves out 0, O, I, 1 and L (the owner's ask, then "yes" to 1 and L) and is 28 symbols in seven groups of four ("ok" to the watcher's recommendation).** 26 of those symbols hold the key's 16 random bytes. The pack is one page: the master key, a QR code holding it, and a QR code for starting the venue in Waitron Cloud (since 2026-12-23 that page also has steps and places: next entry). Wherever the key is asked for, a camera scan is offered, with typing as the fallback.
- **Decided (owner, 2026-12-23 16:03, "Yes, build it (Recommended)", A2309): the pack stays one page and also has five short steps for when the box has failed or is lost, and the place of each copy on the day it was made. It never holds a storage password or access key.** This replaces the "no steps" of 2026-11-23. The box records a digest of the places a pack printed. While copies are set up, the Recovery pack card says the pack is out of date when they change or could not be printed; with no copies set up now, it does not. It says so when the box cannot read them. The pack from first setup names no copies, so the card says so once backups are set up.
- **What it replaces.** The owner's pack used to print a backup key, which encrypts archives and sits readable on the box; since PR 5 the pack has no bucket page or bucket restore code. Backup files and bucket copies open with the master key. The server key ("box key" on screen) used to authorise restore, promotion and an invoice identity conflict. The master key authorises restore and invoice identity conflict recovery. A box manager authorises a spare takeover by signing in. Since PR 3b-box-key there is no box key.
- **Why the box's working keys stay.** The box restarts unattended and needs its vault key for every payment, email and filing, so a master key cannot be one of them: stealing the box would then give the thief the master key.
- **How the key works.** The box makes the master key at setup and prints it in the pack, keeping only a check value. Backup key N is calculated one-way from the master key and N, and each backup records its N. Changing the backup key means typing the master key once and needs no new pack, and one master key opens every backup. Using the master key does not force a new one: "the master key just works until we issue a new master" (owner, 2026-11-21). A new master key is needed only if it is lost or exposed; older backups then need the older one.
- **Decided (owner, 2026-11-04): seal the box's secrets to the master key.** Anyone holding a backup key can read an archive, take the vault key out of it, and so reach the AEAT certificate and the provider logins. They could also rebuild an archive with their own check value (reasoned, not tested). So the box seals its secrets using a public key whose private half only the master key can calculate: it can write that packet and never read it back. A backup-key holder then gets the business data but no certificate. No check inside the software can do the same, because someone running their own modified copy skips it. `node_sealed_state`, which travels in the bucket copy, changes the same way. Since PR 6a that row is sealed to the master key `backup.env` names, and the bucket restore opens it with the master key typed there. Since PR 6c, local and Cloud archives seal those files to the master key too. Enter the key for the chosen copy on Restore from Waitron Cloud.
- **Decided (owner, 2026-11-23, “Accept all” to Q7, carried into D14):** PR 6b checks archive data and public evidence without opening venue credentials. PR 6c seals archive recovery files to the master key.
- **Decided (owner, 2026-11-23, “Accept all” to Q5, “Cloud reads sales but not secrets”):** PR 6c puts `secrets.env`, the TLS recovery files and `backup.env` in the sealed packet. The watcher confirmed on 2026-11-30 that `trading.env` and module preparation evidence stay readable for verification and database-only recovery.
- **Before Cloud backups are switched on for a venue that sent Cloud a copy from a build without #4810 (merged 1 December 2026), reset it, or give it a new master key and never restore a Cloud copy that needs the old one (D763).** Those copies held `backup.env`, with the venue's backup key, where Cloud could read it (sealed since #4810). Whoever has a backup key can change a backup and make a [mark](../developers/conventions-data.md#a-restore-refuses-a-backup-changed-after-it-was-made) that a restore accepts, and a new backup key does not stop that. Only test venues sent such copies.
- **Routine backup verification leaves the sealed packet closed (owner, 2026-11-21, "a").** PR 6a removed the automatic open. With **Check a backup** (owner, 2026-11-23, “Accept all” to Q6), a manager supplies the master key to open the newest scheduled archive's sealed packet and check a vault credential, or the box's signing key if the vault is empty. The card reads the last successful check from the 30-day activity log.
- **Decided (owner, 2026-11-21): the emergency start in Cloud needs the master key typed in, and nothing else.** The owner's words: "i think we just require the master key. keep it simple. when something fails, all the owner cares about is getting back online, and will happily give the master key to the manager." So Cloud holds no copy of the venue's secrets (the owner: "so we're storing somebody else's secrets, which makes us a target for hackers, no?"), there is no separate emergency code, and there is no start without the master key. Nobody is sent a text or an email for it, because running the Cloud copy already needs a box-manager sign-in with an authenticator code (the owner: "in this case, i don't think we need the extra emails/sms'es").
- **How a manager without a Cloud account starts it** (explained to the owner on 2026-11-21, not a decision): the till's emergency link or the pack's printed address, the master key typed into Cloud, then the manager's own venue sign-in with box-manager permission and an authenticator code.
- **Decided (owner, 2026-11-21, "yes"): emergency start can be switched on at any time**, including after the box has died, from the owner's Cloud sign-in, which counts as the agreement. A readiness check (for example, that no manager has an authenticator) shows when it is switched on. Cloud needs a backup it holds, or one uploaded from a file, which needs the master key.
- **Decided (owner, 2026-11-21, "yes" to the watcher's table): who can take a backup out.** The owner asked: "how do we stop somebody from stealing the master key and reading the backups? ... can we record somebody accessing the backups somehow?"
  - The pack holds the master key but not the storage (bucket) password.
  - Downloading a backup from Cloud needs the venue's Cloud account sign-in (password and authenticator code). Every download is logged and emailed to the owner.
  - Restoring into Cloud never hands the backup out: the master key is typed into Cloud, then a box manager signs in to trade.
  - Switching to an on-site spare needs a box-manager sign-in only.
  - A backup file the owner holds needs only the master key.
  - Since 2026-12-24 (owner, "Yes, build it (Recommended)" and "Yes, from anywhere (Recommended)", A2323), an administrator who signed in within the last 15 minutes may also prepare a backup on the box itself and download it, also from outside the restaurant. It opens only with the master key. The first time each person saves a file, every administrator with an email address is emailed, if the box can send email; through Waitron Cloud it needs no paid plan (watcher, 2026-12-25; Cloud's own change is merged, its #1767). The box's part and the Download button on Backups are built. Setup's Restore from backup also takes a backup file uploaded from the browser, up to 4 GB (owner, 2026-12-23, "Both, up to 4 GB (Recommended)"); a larger local file, and the emergency switch, still need a USB stick. Since A1612 (2026-12-26), Setup can also read a scheduled file directly from off-box storage.
- **Decided (owner, 2026-11-21, "i accept all 5"): what goes.** "Paste my own key", because the key must be long and random; the backup key's "Show the current key"; the server key, whose jobs (restore, promotion, an invoice identity conflict) the master key takes over; the Cloud emergency code; the storage password in the pack. The pack becomes the master key, the venue's Cloud address and the steps for the night the box dies. From 2026-11-23 it was one page with no steps; since 2026-12-23 it is one page with five short steps and the place of each copy (both decided above).
- **Takeover decision (owner, 2026-11-24 14:24, "yes").** This replaces the takeover part of the decision above. The owner answered "may we delete the old way of making a spare take over with the master key alone? No screen uses it". If no box manager can sign in on the spare, the master key alone cannot make it take over. The watcher confirmed at 16:24 that the route with direct manager sign-in can also go. Takeover uses signed-in handover or emergency switch. The master key authorises restore and fiscal conflict recovery.
- **What stays separate.** Each person's sign-ins, outside-service logins (they come back from the backup), and the configuration-export passphrase. That passphrase protects an export file used to set up another venue, and the file goes to that venue, so it stays its own.
- **Decided (owner, 2026-11-21, "y" to (a)): the disk key is folded into the master key.** At setup the box adds a key slot to the disk's encryption (LUKS), unlocked by a key calculated for that box from the master key and the box id, then deletes the installer's recovery slot. The slot the box's security chip (TPM) opens stays, for unattended starts. The pack gets no separate disk-key page. To be confirmed on the box when built.
- **PR 8a gives the main box a master-key slot.** Setup, confirmed restore and key rotation verify the slot on the destination box. A restore onto a box set up for another venue keeps the old disk slot until placement succeeds, then retires it. Earlier installations get a slot after a key change or reset and fresh setup on a compatible host. If the chip keeps refusing, enter the key at every start. Returning to unattended starts needs a separate owner decision.
- **PR 8b-1 keeps the disk root that an installed box derives for its master-key slot.** Setup and key changes save it. A confirmed restore attempts to save it after placement so a write failure leaves the restored box usable. A manager can print the recovery pack with the current master key to enrol or verify its slot and repair a missing root. If the disk refuses, the pack still prints and a later print retries. Backup archives and set-aside resets omit the root.
- **PR 8b-2 sends the current disk root to the spare over HTTPS when the main box holds it.** The spare saves it once its copy has the matching key. An installed spare verifies its disk slot before retiring an older one. In a disposable installed pair on 2026-12-02, the spare enrolled the rotated key. After replacing its virtual security chip, the console rejected the previous key and opened the disk with the new one. The physical-box release checks remain due. The watcher relayed the owner’s answer at 22:40 on 2026-12-01, “Keep for now; try the chip”. The [B3 physical-box release checks](#b3-the-bootable-usb-installer) now hold the chip enrolment check. The installer slot stays pending a separate decision.
- **The pack record (watcher, 2026-12-01 00:20, clearing the PR 9 plan; the owner's 2026-11-04 line asked for one saved date on `box`).** Since PR 9a the venue's latest pack is one `recovery_pack` settings document in `venue.db`, and the Backups card hears of a change to it through that document's change feed. A Print is recorded when the box draws it, so one whose PDF never reached the browser still reads up to date on the card (the plan's D10, cleared by the watcher 2026-12-01); a new master key's pack is recorded only when the browser sends its key back. The card and the new-key dialog give no date after which an older pack may be thrown away (watcher, 2026-12-01 02:48: "A date that could tell staff to throw away the only copy of a key a kept backup needs must not ship"), and at 04:01 the watcher took out the date the card still named too, with the record's `masterKeySince` that supplied it. Since 2026-12-25 (A2372 part 1) the pack's status says when the current master key was made (`keep.replacedAt`, from `master_keys`), before the box took it. The Backups overview and Recovery pack page use that date in the venue’s time zone to identify which packs open older backups. It gives no date for discarding a pack.
- **Measured 2026-11-22 (A1558 PR 10, Task 24): a removed spare can still read the backups bucket.**
  - **What was run.** A throwaway test, deleted afterwards, run from `apps/server` with `env -u AI_AGENT -u CLAUDECODE pnpm exec vitest run src/removed-spare-bucket.e2e.test.ts` (1 test, passed). Two boxes ran in one process, with the pinned Litestream and versitygw. The main box saved its scheduled-backup (archive) settings, with storage keys that can list the bucket. The spare joined and started as a mirror whose copy held the `backup.archive` row. It was then switched off and removed through `POST /management-api/servers/:nodeId/remove`, which answered 200 `{"removed":true}`. Then, using only what the spare's own folder holds, the test loaded the spare's key ring from `secrets.env`, read the archive settings from a copy of its `venue.db` and listed the bucket. Keys were compared by length and fingerprint, never by their text.
  - **Both controls passed.** The main box's own keys LISTED the bucket (2 objects: the one the test put there and the main box's own first backup). The spare's keys with one character of the secret changed were REFUSED: `backup.stream_request_failed`, status 403, `SignatureDoesNotMatch`.
  - **Result:** `removed spare: archive keys LISTED the bucket (2 objects); recovery key fingerprint matches the main box's`.
  - **After a set-aside reset** (`finishReplacedReset` with `setAside: true`, run on the spare's folder): the spare's live folder no longer held `secrets.env`, `backup.env` or `venue.db`. The set-aside folder held all three. Repeating the listing from the set-aside folder printed `removed spare after set-aside reset: archive keys LISTED the bucket (2 objects); recovery key fingerprint matches the main box's`.
  - **What follows.** Removing a spare takes back none of the storage keys and does not change the recovery key. Read, not run: that the matching recovery key would decrypt the archives. The test compared fingerprints only and never decrypted a backup. This item carries the fix, which is designed but not built (plan `docs/superpowers/plans/2026-11-21-a1558-pr10-replaced-box-spare.md`, "The bucket check", about 90 production lines). When a spare is removed while archive keys are saved, the main box raises an owner alert. The alert asks the owner to make new storage keys at the provider, enter them on the Backups page, delete the old ones there, and rotate the recovery key. It closes once both have changed after the removal. Once this item stops the pack carrying the storage password, the storage-key half becomes a Cloud-side revocation of the removed box.

**A1323. One master key for the venue (owner, 2026-11-04; designed with the owner 2026-11-21 and 2026-11-23; every setup kind now makes the master key, records it in venue.db's `master_keys` table and shows it at setup's last step and on the first page of the recovery pack, and the Backups card can make a new one; restore and the invoice identity conflict switch are authorised by it; since PR 4a backups are encrypted with numbered backup keys worked out from it, since PR 4b a backup file is restored with the master key, since PR 4b-2 the recovery pack has no archives page, since PR 4e-1 the restore pages pick the backup file from the box's USB drives (since A2323 setup's also takes an uploaded one), since PR 4e-3 the restore pages have no environment field and the box takes the copy's own, shown on the review step, since PR 4f a new master key takes over only once its pack reaches the browser, since PR 5 restoring the bucket copy uses its storage credentials and master key, since PR 6a the box's sealed row in the bucket copy opens only with the master key, since PR 6b Cloud checks backup data without opening the venue's credentials, and since PR 6c archive recovery files open only with the venue master key).** The owner keeps one key, printed in the recovery pack, in place of the backup key, the server key, the Cloud emergency code and the disk key; the box keeps a check value and numbered backup keys calculated from it. An installed box also keeps the disk root. The emergency start in Cloud needs the master key typed in, and the pack no longer holds the storage password. Backups can check the newest scheduled archive in a configured folder or archive bucket with that archive's master key and displays the date and key from the latest successful check. The main box can use the venue master key on its own screen when its security chip refuses. On an earlier installation, a manager can print the recovery pack with the current master key to add or verify its disk slot. While the chip keeps refusing, enter the key at each restart. A main box that holds the current disk root sends it to its spare over HTTPS. The installed spare verifies its own slot before retiring an older one. The [physical-box release checks](#b3-the-bootable-usb-installer) include chip enrolment after startup. The installer slot stays pending a separate decision.
