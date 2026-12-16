# Recover a box with its recovery pack

Choose a usable archive, bucket copy or Waitron Cloud backup, then find the recovery pack that
holds that copy's master key. A pack made with a newer master key does not open an older
backup. A backup file opens with that master key; keep your Cloud login separate from it.

## Switch a running box after an invoice identity conflict

When a filing response conflicts with this box's active invoice identity, new invoices and new
collections or refunds stop. Money already captured remains recorded for later completion. Keep any
old or copied box offline before proceeding; your answers on this page do not stop that other box.

Open **Open recovery** beside the till refusal, or open `/recovery/fiscal-conflict` on this
box over HTTPS. Use the venue's current master key: type it in **Master key**, or choose **Choose
the recovery pack PDF** and pick the pack that holds it, or scan its master key QR code with **Scan the
recovery pack**. A dashboard sign-in, backup password or
older master key does not replace it. Then choose **Check conflict** to inspect the affected invoice
and identity. Confirm that the old box is offline and no parallel recovery is
underway, then choose **Compare clocks**. If the box cannot check its time over the internet, the
page then shows the box's time and this device's: check that both are right, then choose **Confirm
the time**.

The procedure compares clocks and waits for an available UTC minute using the same admission rules
as recovery. Keep the page open during its countdown. Its automatic checks run no faster than once
every five seconds; when the wait ends, compare clocks again. If the box cannot check its time over
the internet, the page asks you to confirm the time again: press **Confirm the time**. Review the selected identity and
choose **Switch identity** explicitly. No countdown or background task activates it for you.

The request limit is shared by everyone using this box's recovery route: 60 admitted requests
per fixed one-minute window, with at most two requests running. The key does not bypass
that limit. Invalid TLS, origin or site checks are refused before this budget is used. Other devices can keep recovery unavailable by sending accepted HTTPS requests or holding their
bodies open. Close other recovery pages and stop those requests, or isolate untrusted devices on the
venue network, before retrying. **Stop** ends this page's work; it does not clear the box's shared
request budget. After a rate refusal, enter the current key again before retrying. This limit
bounds admitted work, not availability under hostile network traffic.

The switch uses the live database. It keeps your orders, payments and issued records, retires the
old identity and series from further issuance, and starts the new series at one. It leaves the
original rejected record rejected and its filing case open. It neither restores a backup nor fixes
missing history or proves that another box stopped. The payment loop can finish a captured bill in
the new series without collecting again; do not charge that customer a second time.

If the activation response is lost, check the same attempt with the current key. A confirmed stored
result reports the already committed switch. A retained attempt whose result cannot be confirmed
requires **Start a new attempt**, with a fresh clock comparison and another available minute.
**Stop** clears the entered key and confirmations and stops this page's checks; it cannot undo a
switch already committed. Reopen the page to check its result. Never delete the retained attempt
or reuse its minute to force a retry.

Qualification: `apps/server/src/live-conflict-recovery.test.ts` exercises real activation, exact
replay and a sale queued behind commit or rollback. `conflict-payment-recovery.test.ts` completes
one captured bill after the actual switch and checks a second payment-loop pass.
`boot.conflict-recovery.test.ts` checks a real HTTPS listener, enabled module authentication and
the dashboard entry at the cold recovery URL; its SPA file is a fixture, not a browser rendering
check. The public bootstrap and fiscal dashboard browser suites check rendering, key entry,
explicit activation, Stop, lost replies and discarded drafts. These use local controlled services,
not AEAT acceptance or proof of another machine's isolation.

## Check the selected copy

Open Restore in setup, select the copy and choose **Review backup**. Review its venue, its business
and tax number, when it was made and its **Mode** (**Live**, or **Preparation or demo**). **More
about this backup** shows its master key's name and its saved box
(`apps/setup/src/screens/restore-facts.ts`). Keep production and preproduction separate.

For a backup file, **Review backup** opens its own page, "Restore this backup?"
(`apps/setup/src/screens/restore-screen.test.ts`, "Review shows the check page in place of the page
before"). When this box cannot restore the file, that page is "This box cannot restore this backup"
instead: it says why and offers only **Choose another backup**
(`apps/setup/src/screens/restore-check.test.ts`, "a backup the box cannot use offers only another
backup", and `apps/setup/src/screens/restore-preview.test.ts`, "a filing backup that holds no master
key opens the cannot-restore page with that reason, in both languages, and Choose another backup
goes back"). A backup location or Waitron Cloud copy is reviewed on the page it was chosen on.

For a backup file, the page uses the master key typed with the file, and shows a second
**Master key** field, under "This backup needs another master key", only after the box refuses that
key (`restore-check.test.ts`, "asks for the other master key after the box refused this one"). For a bucket or Cloud copy, or in that second field, choose **Choose the recovery pack PDF** and
pick the pack that holds the master key it asks for, scan its master key QR code with **Scan the recovery
pack**, or type the master key in **Master key**. There is no
installation code to type: the form has no field for one and sends none (`packages/fiscal-verifactu/src/setup/recovery-hour.browser.test.ts`, "has no
installation-code field" and "sends no installation code"). A typed key still has to
authenticate the selected backup; its short typing check is not authentication.

For a backup file, pressing **Restore backup** names the file to the box, which checks it and keeps
that checked copy for the clock steps that follow (`restore-screen.test.ts`, "one press stages the
file once"). **Restore backup** pressed again after **Cancel** is a new restore, so the box checks the
file again (`restore-check.test.ts`, "Restore after Cancel is a new restore event with its own
countdown"). If a newer restore page names the file again and it passes its
check, that copy replaces the first, and the older page's restore cannot finish unless the box
restarts. **Cancel** and then **Restore backup** on the older page starts a new restore, whose copy
replaces the newer page's in turn: open restores in one page only
(`apps/server/src/hour-recovery-staged.test.ts`, "lets the newest restore event's checked file
replace the copy"). If the box restarts while the page is open, or the copy goes unused for an
hour, the page's next clock step has the box read the file from the USB drive again by itself,
under the same restore
(`apps/setup/src/screens/recovery-copy.test.ts`, "stages again under the same restore event when
the box no longer holds the staged copy").

Confirm that the former seller is stopped and no parallel recovery is underway. Selecting a
fresh name does not stop a copied or returning machine. Arrange recovery with the business's
other venues so that only one fresh setup or recovery runs at a time.

## Recover while first setup is blocked

On the interrupted-setup repair page, choose **Recover from backup**, tick "Delete the old attempt
and recover from a backup." (with the venue database missing, "Nothing was filed to AEAT and nothing
was sold.") and choose **Recover from backup** again. The box deletes the failed setup exactly as
Start again does, and restarts. Press **Reconnect**: the page opens "Join or recover an existing
restaurant". Choose the copy there, then follow [Check the selected copy](#check-the-selected-copy)
above and [Make the new invoice series](#make-the-new-invoice-series) below. If the page is reloaded before
Reconnect, it opens its first screen; if that asks "Is this page secure?", choose **Join or recover**
there.

Recover from backup is not offered where Start again is not, including when the setup's own record
cannot be read. The bilingual
[backup recovery guide](../../apps/server/src/guide/en/backup-recovery.md) walks through the
controls. It is served with the other guides during normal operation; the repair-only listener does
not link to or serve those guides.

## Make the new invoice series

If the backup has no usable time zone, the clock times show UTC. Recovery keeps the saved zone unchanged.

### From a backup file

On "Restore this backup?", under **Before you restore**, tick "No other working box has newer
sales.", "The old box and any spare box are switched off." and "Nobody else is setting up or
restoring a box for this business.", each only once it is true, then choose **Restore backup**. With
a tick missing the page marks it and sends nothing (`apps/setup/src/screens/restore-check.test.ts`,
"pressing Restore with nothing ticked marks each tick and counts them").

When the box recorded a handover, the page also says "Another box may have taken over" and asks for
its own tick that the replacement box is switched off for good (the same file's "Restore waits for
the replacement's own tick when it is %s, then sends the answer").

The box first checks whether the old box still writes to its backup location (the same file's
"checks the old box when Restore is pressed, before the countdown"). If it does, or the box cannot
tell, the page says "The old box may still be working": tick "The old box is switched off for good."
once that is true, and choose **Restore backup** again (the same file's "the top-level answer is true
only after the box asked and the old-box tick was ticked" and "a check the box could not make asks
the old-box question too"). A tick taken off, or the other master key changed, while the box copies the file or is
checking stops that press, even if it is put back: choose **Restore backup** again (the same file's
"a tick withdrawn and put back while the old box is checked needs a new press" and "the other master
key changed while the old box is checked needs a new press, which sends the new key"). After a press
that marks something, **Restore backup** stays grey until each marked tick and key is given (the same
file's "Restore works before the first press, is greyed after a press that fails, and works again
once every answer is given").

When the box cannot use or read the file after **Restore backup** is pressed, the page goes back to
choosing the file, with "The backup file was not accepted." under the list, and restores nothing
(`restore-screen.test.ts`, "a drive file %o refused while the box copies it at Restore goes back to
the list and says so under it" and "a drive file refused %s for the countdown, the old box confirmed
off, goes back to the list and says so under it (%o)"). If the USB stick has been pulled out, the
file is no longer listed: the line under the list can say "Choose a backup file." instead, and the
line above the buttons says "The backup file could not be read." until another file is chosen or the
master key changes (the same file's "a file that could not be read because its stick is gone says so
on the page before, until %s").

"Getting ready to restore" then compares the clocks by itself, counts down the box's wait and starts
the restore when the box has chosen the new series. It has no **Proceed**, **Clear** or **Edit these
details** and does not list the series
(`packages/fiscal-verifactu/src/setup/recovery-hour-automatic.browser.test.ts`, "starts by itself and
sends the page's two ticks", "draws no ticks, key field, venue details or step buttons" and "tells
the page once when the minute is chosen, and draws no series"). When the box cannot check its time
over the internet it asks the same clock questions as the other restores (the same file's "shows the
clock question unchanged when the box cannot check its time"). **Cancel** goes back to "Restore this
backup?" with the ticks kept and nothing restored (`restore-check.test.ts`, "Cancel goes back with the
ticks kept and nothing sent").

If the box refuses the restore at the end for a reason other than the file or its master key, the
page reviews the file again by itself. When it is still the same backup, the page keeps the three
ticks and shows the refusal (`apps/setup/src/setup-app-recover.test.ts`, "a send refused at the
minute returns to the check page with its words"). When it is another backup, the page has no ticks
and says "The backup file changed after you reviewed it." whatever the refusal was (the same file's
"a send refused because the file changed opens the swapped backup's check page with no ticks" and "a
send refused because %s opens a swapped backup's check page saying the file changed, with no ticks
and the title focused"). The replacement box's tick is asked for again at every
review (the same file's "a send refused because a replacement %s was not confirmed off
returns to the check page with the question, unanswered at every review"). When the refusal is about
another master key, the same backup's page opens with the cursor in that key's empty field, the
refusal under it and **Restore backup** grey until it is filled (the same file's "a send whose
refusal %s returns to the check page asking for that key at once, its words under the empty field").

### From your backup location or Waitron Cloud

The page lists the backup's environment, country, taxpayer NIF and time zone one to a row, and after
**Proceed**, when the box's time service is not synchronised and the clocks differ, the clock step the first-setup runbook describes
(`recovery-hour.browser.test.ts`, "Check this venue lists the backup's details one to a row, and no
clock rows" and
"clocks that differ show one time per clock and ask which is correct; The box and Both times
are wrong send nothing"). There, **This device** sets the box's clock and the page makes the series with nobody
pressing (the same file's "a restore on clocks that differ sets the box's clock from This device
and makes the series with nobody pressing"). Before **Proceed**, **Edit these details** sends nothing and goes back to choosing the
backup (the same file's "Edit these details sends nothing and asks to go back to choosing the
backup", and `apps/setup/src/screens/recovery-copy.test.ts`, "Edit these details from the restore
page goes back to choosing the backup and sends nothing"). Once the series are made the page shows
"We've created these invoice series:"; the key and statements stay on the page, hidden, for the restore to
read.

There is no "last hour" question (`recovery-hour.browser.test.ts`, "asks no last-hour question and
offers no clock confirmation while the internet time service vouches for the clock"). Enter the master key, tick both statements and "These details are correct.", in any order, and
press **Proceed**. The invoice series is the code at the start of every invoice number; recovery
creates new ones so the box never repeats the old box's. Until **Proceed** the page sends nothing
to the box (the same file's "the key, both statements and the details tick send nothing until
Proceed"). After **Proceed** the box asks its internet time service whether it is synchronised and
compares its own clock with the clock of the device showing the page (AEAT's time is not read for
it), and when the time service is synchronised the page asks the box for the invoice series, all by
itself (`recovery-hour.browser.test.ts`, "decodes the printed key and sends independent recovery
declarations before selecting"); when only the two clocks agree it shows both times and asks for the series once the person
presses **Confirm the time**; nobody types a time (the same file's "when only this
device agrees, Confirm the time compares again and selects with confirmed"). Changing or clearing the key, either
statement or the details tick stops it, and putting it back sends nothing until **Proceed** is
pressed again (the same file's "an edit to a declaration stops the wait, and putting it back sends
nothing until Proceed" and "an edit to the details tick stops the wait, and putting it back sends
nothing until Proceed, as a statement does").
After the box refuses the key, the key's error shows under the key until the key changes, **Clear**
is pressed or **Proceed** is pressed again, and **Proceed** stays enabled while the key, both statements and the details tick are in: pressing it
sends the key again. Unticking a statement or the details tick disables it until it is ticked again
(the same file's "after the box refuses the key, Proceed stays enabled, and pressing it sends the
key again and makes the series" and "after the box refuses the key, unticking %s disables Proceed
and ticking it again enables it, and the key's error stays under the key until the key changes").
Besides **Clear** and **Edit these details** the page has one main button; what it reads in each
state is the same file's "while %s the restore page's one button reads %s".

### The clocks and the wait, for every restore

A page shown on the box's own screen runs on the box's clock, so it does not count as the second
clock (`apps/server/src/request-from-box.test.ts`;
`packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`, "a browser on the box itself
is no second clock"). The box's clock must be within 30 seconds of every other clock it reads, ahead
or behind (`packages/fiscal-verifactu/src/hour-clock.test.ts`, "a
name needs a second clock within 30 seconds of the box").

The new series are named from the box's clock: five symbols for the UTC minute. The box also reads
the selected backup and any database still on the disk. If a name there already holds the minute
the box would take, the page counts down to the next free minute and checks again by itself (see the list below;
`packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`, "D1: a name at the settle
target in the surviving database"). A later name, or invoices dated after the box's time, no
longer stop the restore (the same file's "selected although a later name is known" cases;
`apps/server/src/hour-recovery-host.test.ts`, "selects at the ordinary wait although the backup's
newest record is later"). Names made after the backup, or by a box this one
never saw, are invisible to it, and a later name held only in the database the restore replaces is
not in the database the restore places (`apps/server/src/hour-recovery-placement-3.test.ts`, "places an older
selected hour over a newer surviving %s destination").

If the backup holds sales dated after the box's time, the restore finishes
(`apps/server/src/hour-recovery-host.test.ts`, "a restore below the backup's newest invoice names
its minute, and the sale after it is taken, dated by the box's clock"; the test runs the restore's
hooks, not the restore route and the restart after it).

After the clocks pass, the box waits 90 to 150 seconds before it takes the name, and the page
counts down (`packages/fiscal-verifactu/src/hour-selection.test.ts`, "restore waits until a minute
start 90 to 150 seconds after its check"; `recovery-hour.browser.test.ts`, "explains a waiting
restore with a countdown that goes back to the server at zero"). Keep the page open. A reloaded
Cloud restore page is a new restore and starts a new 90 to 150 seconds: it makes a new restore
event each time it opens (`apps/setup/src/screens/recovery-copy.ts` mounts the page with no
binding, and `apps/setup/src/screens/recovery-allocation.ts` then uses
`eventId: crypto.randomUUID()`), and the box keeps each event's wait apart
(`packages/fiscal-verifactu/src/hour-selection.ts`, `sameEvent`). No test reloads a
restore page end to end. At zero the page goes back to the box by itself. For a backup location or
Waitron Cloud copy, during the countdown it shows no button but **Clear** (`recovery-hour.browser.test.ts`, "while %s the restore page's one
button reads %s", its "a countdown after a press" row). Once that copy's invoice series are made, the page lists
them and no longer shows that button (the same file's "once the series are made, the page's one
button is gone"). What the page shows when it cannot go ahead, and what it asks for:

- **No second clock** (the box's time service is not synchronised, and the page is on the box
  itself): the page says the box's time must be correct and it cannot check it over the
  internet, then lists two choices: fix the internet connection, or open the page at the address it
  names (the box's first network address, or `waitron.local` when it has none) on a phone or till on the venue's network and carry
  on there. It checks again about every 15 seconds and carries on by itself (`recovery-hour.browser.test.ts`,
  "with no second clock it explains itself and carries on when the internet arrives", and "with no
  second clock it lists the two ways on, naming the box's address, then says the box's screen does
  not count (%s)").
- **The clocks differ by more than 30 seconds** (the box's time service is not synchronised): the
  page shows the box's time and this device's, and asks which is correct; **The box** and
  **Both times are wrong** say to correct this device's time and reconnect to the box, and **This
  device** sets the box's clock. It does not
  retry by itself; press **Compare the clocks again**, which
  carries on to the invoice series once the clocks agree, except that when the box cannot check its
  time over the internet it shows both times and waits for **Confirm the time** (`recovery-hour.browser.test.ts`, "a clock
  refusal shows each clock's reading and no countdown, and waits for Compare the clocks again",
  "Compare the clocks again after Proceed carries on to the series once the clocks agree" and
  "Compare the clocks again with no internet time, once the clocks agree, offers Confirm the time and
  sends no select until it is pressed").
- **The minute this box would use is already taken**: for a backup file the page shows its ordinary
  countdown (`packages/fiscal-verifactu/src/setup/recovery-hour-words.ts`, `restoreWaitWords`);
  otherwise it says "This invoice series code has already been used. Waitron creates a
  new one by itself when the countdown ends." and "New invoice series in 03:00", counting down in minutes and
  seconds to the next free minute with no button to press; it checks with the box again by itself and keeps the sentence up through the box's ordinary wait that follows (`recovery-hour.browser.test.ts`,
  "a minute in use shows one countdown, checks again quietly and keeps saying why"). If one of those
  checks is lost on the network, the countdown carries on and the page checks again about every 15
  seconds; once the countdown reaches 00:00 it stays there until a check gets through
  (`recovery-hour.browser.test.ts`, "a lost re-check during a taken minute keeps counting and checks
  again"; `clock-wait.browser.test.ts`, "a taken minute's figure stays at 00:00 while lost re-checks
  repeat"). An answer from the box the page cannot read still shows the page's failure message
  (`recovery-hour.browser.test.ts`, "an answer it cannot read during a taken minute shows the failure"). If this attempt
  has already chosen its name and that name then turns up in the box's records, the attempt is refused
  (`minute_in_use`, with no time; `packages/fiscal-verifactu/src/hour-selection.test.ts`, "a pick is
  refused when a record naming its own minute appears after it"). The page says this is a fault in
  Waitron and that reloading the page and starting the restore again makes a new restore, which
  creates new invoice series (`recovery-hour.browser.test.ts`, "a stored pick found taken names the
  fault and how to start the restore again (%s)").
- **The box's clock is earlier than a time it has already used** (the page says "The invoice series
  cannot be created yet: this box's clock is earlier than a time it has already used for invoice
  series.", with no time given): the box's clock has gone back behind the name this attempt already
  chose. It does not retry by itself; once the box's clock reaches the moment this attempt chose its
  name, press **Compare the clocks again**
  (`packages/fiscal-verifactu/src/hour-selection.test.ts`, "a backward clock refuses existing
  material and retains its spent hour"; `recovery-hour.browser.test.ts`, "a later minute in use is
  explained and does not count down", and the "a later minute is already in use" row of "while %s
  the restore page's one button reads %s").

For example, a restore whose clocks are compared at 09:00:04 UTC on 24 October 2026 waits until
09:02:00 and takes `0D0RY` (`hour-selection.test.ts`, the same restore test). With prefixes `A`,
`FF`, `R` and `RF`, that prepares `A-0D0RY`, `FF-0D0RY`, `R-0D0RY` and `RF-0D0RY` for future invoices. Recovery
keeps recorded invoices and their recovered counters, retires the old active series from further
issuance and starts the new series at one. It does not reuse the old series from the restored
counter position.

Follow the form's preparation and restore steps. Preserve the exact selected source and retained
operation if interrupted. The host checks the event, source, target and recovery authority again;
a started marker by itself grants no activation. Do not delete a staged request, key file or
spent-name record to retry. An uncertain outcome needs inspection rather than a new submission.

The box makes the new series when it places the backup, after the restart the restore asks for, and
it asks its internet time service again at that moment whether it is synchronised. If it is not,
the start still carries on when the box's operating system has not restarted since the restore
page confirmed the time (the same boot id) and its clock has not been stepped by more than a second
since (`apps/server/src/hour-recovery-placement-3.test.ts`, "a fresh-box Cloud restore places
without an internet clock while the box stayed on since the page's select"). Otherwise, or if the
clocks it compares disagree, or the box's clock moves during the check, placement is refused
(`sif.allocation_invalid`, `second_clock_missing`, `clock_disagreement` or `clock_corrected`), the
staged restore is kept (the same file's "a fresh-box Cloud restore refused at placement after a
switch-off for no internet clock keeps its request and places on the next start"), and the start
waits instead of failing; a wait does not count towards the start-failure page. How long a Cloud
download took makes no difference to this (0 and 31 seconds were tried while building A1385; no
test keeps that comparison).

While the start waits, the box's usual address answers every page with "The box is restoring
your backup and is waiting to confirm its time." and every other request, apart from the waiting
page's own `/restore-clock/` routes, with 503 `server.waiting_for_clock`
(`apps/server/src/start-clock-waiting.test.ts`, "answers %s with the waiting page in English,
asking for the key" and "answers %s %s with server.waiting_for_clock"). The listener serving it
answers `/legal/*`, `/ca.crt` and `/setup/trust` ahead of it (`apps/server/src/recovery-listener.ts`),
and with box TLS that is not usable serves none of it. The setup page where
the restore was started keeps the key it sent in its memory, never in storage, and
shows both times on the same page, with **Confirm the time** and **This device**
(`apps/setup/src/setup-app-recovery-credentials.test.ts`, "after a successful %s restore the done
screen holds the master key it sent, and nothing else"; `apps/setup/src/screens/done-screen.test.ts`,
"asks for the time on the screen itself when the restore's start waits for it"). If that page was
reloaded or closed, open any page at the box's address on a phone, computer or till and enter the
selected backup's master key: the waiting page then shows the same step
(`apps/server/src/start-clock-waiting-page.test.ts`, "with the key, shows the done screen's step
with both times and their dates"). The key is taken as printed, in any case and spacing, or as the
secret the setup page sends (the same file's "takes the master key as printed on the recovery pack,
typed in lower case without spaces"; `start-clock-waiting.test.ts`, "the clock page accepts the master key
typed %s"). The page takes the key typed only; it offers no recovery pack PDF
(`start-clock-waiting-page.test.ts`, "the page labels the field Master key with no hint, says 'type
the master key below' and offers no PDF (%s)"). Every clock route refuses a missing or wrong key
(`start-clock-waiting.test.ts`, "/restore-clock/%s refuses a missing or wrong key, keeping and
setting nothing"), and a request from another site's page (`restore.clock_origin_refused`, the same
file's "/restore-clock/%s refuses the right key from another site's page (%o)"), and the box's own
screen does not count. The waiting page leaves for the server once the wait ends
(`start-clock-waiting-page.test.ts`, "leaves for the server once the wait ends without a
confirmation, as when its time service synchronises").

**Confirm the time** is kept only when the two times agree within 30 seconds; **This device** sets
the box's clock from the device's time. The box looks every 15 seconds and tries the restore again
at the first look that finds a confirmation kept since its last try, or its internet time service
synchronised; it never tries again without one of them (`apps/server/src/node-entry.test.ts`,
"tries again at the next look once a device's time agrees, handing that confirmation to the try",
"tries again at the look that finds the time service synchronised" and "with no confirmation and
the time service never synchronised, never tries again"). A try that refuses again drops the
confirmation it was given (the same file's "drops the confirmation a refused try was handed, so the
start asks again"), and the setup page asks for the time again (`done-screen.test.ts`, "asks again
when a poll after its confirmation says the server holds none"). If the waiting page cannot be
served, or the restore is refused for another reason, the start counts as failed. The box restarts
by itself after a failed start (`restart: unless-stopped`, `deploy/compose.yml`); after three failed
starts in a row (`RECOVERY_AT`, `apps/server/src/recovery-state.ts`) it shows the start-failure
page. It says "The box could not make its new invoice series." and explains that this box cannot
finish starting without a new series (`apps/server/src/recovery-surface.test.ts`, "names a refused
series in both languages"). On that page you can choose **Retry a normal boot**. You see **Throw
this restore away** only when
the restore holds administrator password checks from the selected backup and the page is open over
HTTPS (`renderRestoreDiscard`, `apps/server/src/recovery-restore.ts`); the restart and the
three-start count are read, not run here.

## Keep the resulting evidence

After the restore, follow the guide's
[After a recovery](../../apps/server/src/guide/en/backup-recovery.md#after-recovery).

Ordinary reboot and exact completion keep the current activation.
They do not take another name. Keep the recovery pack that holds the
key each retained backup needs, and check the restored box's outcome before using the till. The
pack setup makes holds the master key on its one page
(`packages/fiscal-verifactu/src/initial-hour-setup.test.ts`, "the command path writes recovery pack
1 holding the master key and no box key, in %s").

Signed paper allocations, Cloud allocation receipts and random emergency identities are historical
formats. Their old environment-file collectors do not provide authority through the current
production preparation API. Shared Cloud accounts, backup access and recovery approvals continue
to serve their separate purposes. The [hour-code design](../superpowers/specs/2026-10-16-a679-hour-coded-series-design.md)
records the limits of clock and operator assurance; the
[two-box design](../superpowers/specs/2026-10-21-a947-two-box-failover-design.md), §6.5 and §6.7,
replaces its hour names with minute names and its clock confirmation with the 30-second rule.


<a id="a-working-box-keeps-its-fiscal-identity"></a>

## Starting a new chain on a working box

You cannot start a new chain on a working box while keeping its database, except to
[switch it after an invoice identity conflict](#switch-a-running-box-after-an-invoice-identity-conflict)
or by [upgrading it to a release with another producer](release.md#when-the-producer-or-the-system-code-changes).
Use the restore procedure
for a replacement box, or promote a previously admitted spare. Those paths retain the clock,
history and authentication checks described above.
