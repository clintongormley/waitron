# Recover a box with its recovery pack

Choose a usable archive, bucket copy or Waitron Cloud backup, then find the recovery pack that
holds that copy's master key. A pack made with a newer master key does not open an older
backup. A backup file opens with that master key; keep your Cloud login separate from it.

If you use **Save a backup** on the failed-start page, check the file in Downloads and leave the old box off. The pause in automatic retries lasts only until the process restarts.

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
old identity and restarts invoice numbering at one. It leaves the
original rejected record rejected and its filing case open. It neither restores a backup nor fixes
missing history or proves that another box stopped. The payment loop can finish a captured bill
without collecting again. Do not charge that customer a second time.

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

For a file, a backup location or Waitron Cloud, **Review backup** opens "Restore this backup?".
For a location, **Backup date** shows the last write the box could establish, or **Unknown**
when it has no such time. The settings date could be earlier than the last sale
(`apps/setup/src/screens/restore-bucket-screen.test.ts`, the **Backup date** cases).

For a file, Review also reads the backup location the file names, for up to 15 seconds. If that
location was written more than 2 minutes after the file was made, the page shows **Live backup**
with the date and, over HTTPS, **Use the live backup instead**. A page without that row does not
prove the file is the newest copy: the box also shows none when it cannot read the location
(`apps/setup/src/screens/restore-check-live-backup.test.ts`,
`apps/server/src/recovery-backup-preview.test.ts`).

If Waitron Cloud offers **Use the live backup instead**, you can review that newer copy
under the same approval. If **Review backup** says the old box may still be working, keep it
off and try again 11 minutes after the last upload. The check allows one minute for clock
differences on top of ten quiet minutes (`apps/server/src/restore-stream.test.ts`, the Cloud
shutdown confirmation case). There is no checkbox to override this check.

If the box cannot use the copy, "This box cannot restore this backup" gives the reason.
**Choose another backup** returns to "Join or recover an existing restaurant". For Cloud, it returns
to the Cloud page and its list of copies (`restore-check.ts`, `restore.cannot.another`).

Use the master key for the copy. Choose its recovery pack PDF, scan the pack or type the key.
For a file or a location, the check page may ask for a second key under "This backup needs
another master key". A Cloud key refusal marks the key on the Cloud page
(`setup-app-recover.test.ts`, the refused key cases). A typed key still has to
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
the box no longer holds the staged copy"). An uploaded file is read again in the same way only while
the box still holds it: a restart forgets it, so upload it again.

Confirm that the former seller is stopped and no parallel recovery is underway. Selecting a
fresh name does not stop a copied or returning machine. Arrange recovery with the business's
other venues so that only one fresh setup or recovery runs at a time.

## Recover while first setup is blocked

If the page offers **Recover from backup** and **Set up again**, choose **Recover from backup**
and have the backup’s master key ready. You may lose sales made after that backup. **Set up again** opens a fresh setup
instead. If setup stopped before the restaurant could trade, choose **Start again**.

If another box is running Waitron and you see **Add this box as a spare**, choose it. After
the restart, enter the main box’s address to join it. To continue with recovery or a fresh
setup on this box, choose **Set up this box as the main Waitron server**. Confirm that choice
or **Start again** only if any replacement box is switched off for good. The box sets its old files aside and
restarts. After **Start again**, choose **Join or recover a restaurant**. After **Recover from backup**, the page
opens that choice of recovery sources for you. Choose your copy and follow
[Check the selected copy](#check-the-selected-copy) and [Start the restore](#start-the-restore).

## Start the restore

If the backup has no usable time zone, the clock times show UTC. Recovery keeps the saved zone unchanged.

### Confirm the backup

If another box still runs the restaurant, choose **Add this box as a spare** to join it.
Set up this box as the main box only when the old box, its replacement and any spare
boxes are off for good. Check the number shown if another box took over.

On "Restore this backup?", confirm that no other working box has newer sales and nobody
else is setting up or restoring a box for this business. Choose **Restore backup**.
If the choice appeared after Review, **Back** returns to it. Press **Back** again to
return to the source. If you chose before Review, **Back** returns to the page where
you chose the backup. If you chose while the box checked your backup location,
**Back** returns to the backup list.

For a backup location, the box checks for recent writes at Review. For a file or Cloud,
it checks before the countdown. It checks again when you send the restore. If it reports
a write at a time you haven’t confirmed, check which box is still running before you choose
again. Two writes can fall in the same minute. If the check gives no time, your earlier
choice of main box counts (`apps/setup/src/restore-refusal.ts`, `answeredWrite` and
`checkThenRetry`, and the refused sends in `apps/setup/src/setup-app-recover.test.ts`).

A tick taken off, or the other master key changed, while the box copies the file or is
checking stops that press, even if it is put back: choose **Restore backup** again (see `apps/setup/src/screens/restore-check.test.ts`,
"a tick withdrawn and put back while the old box is checked needs a new press" and "the other master
key changed while the old box is checked needs a new press, which sends the new key"). After a press
that marks something, **Restore backup** stays grey until each marked tick and key is given (the same
file's "Restore works before the first press, is greyed after a press that fails, and works again
once every answer is given").

When the box cannot use or read the file after **Restore backup** is pressed, the page goes back to
choosing the file, explains under the list that the box could not open the file, and restores nothing
(`restore-screen.test.ts`, "a drive file %o refused while the box copies it at Restore goes back to
the list and says so under it" and "a drive file refused %s for the countdown, the old box confirmed
off, goes back to the list and says so under it (%o)"). If another file was uploaded meanwhile, the
page also goes back to choosing the file, chooses the newer one and asks you to review
the changed file under the list (`restore-screen-upload.test.ts`, "says once, under the list,
that the file was replaced before %s"). If you remove the USB stick and no backups
remain, “Backup file” turns red without a sentence underneath. Above the buttons you see
“This box couldn't read this backup file. Check that the USB drive is still plugged into the box, then choose the file again. 1 field is not valid.” until you choose another file
or change the master key (`restore-screen.test.ts`, "a file that could not be read because its stick is gone says so
on the page before, until %s").

"Getting ready to restore" then compares the clocks by itself, counts down the box's wait and starts
the restore automatically. If **Check the time** opens, compare both clocks before choosing
**Yes**. If both agree but are wrong, choose **No**, correct this device and choose **Check again**
(`packages/fiscal-verifactu/src/setup/recovery-hour-automatic.browser.test.ts`,
"asks once and continues once after Yes, even when the person first corrects the device").
**Close** in the window or **Cancel** on the page goes back to "Restore this
backup?" with the ticks kept and nothing restored (`restore-check.test.ts`, "Cancel goes back with the
ticks kept and nothing sent").

### From a backup file

If the box refuses the restore at the end for a reason other than the file or its master key, the
page reviews the file again by itself. When it is still the same backup, the page keeps both
ticks and shows the refusal (`apps/setup/src/setup-app-recover.test.ts`, "a send refused at the
minute returns to the check page with its words"). When it is another backup, the page has no ticks
and asks you to review the changed file whatever the refusal was (the same file's
"a send refused because the file changed opens the swapped backup's check page with no ticks" and "a
send refused because %s opens a swapped backup's check page saying the file changed, with no ticks
and the title focused"). If the box refuses the replacement confirmation, choose main or spare again (the same file's "a send refused because a replacement %s was not confirmed off
returns to the check page with the question, unanswered at every review"). When the refusal is about
another master key, the same backup's page opens with the cursor in that key's empty field, the
refusal under it and **Restore backup** grey until it is filled (the same file's "a send whose
refusal %s returns to the check page asking for that key at once, its words under the empty field").

### From your backup location or Waitron Cloud

When you review a copy from your backup location again, the box downloads it again.
For Waitron Cloud, the box can reuse the encrypted file for up to an hour between reviews,
until approval expires or you replace or clear the copy. It checks with Cloud and verifies
the file again before using it (see “the approved Cloud download” in
`apps/server/src/cloud-recovery-v2.test.ts`).

The page repeats the review automatically when the box asks
about the old box or its replacement, cannot reserve a minute, or needs another key for a
location. Check the question before trying again. Only the same copy keeps both ticks.
If the copy changes during the countdown, the page returns to the location or Cloud details
(`apps/setup/src/setup-app-recover.test.ts` and the changed-copy cases in
`restore-bucket-screen.test.ts` and `cloud-restore-screen.test.ts`).

### The clocks and the wait, for every restore

A page shown on the box's own screen runs on the box's clock, so it does not count as the second
clock (`apps/server/src/request-from-box.test.ts`;
`packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`, "a browser on the box itself
is no second clock"). The box's clock must be within 30 seconds of every other clock it reads, ahead
or behind (`packages/fiscal-verifactu/src/hour-clock.test.ts`, "a
name needs a second clock within 30 seconds of the box").

The box uses the UTC minute to name the installation. The box also reads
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
start 90 to 150 seconds after its check" and `restore-check.test.ts`, "Restore after Cancel is a
new restore event with its own countdown"). Keep the page open. At zero the page checks with
the box again by itself.

- **No second clock** (the box's time service is not synchronised, and the page is on the box
  itself). The same wait applies when the box and internet disagree and the browser has no
  reading. The page says the box's time must be correct and it cannot check it over the
  internet, then lists two choices: fix the internet connection, or open the page at the address it
  names (the box's first network address, or `waitron.local` when it has none) on a phone or till on the venue's network and carry
  on there. It checks again about every 15 seconds and carries on by itself (`recovery-hour.browser.test.ts`,
  "%s it explains itself and carries on when the clocks agree", and "with no
  second clock it lists the two ways on, naming the box's address, then says the box's screen cannot
  confirm the time (%s)").
- **The clocks differ by more than 30 seconds** (the box's time service is not synchronised): the
  **Check the time** window asks which clock is correct. Choose **This device** to set the
  box's clock from this device. If you choose **The box** or **Both times are wrong**, correct
  this device's time, reconnect to the box and choose **Check again**. If the clocks agree
  and internet time is still unavailable, check both times before choosing **Yes**
  (`recovery-hour.browser.test.ts`, "asks again if the clocks differed after Yes and the device
  was corrected").
- **The minute this box would use is already taken**. The page counts down to the next free
  minute (`packages/fiscal-verifactu/src/setup/recovery-hour-words.ts`, `restoreWaitWords`).
  If one of those
  checks is lost on the network, the countdown carries on and the page checks again about every 15
  seconds; once the countdown reaches 00:00 it stays there until a check gets through
  (`recovery-hour.browser.test.ts`, "a lost re-check during a taken minute keeps counting and checks
  again"; `clock-wait.browser.test.ts`, "a taken minute's figure stays at 00:00 while lost re-checks
  repeat"). An answer from the box the page cannot read still shows the page's failure message
  (`recovery-hour.browser.test.ts`, "an answer it cannot read during a taken minute shows the failure"). If this attempt
  has already chosen its name and that name then turns up in the box's records, the attempt is refused
  (`minute_in_use`, with no time; `packages/fiscal-verifactu/src/hour-selection.test.ts`, "a pick is
  refused when a record naming its own minute appears after it").
- **The box’s clock is earlier than a time it has already used**. The clock has gone back behind the minute this attempt chose. Once the box’s clock reaches that time,
  press **Check again** beside **Cancel**
  (`packages/fiscal-verifactu/src/hour-selection.test.ts`, "a backward clock refuses existing
  material and retains its spent hour"; `recovery-hour.browser.test.ts`, "a later minute in use is
  explained and does not count down", and the "a later minute is already in use" row of "while %s
  the restore clock action is %s").

For example, a restore whose clocks are compared at 09:00:04 UTC on 24 October 2026 waits until
09:02:00 (`hour-selection.test.ts`, the same restore test). Recovery keeps the recorded invoices and restarts numbering at one.

Follow the form's preparation and restore steps. Preserve the exact selected source and retained
operation if interrupted. The host checks the event, source, target and recovery authority again;
a started marker by itself grants no activation. Do not delete a staged request, key file or
spent-name record to retry. An uncertain outcome needs inspection rather than a new submission.

When the box places the backup after the restart, it checks again whether its internet time service is synchronised. If it is not,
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
page (`apps/server/src/recovery-surface.test.ts`). After five minutes without a page visit,
report download or form submission, the box retries automatically, unless the saved cause waits for
another version (`waitsForAnotherVersion`, `apps/server/src/start-failure-cause.ts`).
Choose **Try again**, where the page has it, to try sooner.
An open page goes on by itself when Waitron starts, or shows the new failure if it does not.
If the page says the recovery could not be discarded completely, automatic retries stop.
You see **Discard
this recovery** only when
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
formats. The old collectors for the first two do not provide authority through the current
production preparation API; the one for random emergency identities is deleted (A2771). Shared Cloud accounts, backup access and recovery approvals continue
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
