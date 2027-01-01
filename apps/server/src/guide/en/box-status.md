# Box status

**Box status** shows, on one page, whether each part of the box is working: sales, the tax agency,
backups, printers, card readers, the clock and disk space. It is also where you free space
on the box when its disk fills up, and where a Manager or Admin restarts Waitron on the box when
an alert says to. To read the box's log, use **Diagnostics** instead.

Open **Selling** to check sales, filing, printers and card readers. Choose **Box** for backups, the clock, disk space, the network and power controls. **Upgrades** shows the **Waitron version**, the automatic upgrade settings and, while there is an update, **Box system**. Each tab’s dot shows its most urgent problem.

## Open the page {#open}

On the box’s own screen, the dashboard shows **Open on your phone** when you save or choose a file or print from the browser. Connect your phone to the same network, scan the code, sign in and repeat the action on your phone. For an outside link, just scan the code. If you choose **Go live**, the window is called **Go live from your phone or computer**: scan the code and sign in, and the page opens there. Waitron printers still print as usual.

On the box’s own screen you can preview and save a new problem report only when signed in, online and able to save reports. You cannot download it there.

To keep a file about a problem in the dashboard, choose the speech-bubble button with an exclamation mark
in the top banner (**Report a problem**). Open the dashboard
over HTTPS if the button is missing.
When signed in and online, open **Technical details** to check the file. Choose **Report a problem** to save it on the box for managers and administrators. Before signing in, while offline or with access only to inspect invoices, you can download it on another device. Sending to Cloud is a separate step after saving.

If **Technical details** shows a **Cloud attachment**, check it before saving. After saving, choose **Send to Waitron Cloud** to send it. It contains error codes, the Waitron version and basic installation details. The box tells you whether Cloud received it or the box will try again. If you send it with a description, the description waits on the box for an administrator to review. As an administrator, you send your own description directly.

During setup, choose **Report a problem** in the page header. You can keep a report even if
the box cannot answer or this already-open page loses its connection.

On another device, describe what happened, check the download preview and choose **Download report**.
The download includes your description and this browser’s recent activity. Keep passwords,
payment details and personal information out of your description.

If Waitron does not start, or stops by itself, the box shows a page that says so. On that page, choose **Technical details** at the bottom to read the error and the log. On another device, you can also choose **Download details**. The file, in English, contains the error code, the Waitron version and the latest lines of the box’s log, or says why the log was left out.

If the disk is full, look under **What is using the space** at the bottom of the page. The largest items come first.

Open **System → Box status**, just above **Diagnostics**. Only people who have **Manage backups, updates and certificates**
see it.

The page reads the box again about every 15 seconds, so you can leave it open. These automatic
reads do not count as activity, so an open page does not keep you signed in.

On a replaced box, you see only Clock, Disk space and Network, without tabs. You can restart a replaced box. It does not offer **Free** or Wi-Fi changes.

## Read the box’s log {#diagnostics}

Open **System → Diagnostics**. The list starts with warnings and errors and shows times in the
venue’s time zone. Use the date in front of the time to spot entries from earlier days. Search by
event, detail or request ID. You can leave out accents or enter part of a request ID. To reproduce a problem, choose **Turn on detailed logging**. Right after
reproducing the problem, choose **All levels (last 5 minutes)**.

Under **Problem reports**, choose **Refresh reports** to see new reports from tills and the dashboard. Open a report to read the description, expand **Technical details** or choose **Download report**. **Delete…** removes the report from the box once you confirm. The box adds a report of its own when it cannot read all of an answer from the tax agency (AEAT).

As an administrator, read staff descriptions under **Problem descriptions awaiting review**.
Choose **Send description** to share one with Waitron Cloud or **Discard description** to delete
it from the box. Use **Refresh descriptions** to check for new submissions.

## Read the rows {#rows}

A row without a dot shows no problem.

- **Green** means the part is fine.
- **Amber** means something needs attention or has not been set up.
- **Red** means something can't be saved or paid: the disk is full, the clock is too wrong to
  record a sale, or payments wait for the box's time to be confirmed. Each of these also turns
  **Sales** red.

A row shows the alerts for that part. The **Backups**, **Spare box**, **Printers** and
**Card readers** rows have a **Go to …** button, such as **Go to Backups**, that opens their own page
when you can open the page and the row is amber, red or marked **Not needed**. An alert that has a page of its own adds a button for that page too.
Alerts that belong to none of the rows are counted above the tabs, beside **See all alerts**.

In **Tax agency**, select **filing case** where it appears in an incident or a summary for one
open case. The case opens over [Fiscal filing](fiscal-filing.md#cases). Ctrl-click, Cmd-click or
the browser’s link menu opens it in a new tab. When a reason or the summary covers several records,
**Go to Fiscal filing** opens the list.

When nothing is wrong, each row says:

- **Sales**: **Recorded normally**, with the time under **Last sale**.
- **Tax agency**: **Sent normally**, and when the box last had records accepted by the tax agency
  (the time, by the box's own clock, that the box began that round of sending). A box that does not
  send records to the tax agency says so instead.
  Before your first live sale, you may see **Nothing to send yet**.
  In Demo and Preparation, you see **Practice sales are not sent**.
- **Backups** shows the latest time from your scheduled backups and live backup.
  If a backup is overdue, you still see the warning even when another copy is up to date.
  Open [Backups](backups.md) for the details.
- **Spare box** shows the copy on the spare box when one is paired.
  In that case, **Backups** covers scheduled backups only.
  It shows the measured delay in seconds and when the spare last applied an update.
  Keep both boxes on when you see **Receiving the latest changes** or **Rebuilding the copy**.
  If you see **The box cannot tell how recent the copy is**, open the **Servers** page to check the pair.
  A switch first brings this spare's copy up to date. The bell warns above a minute of pending changes and after two minutes without reaching the spare.
- **Printers**: **No problems reported**, and the names of the printers set up.
  Here and in the bell, you’ll see the station name if a dish sent in the last 24 hours has no printed ticket and the station has no printer or station screen in use.
- **Card readers**: **No problems reported**, and the names of the readers set up. A reader its
  card provider reports as offline shows here, as **“Bar” is offline.** While the bell or this page
  is open, the box asks the provider at most every five minutes, so it can show a few minutes late.
  This row is not there when card payments are turned off.
  If you use only standalone card machines, you’ll see their names without a dot.
- **Clock** shows whether the box is in sync with internet time. If the spare disagrees, or a device does while the box is not keeping time over the internet, compare both clocks before choosing which to correct.
- **Disk space**: how much space is free out of the total, and how much your data, the backups
  kept on the box, the logs and everything else take. **Everything else** includes about 8 MB
  the box keeps spare so that, on a full disk, it can still start and delete what it no longer
  needs. After a start that used that space, the tills stay stopped until about 24 MB is free and
  the box has put the 8 MB aside again.
  If you see **Disk not locked**, anyone who steals the disk can read everything on it.

If you don’t use printers or card readers, choose **Mark as not needed** on the empty row to remove its amber dot. Choose **Mark as needed** to bring it back.

Check **Waitron version** to see when the attempt finished and whether your box installed
the offered version or went back to the previous one.
If you receive an email about an upgrade
that rolled back, open **System → Box status → Upgrades** and check this row.

If an upgrade is waiting for a backup, check the version and when the last backup outside
this box was made. If you see only the version, the backup time is unknown. Choose **Go to Backups**
to check your storage.
A new backup alone doesn’t clear the warning. It refers to the last upgrade attempt.

If the upgrade can’t wait, choose **Upgrade without a new backup**. Check the version and
hours before you choose **Allow upgrade**. If the box fails during installation, you could lose
sales made since the last backup outside the box. Your permission covers only this version.
The box still tries a backup first. Turning off automatic installation or clearing the hours
also withdraws your permission.
To withdraw it before installation starts, choose **Wait for a backup**.

After a send to the tax agency has failed, the **Tax agency** row says how many records are
waiting, and whether the box is retrying them by itself or at least one is on hold. It also says
**Unsent since** and when the oldest of them was made.

If the alerts could not be loaded, the page still shows every row, though a part may look fine
when it is not; choose **Try again** to load them. If some checks could not be made, the page says
it may not show every problem.

## Set the overnight upgrade hours {#automatic-upgrades}

In **System → Box status → Upgrades**, **Automatic upgrades** shows whether upgrades are on and at what times. Choose **Change**. Enter the start and end in the venue’s
local time, with at least 60 minutes between them. You can end after midnight.

**Allow automatic installation** is on by default. While it is on, the box installs new versions by
itself during these hours, but only when nobody has sold or paid for ten minutes and no bill is
open. If backups outside the box are set up, it first makes sure that one is up to date. If it
cannot, it normally keeps its version and tries again the next night. If Waitron does not
start and the box shows the recovery page, it still waits for these hours, but normally
for neither open bills nor the backup.

With a spare box, the spare installs the new version first. The main box keeps selling and follows
at night, once the spare runs that version. If either box shows the recovery page, the repaired version is not
installed by itself. If the spare box fails in the few minutes in which the
main box changes version, the main box may still be waiting for it in the morning and sells nothing.
After ten minutes the main box emails the managers and administrators, if the restaurant has its own mail server.
For a real restaurant connected to Waitron Cloud, Cloud also emails the owner of the Cloud account, once at least two hours have
passed since the box last contacted it.
The main box starts selling by itself once the spare answers that it has not taken over. If the spare is switched off, the page on
the main box lets an administrator choose
[**Take over as the main box**](servers.md#carry-on).

The bell warns managers and administrators when an upgrade did not finish and the box went
back to the previous version, when the spare box could not be upgraded, when an automatic upgrade installed a new version that did not start
properly at first, when a new version was not installed because an up-to-date backup outside the box
could not be confirmed, or when a new version has been waiting for more than 14 days.

To pause installation and keep your hours, turn off **Allow automatic installation** and choose
**Save**. To skip installation of offered upgrades, clear both times and save. Choose **Cancel**
to leave your saved settings as they were.

## Update the box’s own system {#box-system}

The system that Waitron runs on needs security fixes from time to time. Open **System → Box status → Upgrades**. The **Box system** row is there only while there is an update, or the result of one, to show.

Choose **Prepare update**. The box downloads the fixes and installs them in a second copy of its system, while the tills keep selling. When the row says **The update is ready**, choose **Update and restart**. The page asks first: choose **Update and restart** to go ahead or **Stop** to leave it.

Every till stops selling until the box has started again. The box then checks the update, for up to ten minutes. The tills can sell meanwhile, and **Restart the box** and **Shut down this box** are greyed until the check ends. If the update does not work, the box goes back to the system it had before, so it may restart twice. If the box freezes, switch it off and on: it then starts with the system it had before. The row tells you whether the update worked.

If the row says that the disk was opened with the master key, shut the box down and switch it on again. Once it starts without asking for the master key, choose **Prepare update** again.

Managers and Admins can prepare and install the update, and the bell tells them when there is one.

With a spare box, the spare updates its own system by itself between 03:00 and 05:00, local time, even with automatic upgrades turned off. It does so only while both boxes are on. Only the spare restarts. Printers connected to it wait until it has started again. If its new system does not start properly, the spare goes back to the one it had before and tries again only once a new version of Waitron has been installed on it. The bell says when the spare box's own system is missing security fixes.

## Check the network {#network}

When your box can report its network, **Network** shows the wired connection and its address,
the current Wi-Fi name and the saved Wi-Fi name. Choose **Connect to Wi-Fi**, pick your network and
enter its password, then **Join**. Unsupported security stays listed but cannot be selected.

Changing Wi-Fi can disconnect this page. If you have no wired connection, keep a network cable
or the box's local screen available so you can reconnect. Enter passwords only through the
box's own HTTPS dashboard address.

To remove the saved network, choose **Forget saved Wi-Fi** and check the name in the
confirmation. **Stop** keeps it; **Forget saved Wi-Fi** asks the box to remove it.
To use that network again, scan and enter its password again.

Acceptance means the request reached the box. **Last change** reports what happened to the
running connection; the boot copy is reported separately. A pending or failed boot copy does
not promise Wi-Fi at the next boot. The card refreshes about once a minute, so the outcome can
take a couple of minutes to appear. If the request's outcome is unknown, check **Last change**
before trying again. If the network could not be loaded, choose **Try again**. If the card is
missing, reopen **Box status** to ask the box again.

## Try the waiting records again {#retry-now}

After a failed send, the box pauses before it tries again. If records still wait and the box has its certificate, choose **Retry now** in the **Tax agency** row to skip the pause.

After you press it, the row says how many records will be tried again. They may not go straight
away: the tax agency asks for a wait between two sends, and the records are tried when it allows
the next send, except that a full batch of 1,000 records may go at once. If the box still cannot
reach the tax agency, they wait again.

Without the certificate, the row tells you why the box cannot send records. Install the certificate in **Venue settings → Business**. The box tries again within five minutes.

## Recover an invoice identity conflict {#invoice-conflict}

If this box stops issuing invoices because its identity conflicts with a filing response or an
AEAT lookup, keep any old or copied box offline. A new identity does not stop another machine from selling.

Open `/recovery/fiscal-conflict` on this box over HTTPS. You need the venue's current master key;
signing in to the dashboard does not replace that key. Type the key in **Master key**, or choose
**Choose the recovery pack PDF** and pick the pack that holds it, or scan its master key QR code
with **Scan the recovery pack**, then choose **Check conflict**
to see the affected invoice and identity. Confirm that the old or copied box is offline and that
nobody else is recovering it, then choose **Compare clocks**. If the box cannot check its time over
the internet, the page then shows the box's time and this device's: check that both are right, then
choose **Confirm the time**.

If a minute is unavailable, wait for the countdown. The page checks again every five seconds.
When the wait ends, compare the clocks again. If the box cannot check its time over the internet,
the page asks you to confirm the time again: choose **Confirm the time**. Check the selected
identity, then choose **Switch identity** yourself. The countdown never switches it for you. Your
existing orders, payments and history are kept. Existing filing results and cases stay unchanged.
An invoice found by a lookup may be missing from this box's history.

If the answer is lost, the page checks the same attempt's result. An unconfirmed result is not a
successful switch. Use **Check conflict** to check again with the current key. Choose **Start a new
attempt** only when the page offers it; enter the key again and repeat the clock comparison.
**Stop** clears your entered key and confirmations and stops this page's checks. It cannot undo
a switch already committed on the box, so reopen the page and check its result if you stopped
while it was sending.

## Free space on the box {#free-space}

The **Free** button on the **Disk space** row shows how much it can free before you press it, for
example **Free 120 MB**. When there’s almost nothing to free, the button disappears. If the disk is low or full and backups take up space, you can open **Backups** from this row.

**Free** deletes only files the box no longer needs:

- crash reports older than a week
- log files older than the two newest
- what a backup that was cut off part way left behind

It never touches your sales, your settings or your backups. When it has finished, the page says how
much it freed.

While a backup is running, **Free** leaves the backup's working folder alone, including anything a
cut-off backup left there, and the page says those files are not counted.

The sizes under **Disk space** show what is filling the disk. In **Backups**, open the **Scheduled backup** page
to choose how many backups to keep. Leave without changing the settings to stop. Keep your database, backup
encryption key and saved backups.

Before each backup, when the disk is short of space, the box can delete its oldest backups on that
disk to make room. It never deletes the newest backup in a folder, a backup from before the box's
last restore or fresh setup, or a backup in off-box storage. If that is still not enough, the backup is not
made, and the bell says how much room it needs. While backups are on, the box also deletes its
oldest backups on that disk, within the same limits, whenever the disk falls under about 2 GB free, until about
2.5 GB is free. When the box starts with its disk full, it can delete them in the same way so that
it has room to start and, once it is running, tells you on the bell and by
[email](box-status.md#emails), as it does for the others.

A backup's date comes from the box's clock when it was made. So for a while after the box [sets
its own clock](box-status.md#clock-own-device), when the box deletes old backups it keeps the newest of
the backups made before the change, as many as it keeps of the others, besides those it keeps as
usual; and when it makes room, it deletes the backups made before the change last. This lasts as many days as backups are kept, and covers only changes the box made itself,
not one its time service made.

This page cannot remove other files or move your data to a larger disk.

When the bell says the last backup wasn’t saved because the disk is too full, open **Box status → Box** and check **Disk space**. Use **Free**
if it is available, or leave without pressing it to skip cleanup. Freeing space does not start a
backup. If the cleanup is not enough, **Free** cannot remove other files for you; keep your
database, backup encryption key and saved backups.

## When the box is out of space {#out-of-space}

When the disk is full, trading POS devices show **Disk full. Waitron cannot operate.**
On Box status, **Selling → Sales** and **Box → Disk space** turn red.

If you see the red window on the dashboard, choose **Open Box status**. If you see
**Sign in as a manager**, use it to open manager sign-in. You can also open **Check card payments**
during the stop: open Box status first, then choose it in the menu.

Press **Free** to free space. Once enough space is free, the tills can save again by themselves;
nobody needs to restart anything.

After you press **Free**, this page and the alerts bell in the same dashboard read the box again
straight away. A bell open on another computer catches up within about a minute.

If **Free** does not free enough, follow the line on the **Box** tab about freeing more
space.

If **Set up secure connection** warns about disk space, free space first. Choose
**Check again** on that page to read the space again, then follow its connection instructions.
Reinstalling starts the box fresh and loses its contents unless you restore a backup.

## Restart the box {#restart}

Open the **Box** tab. **Restart the box** restarts Waitron on the box without switching the box off. Every till stops selling
until Waitron has started again, so the page asks first: choose **Restart** to go ahead or
**Stop** to leave it. Use it when an alert says to. The page catches up by itself once the box is
back.

Managers and Admins can restart the box.

If an order or payment arrives as Waitron shuts down during an overnight upgrade,
give it time to reopen on the old version.

## Set the clock from your own device {#clock-own-device}

With **Manage boxes** (Admin by default), you can set the clock from your own device or approve it on a till. Staff can still confirm it on a till while startup waits.

If the clock reads a date before 28 October 2024, the tills show **Sales can't be recorded: the
box's clock is wrong**, and the bell says so too, with the date the box's clock reads.
Nothing can confirm the clock then. The way out is to set the
clock right. If the box's [time service](box-status.md#clock-service) is running, it puts the clock
right once it reaches a time server over the internet; until then, or if the service is not running,
use **Check with this device's time** on the **Clock** row, or set the time from a till during
[start-up](box-status.md#clock-at-start). If your account lacks **Manage boxes**, choose **Sign in as an
administrator**. This signs you out first. The clock check opens a dialog with the box's time and
your device's time.

- When they are further apart and the box can set its clock, the dialog asks **The box's clock
  says … Your device says … Use your device's time?** Press **Use this time**, and the box sets its
  clock to your device's time and payments restart. The dialog says **The box's clock is
  set.** The box can set its clock only while it is not kept in time over the internet.
- Otherwise it says **The box could not show that its clock is within a minute of your device's.** and offers only **Close**.
  Because of the time the answer takes, two times a
  little under a minute apart can still get this message. While payments
  [wait for the box's time](box-status.md#clock-waiting) and the part of the box that reads its
  internet time is not answering, it says instead that the box's time cannot be corrected until that
  part answers.

Setting the clock can sign you out of the dashboard. When the clock moves by more than half an
hour, either way, every dashboard session that was in use just before ends, so the dialog adds
**Sign in again to go on.** A smaller step forward shortens the time any dashboard session can sit
unused before it ends by the size of the step. A smaller step back keeps dashboard sessions open.
POS devices stay signed in.

If the box refuses to set its clock, the dialog says why above its buttons. For example, when the
part of the box that sets its clock is not answering, it says **This box cannot set its own clock:
the part of the box that does that is not answering. If the box can reach the internet, its time
service may still put the clock right by itself.**
When the box's clock changed while you were checking, or the
box had not finished saving its last clock change, close the dialog and check again.

The box takes your device's word for the time, so check that your phone or computer shows the
right time first. For the same reason this never works from the box's own screen: there, the
device's clock is the box's clock, and the box refuses with **This screen is the box itself, so its
clock is the box's own.**

Each time the box sets its clock, whoever or whatever set it, the bell has an alert saying so, with
the time before and after and how far the clock moved, for example **The box's clock was set from
Ana's device: moved forward 2 days and 3 hours, from 2026-10-21 18:40 to 2026-10-23 21:40.**, and the box
[emails](box-status.md#emails) the people who have **Manage backups, updates and certificates**. When the box tries to set its clock but
cannot confirm the change, the alert shows the time before and after the attempt. If the box
cannot write the change down at once (a full disk, for example) and restarts before
it can, that change has no alert and no email.

## Just after a start {#clock-at-start}

When the box starts with its clock in doubt and cannot confirm it by itself, a
staff member can set or confirm the clock from a till, so that the venue does not wait for an
administrator. A restart of the box counts as a start, whether after a power cut, an update,
**Restart the box** or by hand.

The time from the start until the clock no longer stops payments is called start-up here. Within about
half a minute of the start, once the box has found it cannot confirm its time by itself, every POS
device where someone is signed in, outside the clock-in and attendance pages, ends its red clock
line with **Check the time**. On a box whose clock
reads before 28 October 2024, or one that does not send records to the tax agency, the POS device
shows the button at its next check, within about 15 seconds. Any signed-in staff member can press
it. The [Point of Sale notices guide](till-notices.md#notices) explains what the dialog shows and what each
button does.

The till sends its own time. When it is more than a minute from the box's, **This device** sets the
box's clock to it, and **The box** keeps the box's clock whatever the till's time while the box
waits for its time to be confirmed and payments are not also stopped because the clock
reads before 28 October 2024; otherwise **The
box** asks the person to correct the till's time. When it is within a minute, **Yes** keeps the
box's clock. When the box sets its clock, the bell and the email name the
staff member and the till. When the till's time is used, other devices' readings do not stop it.

Start-up ends as soon as the box finds that the clock no longer stops payments. From then on, once
the internet has confirmed the box's time, a staff member can no longer set the clock from a till, until its clock jumps, or the tax agency refuses a sale as dated in the future, and it waits for its time
again.

## When payments wait for the box's time {#clock-waiting}

After a start, **Clock** says **Payments wait until the box’s time is confirmed**. You see the
box’s date and time and how many devices agree. The bell also warns you. Orders still reach the station.

If the clock moves forward or back by more than a minute while out of sync with internet time,
you also see **The box’s clock jumped**. You can confirm the time in the same ways.

If the tax agency refuses a sale dated in the future while the clock is out of sync, you see
**The tax agency refused a sale because of its time**. Agreeing devices cannot end this wait.
Confirm or correct the time here or use **Check the time** on a till.

A new software producer needs a new fiscal installation. While it waits for confirmation, you
see the box’s date and time without a device count. Agreeing devices cannot end this wait either.

The box confirms its time by itself as soon as its [time service](box-status.md#clock-service)
reaches a time server over the internet, or, unless it waits because
of a refused sale or a new fiscal installation, once two connected POS devices agree with its
clock, even at the sign-in screen.

With **Manage boxes**, you can confirm it sooner on this page.

- If the date and time the **Clock** row shows are right, press **The date and time are right**.
- Or press **Check with this device's time**. When your device is within a minute of the box, that
  confirms the box's time. When they are further apart and the box can set its clock, the dialog
  offers **Use this time**, which sets the box's clock from your device and confirms it.

While the part of the box that reads its internet time is not answering, the **Clock** row says so.
The box then waits like this at every start, and its time can be confirmed, but not corrected, until
that part answers.

## The box's time service {#clock-service}

When the box can read its time service, you see **In sync with internet time** or **Not in sync with internet time**. If the service does not answer, the row says **The box cannot tell if its clock is in sync**.

When the service is not keeping the clock right, the bell warns the people who have **Manage backups, updates and certificates**. The warning comes by the bell only, not by email, and says why:

- **The box's time service is switched off, so nothing keeps its clock right.**
- **The box's time service is on but not running, so nothing keeps its clock right.**
- **The box's time service has not reached a time server, so its clock may drift.** Check that the
  box can reach the internet.
- **This box cannot see or control its time service: the part of the box that does that is not
  answering. If the box can reach the internet, its time service may still keep the clock right by
  itself.** Only a live venue's box says this; a laptop or a test box stays silent.

While the part of the box that sets its clock is not answering, the box can only confirm a
clock that is already right.

## Devices as clock witnesses {#clock-witnesses}

A box can't tell by itself that its clock is wrong, so it compares it with other clocks. POS devices
send their own clock to the box about every 15 seconds while someone is signed in or while they
show the sign-in screen. A POS device running on the box itself does not count, and devices at
one network address count as one. Station screens do not send their clock.

While the box's time service keeps its clock right over the internet, the box trusts its own clock:
a POS device where someone is signed in, more than a minute away from it, shows **This
device's time is wrong**, and the bell does not warn about
the devices' clocks.

Otherwise, when two or more devices agree with each other that the box's clock is more than a minute
off, the bell warns the people who have **Manage backups, updates and certificates**: **2 devices
agree that the time is 2026-10-23 21:40, but the box's clock reads 2026-10-23 21:10. Check the box's
date and time on the Box status page.** Staff on the tills see nothing for this.

Devices never set the box's clock by themselves.

## Emails about the box {#emails}

The box emails everyone who has **Manage backups, updates and certificates** and has an email address when:

- the tax agency may be missing invoices. You need your own mail server for this warning. If the
  box restarts, you may get the warning again or lose a warning still waiting to go out;
- its disk has about 2 GB free or less, after deleting any old backups it may;
- its disk is full, so nothing can be saved;
- its clock is set before 28 October 2024, so no sale can be recorded;
- the main box has waited ten minutes at startup for an answer from the spare box, so it is not
  selling ([why it waits](servers.md#waiting)). You need your own mail server for this warning. The box
  tries again every minute until the email goes out or the wait ends. If it restarts while it waits, you
  may get the warning again;
- it set its own clock, or tried to and could not confirm the change took;
- it deleted old backups to make room;
- a backup was not made for lack of room;
- a scheduled backup to one place is overdue and the last good one there is over two days old.
  After a day with the box on, you can get this email even if no failure was recorded. If no backup
  has succeeded there, the two days count from the first failure. You get another email when a
  backup is saved there again. For a live backup or a copy on the spare box, you get a warning
  if the problem lasts, and another email when the copy catches up.

When somebody [downloads a backup](backups.md#download), the box also emails every administrator with
an email address.

Each person gets one email per problem, in their own language, or the venue's if they have not
chosen one. If it cannot be sent, because the box has no internet or the mail server refuses it
(for example, because the mail server settings have a wrong password), the box tries again a
minute later, then after longer and longer waits, for up to a day. So the email arrives once the
connection or the settings are fixed, if that happens within the day. If the connection breaks
after the mail server has been handed the email, the box cannot tell whether it went and does
not send it again. If the problem ends first, for example because the clock was
set right, the box stops trying and sends nothing. For
deleted backups, the box keeps trying while their alert is open in the bell, for up to a day. The
full-disk email cannot be saved on a full disk, so the box sends it straight away and tries again
each minute while the disk stays full; the other emails, except the one about waiting for the
spare box, wait until the disk has room again. A full disk that is only partly freed is still nearly out of space, so
anyone the full-disk email did not reach is sent the nearly-out-of-space email instead. A
restart while the disk or the clock stays in trouble, or while there is still no room for a backup,
can send the same email again.
A box connected to Cloud with no mail server of its own can send alerts about low space, backups,
rolled-back upgrades and clock corrections. Add your own mail server in **System → Email** for alerts
about invoices the tax agency may be missing, a full disk, an unusable clock or a main box that is
waiting for its spare box.

Each time the box sets its clock it sends its own email, even when it sets the clock again within a
minute, which marks the first change's alert handled. Once a change's alert is handled, the box
stops trying to send its email to a manager whose address the mail server refused outright after
that, and a restart in the minute before the email is queued loses it. The alert itself stays on the **Alerts** page, under
**Handled**.

A box whose clock reads before 28 October 2024 usually cannot send its email: with a date that
early it cannot check the mail server's certificate.

## When a card amount differs {#card-amount-mismatch}

If a card amount differs, read the alert's two figures before taking any more money: what Waitron
requested and what the card provider reported. Check the charge in the provider's dashboard.

## Going live from Preparation {#go-live}

A Preparation box goes live from the **Go live** page, not from Box status. Follow [Going live](going-live.md). If the box has no internet connection or too little free space, the button on that page opens Box status, where you can [check the network](box-status.md#network) or [free some space](box-status.md#free-space).

## Shut down this box {#shutdown}

On a standalone main box that does not send backups to Waitron Cloud, you can shut down if backups are on and you have at least one saved destination. If you have a numbered backup key and no saved backup settings, you can download the backup. Open **Box status → Box** and choose **Shut down this box**. Enter your administrator password when prompted. If you need a password, set one in **Account settings** first. Ask the people listed to clock out before you continue. To print another copy of the recovery pack, which holds the master key you’ll need to restore, choose **Print the recovery pack** and type the master key, if you have **Manage backups, updates and certificates** permission.

On a main box with a joined spare, choose **Hand over to the spare** to open the **Servers** page and transfer service to the spare. Choose **Check and shut down** to pause selling until an administrator reopens the main box after you switch it back on. Leave both boxes on while Waitron checks the final backup and sends the final update to the spare. If this check pauses, read the reason and choose **Retry check** to try again. While the main box is off, the spare can report that it cannot reach the main box.

Waitron pauses work, saves a full backup to every saved destination and checks each copy. If you have no saved destination, choose **Download checked backup**. If the download stalls, choose **Download checked backup** again. Check the file name and size in Downloads. Keep the file and the master key together where you can reach them from the next box. Choose **I saved the backup** to confirm. Waitron asks the box to switch off after the check. This page may lose its connection. If you see **Safe to switch off**, or the box stays on after Waitron asks it to switch off, switch it off manually. If the check fails, read the reason, then choose **Retry backup** to make a fresh copy or **Cancel and resume work** to keep the box open. Use **Shut down anyway** only if you have to switch off before you have a checked copy. Wait for the shutdown to finish. You may need an older backup if you later restore.

If Box status names a destination, check that folder or off-box storage. When several uploads fail, Box status names the first failing destination in the **Backups** list. Open **Backups** to see the result of each upload.

If this box keeps a live backup in your backup location, leave it on until Waitron confirms your backup location received the final update. If the check pauses, check the connection to your backup location and choose **Retry check** to continue with the same backup. If you need to restart the live backup or change its settings, choose **Cancel and resume work**, open **Backups** and fix the copy before trying to shut down again.

If saving the full backup to off-box storage times out, choose **Keep waiting** to continue with the same backup. If that choice expires, retry the check to make a fresh copy. Keep the box on while Waitron checks the copy.

When the box starts again, sign in over HTTPS and choose **Carry on selling on this box** to reopen it. Choose **Keep it stopped** if another box took over.
