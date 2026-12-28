# Recover from backup

Keep the recovery pack for each master key your backups still need.

Scheduled backups and the continuous copy each use the folder you choose, with no extra venue folder. Choose separate folders for scheduled backups and the continuous copy. Neither folder can be inside the other.

Once scheduled backups are on, choose **Back up now** on **Backups** to make a copy at your saved destinations. Watch the status on that page for the result. It counts as one of your saved copies, so with a limit of two, two manual backups replace the older copies.

Use a continuous-copy folder that holds no other stream's copy. When Waitron says the folder holds a copy it cannot use, choose **Change location** and enter a different folder.

You can share an archive folder between boxes: each box removes only its own backups. After a restore, choose a new folder if you want to keep all previous copies for good, because the restored box can remove them after 90 days, or sooner if you change how many backups to keep or how old they may be. Waitron leaves other boxes’ archives and files it does not recognise alone; manage those files yourself when you need more room.

## Unlock your main box {#disk-unlock}

If the box's own screen says **Waitron needs the master key to start**, type the master key from your recovery pack on the attached keyboard. You can type the groups with spaces. The screen shows the characters as you type. If the key is wrong, you can try again straight away.

If you see **Waitron cannot open the disk** without a key field, recover from a backup.

If making a new key fails while Waitron prepares the disk, keep both keys.

## When another box has taken over {#replaced-box}

The replacement is now your venue’s main box. Leave this box switched off.

Keep the old box off even after you confirm the replacement in Waitron Cloud. Both boxes can take sales until the old one learns that it has been replaced and stops. It may never stop by itself if it stays offline, it has a spare box, you disconnect it, you pair the new box by code or either box runs an older version. If you restore the same backup on two boxes, the first may keep taking sales even after you confirm the second replacement.

Check payments before charging anyone again. A guest may have paid by phone without a sale appearing on the old box. A card reader may have taken payment without a receipt printing. Cash taken since the copy, unsent invoices and unprinted kitchen tickets may be only on the old box.

To move service back to this box, keep the replacement’s latest backup and shut the replacement down. On this box, stop the Waitron service and run the restore command from the installation guide’s **The operator CLIs** section. Use the credentials that open and authorise the selected backup. Start the service again when the command succeeds.

If the restore command is interrupted, run it again before starting the service.

Before adding `--confirm-old-box-gone`, make sure the replacement is off. A running replacement with no recent uploads to your backup location can pass the restore check.

If you only have a backup from before the handover, you lose all later work. If this box finds a record of the handover, or cannot check for one, setup asks you to confirm that the replacement is switched off for good. That record can remain after a restore, so you may be asked again. On the command line, you need both a recovery operation authorised with the master key and `--confirm-successor-gone`. A new or reset disk may have no record of the handover.

The replacement’s backup leaves out sales this box made between the replacement taking over and this box stopping. After you restore here, those sales survive only in the old database copy that Waitron sets aside. Keep that copy if this box might have taken sales during that time. Discarding the set-aside copy deletes them.

## When first setup was interrupted {#interrupted-setup}

Reloading the tab that was doing the setup carries on with it, until the setup starts activation.
Otherwise the page offers **Start again** and **Recover from backup**. Both delete the setup that stopped part way in the same way, and **Recover from backup**
then leads to the restore a new box uses. Neither asks for a password: anyone who can open the
repair page can use them, and can see what the page shows when one is pressed. When you choose one,
the box checks what it would delete and the page shows it.

If the box is still showing its setup screens rather than the repair page, either one first asks
you to stop the setup. **Stop this setup** ends the setup for whoever is doing it, which cannot be
undone, deletes nothing, and restarts the box; after **Reconnect**, **Start again** and **Recover
from backup** show what they would delete. **Cancel** keeps everything as it is.

When you choose **Start again**, the page shows "Start again deletes what was entered in the setup
that stopped part way. No invoice was sent to AEAT.", and deletes it all once you tick "Delete the
old attempt and start again." and choose **Start again** once more. When you choose **Recover from
backup**, it shows "Recover from backup first deletes what was entered in the setup that stopped
part way. No invoice was sent to AEAT. Then you choose the backup.", and deletes it all once you
tick "Delete the old attempt and recover from a backup." and choose **Recover from backup** once
more.

If the page says the setup database is missing, either one shows what the setup's own record says
it reached, leaves out "No invoice was sent to AEAT.", and deletes it all once you tick "Nothing was
filed to AEAT and nothing was sold." and press the same button once more. If part of the setup
database cannot be read, the page says "The previous setup process was unsuccessful." and leaves
out "No invoice was sent to AEAT.", because the box may not have been able to check that database
for invoices. Start again and Recover from backup still delete it.

Neither is offered, and the page says why in the same words for both, if the setup already
finished, or if the setup database holds an invoice or another record Waitron never deletes. If the
box cannot confirm that deleting the setup is safe, the page says so and offers neither. That
includes an unreadable setup record unless the page offers the damaged-record confirmation below.
Over a plain connection neither works: set up the secure connection first.

If the setup’s own record is damaged, the page may offer a warned **Start again** or **Recover from backup** after checking that the database holds no sales or fiscal records. Waitron cannot tell whether that setup reached AEAT. Either choice deletes the setup database, including any menu or staff details, once you tick the confirmation and press the same button again. Choose **Cancel** to keep everything. After **Recover from backup**, you choose a backup to replace it.

Once the setup is deleted the box restarts. After **Recover from backup**, **Reconnect** opens "Join
or recover an existing restaurant", where you choose **Restore from my backup location**
or **Restore from backup**, as on a new box; restoring needs that backup's master key and, for your backup location, storage details and access keys. After
**Start again**, **Reconnect** opens "Set up this box", where you choose how to set up this box. If the page is reloaded before you press **Reconnect**, it does not remember which you
chose and opens its first screen. If that screen asks "Is this page secure?", choose **Join or recover**
there to restore.

If the page says "Deletion interrupted", after **Start again** or after **Recover from backup**,
reload it to continue.

If a Start again was cut off and the box then finds files that Start again did not create, such as
a venue copied from a backup, the box does not start. If its page lists the files, it also asks,
over the box's secure connection, for the administrator password you chose during setup. **Keep everything
and stop** leaves the files as they are, and the page then stays until Waitron is reinstalled.
**Move these files aside and finish Start again** moves the files, unchanged, into a new folder on
the box and finishes Start again; the box then starts a new first setup. It also keeps a copy of the
box's key file in the set-aside folder: anyone who copies that folder off the box can open the
secrets saved in those files. If files are added, removed or
written to after the page opens, the box refuses the choice and changes nothing: press **Retry a normal boot** to
see them again. From the sixth wrong password on, the page makes you wait before the next try,
never more than 15 minutes, and each 15 minutes without a wrong password forgives one. If the page
says that Start again was moving files aside and has not finished, press **Retry a normal boot** to
finish moving them; the box then starts a new first setup.

Use the box's secure connection. If your browser does not trust it, choose **Set up secure
connection** on the repair page first. **Check again** rereads the connection without running
a repair. **Stop** ends this attempt; you can close the tab or check again. If repair keeps
failing, stop here. This page cannot repair every saved certificate layout or replace a separately
installed certificate. For a separately installed certificate, check the box’s HTTPS address
and stop if it shows a warning. If your device blocks certificate installation, use a venue
device that allows it.
Before removing a certificate, compare its name and fingerprint with the ones shown by this box.

Stop the former box and coordinate with the other venues:
only one person should recover this taxpayer at a time.

## Choose your copy {#source}

On a new box you do not need to install its certificate: accept your browser's warning and
choose **Join or recover** on the first screen. On "Join or recover an existing restaurant", choose **Restore from my backup location** for a scheduled backup or continuous copy in your own storage, or **Restore from backup** for a local file. For a Waitron Cloud
copy, choose **Restore from backup** and then **Restore from Waitron Cloud**.

**Add a spare box**: this box joins the primary and keeps a copy of the restaurant's data.
Once it has joined, it can take over: see [Hand over to a spare box](servers.md#hand-over) and
[Start here when the main box has failed](servers.md#emergency). A new box cannot join a primary
that is already gone: to recover then, choose a restore option.

For a backup file, choose **Upload a file** and pick the file on the phone or computer you are using.
Keep the page open until the file shows as **Uploaded**, first in the list under **Backup file**.
You can also plug a USB stick or drive that holds the file into the box, choose **Look again** and
choose the file in the same list. For a local file over 4 GB, use a USB stick or drive. Then type the file's
master key in **Master key** or choose the recovery pack that holds it.

If you keep copies in Waitron Cloud, you can also download one as a backup file. Sign in to Waitron
Cloud with the account that owns the venue, open the venue and, under **Backups**, choose **Download**
beside the copy you want, if possible one marked **Verified**. If Cloud asks, verify your identity.
Keep the file's name as it is: the box recognises the files on a USB stick by their names. On the new
box, choose **Upload a file** or plug in the stick, as above. The file opens with that copy's master key.

After you [connect the new box to the venue you practised with](going-live.md#connect-cloud), Cloud keeps
the practice copies for 30 days under **Preparation backups**. Setup does not offer them from Cloud, and
a live box cannot be reset. To open one, download it in time and restore the file on another, empty box.

For a backup in your own storage, enter the **Bucket name**, region, folder and both access keys.
If you use a provider other than Amazon S3, enter its storage address too. Choose **Find backups**.
Check the date and, if you see backups from several boxes, the box number. Choose the backup
you want and enter its **Master key** or select its recovery pack. Keep the page open while the
box downloads the file.

For Waitron Cloud, choose **Start Cloud recovery**, enter the code the page shows in your Waitron Cloud account
(**Open Waitron Cloud**) and approve the request there. Back on the box, choose **Check approval**.
The box selects the copy named in Cloud approval or the latest checked copy if approval named
none. If there are more than five backups, choose **Show more** to see older backups. Check the selected copy’s date and time. Enter that copy’s **Master key** or choose its
recovery pack. You can still choose a different copy after **Review backup**. If the page shows
"Restore this backup?", choose **Back** first. Select the other copy, enter its master key and
choose **Review backup** again. If Waitron Cloud has no checked copy yet, choose **Check approval**
again when a checked copy is available.

Choose a box with enough free disk space for the recovered database and the temporary copies
needed to open the backup.

When you restore from a USB stick or drive, keep this page open while the box copies the file. If
the page closes before the copy finishes, the box stops copying and restores nothing: open the
page and restore again.

Then choose **Review backup**. The page shows the backup's venue, business, when it was made and
its **Mode**, **Live** or **Preparation or demo**; **More about this backup** shows the rest.
The restored box runs in that mode. Check those details before continuing. Keep production and
preproduction separate. If the manifest is damaged or incomplete, choose another complete backup.
If the format is unsupported, install a Waitron version that supports it before trying again.

On "Restore this backup?", check how recent the copy is. For your backup location, **Unknown**
means the box has no date for the last write to that location. Recent sales and changes may
be missing. Restoring replaces the database on this box. You lose any sales and changes made since the backup.

If Waitron Cloud offers a newer continuous copy, choose **Use the continuous copy instead** to review it under the same approval. **Back** returns you to the list.

For a file, if the page shows **Continuous copy**, the copy in your backup location was updated after the file you chose was made. Choose **Use the continuous copy instead** to check it, with its location and master key already filled in. **Back** returns you to the file. If the box cannot check that location, the page says
nothing about it.

Under **Before you restore**, tick each statement only when you know it is true.

- No other working box has newer sales.
- The old box and any spare box are switched off.
- Nobody else is setting up or restoring a box for this business.

Choose **Restore backup**. If you see "The old box may still be working", check that it is
switched off for good before you tick the extra box, if shown. If you see this warning while reviewing a continuous Cloud copy, there is no box to tick. Keep the old box off, wait 11 minutes after the last upload and choose **Review backup** again. For a backup location, you may see this
question as early as **Review backup**.

If you see "This box cannot restore this backup", **Choose another backup** takes you back
to "Join or recover an existing restaurant". For Waitron Cloud, it takes you back to the list of
copies.

Keep earlier recovery packs. You may need one of their master keys to open a backup.

On a box restored from Waitron Cloud, if **Cloud services** says the saved reconnection
request cannot be read, choose **Get a fresh reconnection request**, then ask the Cloud owner to
approve the new request in Cloud.

## Prove access to the selected backup {#proof}

At the end of Preparation, the **Recovery pack** step shows the master key once. Choose
**Download**, **Print** or **Copy**, keep the pack or the copied key somewhere other than the box, then choose
**Continue**. Open **Backups** from the dashboard alert to set up your copies.

The box uses the master key you entered to review the copy. For a file or a backup location,
"Restore this backup?" may ask for another master key. Choose the recovery pack PDF for that
key, scan its QR code or type the key. If Waitron Cloud rejects a key, the box takes you
back to the **Master key** field on the Cloud page.

If **Backups** cannot confirm the saved key, keep both the previous key and the key you just
saved. While changing a key, you can still copy or download both displayed keys after this
refusal. Stop changing keys and leave the page without another submission. This page cannot
diagnose conflicting backup-key settings or confirm which key opens a particular backup; do not
replace either key record on the strength of this message.

If scheduled backups are off because their saved settings cannot be used, open
**Scheduled backup** in **Backups**. Choose the destinations and schedule again, and enter how many backups to keep and how old they may be: the page leaves both empty because the box cannot read the ones you saved.
**Turn on backups** replaces the saved settings; leave without applying to keep them.
Choose a backup folder outside the box's scratch folder; starts empty scratch to remove temporary copies. If a folder is refused, correct it before applying again. The settings can be saved
even if the box cannot load them: read the message above the buttons before relying on a new backup.

When **Backups** says the saved settings can't be used, open **Scheduled backup** and choose **What the box recorded**. The panel
lists the times the box could not use its saved backup settings since it last started, newest first
and at most five, each with what went wrong: for example, the key number the settings were locked
with and the key numbers this box holds. It then describes the saved record as it is now: when it
was last written and, if it reads, the folders and off-box storage it names and whether each folder exists.
It says whether the box holds a usable backup encryption key. It shows the storage's access key ID but never its secret,
and the backup encryption key only by its fingerprint. The panel reads and changes nothing: **Read again**
reads the facts again and does not turn backups on, and **Stop** closes the panel. It repairs
nothing either; to replace the saved settings, choose the destinations again and apply them. Keep
your backup encryption keys and existing backup files.

If the continuous copy says its settings could not be used safely, open **Continuous copy** in
**Backups** and choose **Change location**. Correct the fields it marks. **Test** checks access, safe writes and encryption without changing settings.
It reads a test file with the right key and checks that a wrong key or no key fails.
If the provider lets you read the file without the right key, choose another provider.
**Test** also tells you if your provider’s settings block customer-supplied encryption keys.
**Save and turn on** can enable those keys and repeats the checks. The change to your provider’s
settings remains if a later check fails. **Cancel** leaves the saved settings as they were. This form
cannot diagnose a failure in the box's own configuration. Keep your backup encryption keys and existing
copies if the refusal persists.

If the continuous copy stops or is refused, open [Backups](backups.md#bucket-copy) for the reason and
the available steps.

If the bell or **Box status** says old copies in your backup location or on the spare box are not being
tidied, they are being kept. Waitron retries daily while the copy is running normally and clears the
warning when it finds the marker. To request a
fresh marker sooner, a Manager or Admin can use **Box status**, **Restart the box** when you are not
serving. This starts a full copy with a fresh marker, and tills stop selling during the restart.

If another box replaced this one, switch this box off so only one box serves the venue.

## After you choose Restore backup {#series}

If this browser kept invoice observations for the selected taxpayer and environment, the recovery
page shows **Invoices seen on this device** under **More about this backup**. Compare each invoice number, issue date and fingerprint with your records.
The list may be incomplete, and clearing browser data removes it. You can recover with a fresh device or when
browser storage is unavailable. The observations stay in this browser and are not sent with the
recovery request. The report reads the storage available at this Waitron address; it does not
fetch observations from other devices.

Keep "Getting ready to restore" open. The box checks its clock. The restore starts by itself
when the countdown ends. **Cancel** takes you back to "Restore this backup?" with your ticks
kept. Choosing **Restore backup** again starts a new wait.

If the box cannot check its time over the internet, **Check the time** opens. Compare the
two clocks. Choose **Yes** only if both are right. If they agree but are wrong, choose **No**.

If they differ, choose **This device** to set the box’s clock from this device. The page
continues by itself. If you choose **The box**, **Both times are wrong** or **No**, correct
this device’s time, reconnect to the box and choose **Check again**.

The box checks the history and the time even when the key opens the backup. If a clock check
stops the restore, resolve the cause and choose **Check again** beside **Cancel**.

If, after you choose the restore button, the box needs its time confirmed again, the page where
you chose it shows the box's time and this device's: check that both are right, then choose
**Confirm the time**, or **This device** if the box's time is wrong. If that page was closed, open
any of the box's pages on a phone, computer or till on the venue's network. **Check the time**
shows both clocks. Choose **Yes** if they agree and are right, or **This device** if only that
clock is right. When **Master key** opens, enter the selected backup's key and choose
**Continue**. The restore then carries on by itself. If the box cannot finish starting and offers a retry, choose
**Retry a normal boot**, or **Throw this restore away** where that page offers it and restore again.
After three failed starts, the box tries again on its own if nobody opens the recovery page or submits a form there for five minutes.

If the page cannot find the box after the restore, it shows **Dashboard** and **Point of Sale**.
Open one of them. Your browser may warn you about the box's certificate again, because a restore
changes it: accept the warning. If the page still does not load, try again in a few minutes.

If the backup has no active administrator with a password, choose another backup.

## If a recovery is interrupted {#resume}

If the downloaded copy did not pass its checks, try again or choose another backup.

If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.

Until you choose the restore button, the page keeps what you entered only while it stays open.
Changing the file, backup location details or key discards what it checked, and a reload opens the page's
first screen; from there choose **Join or recover**, or on "Set up this box" **Join or recover a
restaurant** (**Recover a restaurant** when that page has found another Waitron box), and start the
restore again. If the box refuses the
restore, the page returns to the form or to "Restore this backup?". The page keeps the key you used to open a backup file or continuous copy. Enter the key again when the recovery details ask for it.

Once the restore starts, the page says "Provisioning this box" and asks you to keep it
open. The box saves the request and restarts. If it stops after saving the request, the next start
runs it; if it stops while writing the backup into place, every later start runs it again.

Keep Setup open until it tells you the box is ready or gives you a step to take, or until
**Dashboard** or **Point of Sale** opens.

## After a recovery {#after-recovery}

Keep the old box switched off and disconnected from the network. If it starts again before it can
verify the replacement, it can still sell and issue invoices.

Sales made after the backup are not on the box. If they never reached AEAT, **Fiscal filing** cannot
list them either. Keep the paper receipts and the cash in the drawer.

Open **Sales and tax → Fiscal filing** and look at
[Possibly missing history](fiscal-filing.md#missing-history). Under **Identity changes without a
handover**, the restore is listed with the last invoice the backup holds, if it holds any. The old
box may have issued later invoices that the backup does not have. On the till, a bill that was
open in the backup asks [**Has this table paid?**](table-service.md#copied-bill) before staff take
payment for it. These bills are listed in [**Bills from before a switch or
restore**](servers.md#reconciliation) on **Handover intervals**.

Once the box is online, it checks AEAT's records. Invoices AEAT holds that this
box did not issue then appear under **Invoices AEAT holds that this box did not issue**. Choose
**Export these cases for your tax adviser** and give them the file. Do not enter those sales again:
AEAT already has them.

If the venue uses Waitron Cloud, connect the recovered box again in **System → Cloud services**.

- If **Request reconnection** appears, choose it, then **Open Cloud**. Ask the Cloud owner
  to approve the request there with the code the box shows. Back on the box, choose **Check
  reconnection**.
- If the request has expired or you don’t see that button, choose **Connect to Cloud** or **Sign in to Waitron Cloud**,
  whichever appears.
- If the box shows a code, choose **Open Cloud** and ask the Cloud owner to approve the request
  there. Back on the box, choose **Check connection** and then **Connect this venue**.
- If remote access is off, choose **Turn on** beside **Remote access**.

## An invoice conflict on a running box {#invoice-conflict}

If the box still has your orders and payments but stops issuing invoices after an identity
conflict, use [Recover an invoice identity](box-status.md#invoice-conflict) with the venue's
current master key. That procedure switches the live identity without restoring a backup. It keeps
the rejected record and its open case. Take any old or copied box offline before continuing.
