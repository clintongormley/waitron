# Backups

Use **Backups** in the dashboard to choose where you keep copies and to prepare what you need if the box fails. Keep a copy outside the box so a lost box does not take your only backup with it.

## Recovery pack {#recovery-pack}

If you see a code on the box’s screen, scan it with a phone on the same network. Sign in on your phone. Scanning the code creates neither a pack nor a new master key.

If nobody saved the recovery pack, sign in to the live Dashboard as an administrator. On **Overview**, under **Still to do**, choose **Download a new recovery pack**. Keep any earlier pack too. You need it to open your earlier backups.

In **Backups**, open **Recovery pack** and choose **Print**. Type your master key, then choose **Print the recovery pack** and sign in again if asked. Use **Download PDF** or **Open to print**, and print the pack twice. Keep each one locked away in a different place, off the box: if the box and one pack are lost, the other still opens your backups.

The first page holds the master key, five short steps for when the box has failed or is lost, and where each of your copies was on the day you made the pack. If the box could not read or print those places, the page says so. It never holds your storage password or access keys, so keep those somewhere safe too, away from the box.

The pack from first setup can't name any copies, because you set up backups afterwards. Print a new pack once your backups are set up, and again whenever you change where they are kept. Until you do, or if the page could not print those places, **Recovery pack** in **Backups** says the pack is out of date.

If the master key is lost, or someone who should not have it may have seen it, open **More** in **Backups**, then **Keys and backup check**, and choose **Make a new master key**. Download the new pack or print it twice, then choose **Continue**. Put one in each place: older packs do not open backups made with the new key. Keep the old pack, and every earlier pack, for as long as you keep any backup that might need one of those keys.

Check **Recovery pack** in **Backups** after you change where your copies are kept, open emergency start in Cloud or make a new master key. Print a new pack if yours is out of date. Keep the packs that open your older backups. For a lost or exposed pack, follow [Common losses](data-protection.md#breach-losses). For emergency start, see [Check emergency start in Cloud](servers.md#cloud-emergency).

## Check a backup {#check-a-backup}

Check that you have the key you need before the box fails. In **Backups**, open **More**, then **Keys and backup check**. Choose **Check a backup**, enter the master key and choose **Check the backup**. The box checks the newest scheduled backup in your configured folder or off-box storage. The page shows the date of the last successful check if it used the current master key and took place in the past 30 days.

If the backup needs an older key, use the pack with the key shown in the message. If the backup's secrets did not open, choose **Make a new master key**, then check again after the next backup, or choose **Report a problem**.

## Configuration export {#configuration-export}

To reuse your setup for a new venue, open **More** in **Backups**, then **Configuration export**. Enter and confirm an export passphrase of at least 12 characters, then choose **Download configuration export**. Keep the downloaded file and its passphrase somewhere safe. To recover this venue from a backup instead, follow [Recover from backup](backup-recovery.md#source).

If you don’t have permission to see staff pay, the configuration export leaves it out.

When you import the configuration, the preview lists stations left without a printer or screen and names their previous printers.

If you use Prepare with an active Cloud connection, you can export only when each published menu matches its draft. Open **Review and publish** to check the changes. You can publish them or edit the draft to match the live menu.

To open the real restaurant with the setup you practised with, follow [Going live](going-live.md).

## Scheduled backups {#archives}

In **Backups**, open the **Scheduled backup** page to choose where and when to back up. For a new box, the page fills in **A folder on this box** with `/var/lib/waitron/backups`, the box's own backup folder. To use another folder, enter its full path. If the box's disk fails, a copy there goes with it. Choose off-box storage or Waitron Cloud to keep a copy off the box.

For **S3-compatible storage**, enter the bucket name, region, access key ID and secret access key from your storage provider. Enter an **Endpoint** or a **Folder (optional)** if needed. You can choose the storage on its own or keep the folder and the storage together.

Choose the days and time, then set how many backups to keep and how old they may be. Leave **After closing** selected if you want backups after close and the day's reports. Then choose **Turn on backups**.

If the message above the buttons says the box could not load the new settings and **Turn on backups** is available, select it again to retry.

If you can choose **Waitron Cloud**, it uses the box’s Cloud connection. Waitron Cloud can read the sales, staff and customer details, bookings and allergy notes in these copies, because it keeps the key to their database. Under **Days**, select **Every day** to turn on Cloud backups, even when Cloud receives one a week. Waitron Cloud decides when its old copies expire.

If you see **Waitron Cloud · weekly**, Waitron chooses the day for Cloud. Check each place separately. The time beside its name tells you when it last received a backup. **Next backup** tells you when the next one is due. If you lose your box and any spare and have to restore from the weekly backup, you could lose a week’s sales, or more if uploads failed.

Once backups are on, change what you need on the **Scheduled backup** page and choose **Save changes**, or choose **Cancel** to go back to the saved settings. The top of the page shows when each place last received a backup, with any failure and its reason underneath. On **Backups**, check the first line of each part and the time in each row, and act on any failure shown there.

If Cloud becomes unavailable and is not off in safe mode, open the **Scheduled backup** page in **Backups**, then choose **Remove Waitron Cloud**. Keep a folder or off-box storage selected and save your changes.

## Download a backup {#download}

An administrator can download a full copy of the restaurant as one file of up to 4 GB, even if scheduled backups are off. Use the main box’s Dashboard, including from outside if both [Remote access and Dashboard outside the restaurant](servers.md#remote-access) are on.

In **Backups**, choose **Download** and sign in again if asked. The file downloads by itself when ready. You can use other Dashboard pages meanwhile, but keep the Dashboard open. If the download does not start, a notice offers it.

The box keeps the file for one hour. During that hour, the button shows the file’s size, and pressing it downloads the same file again. To make a new one, choose **Delete the backup file** first.

The file holds your sales and staff data and opens only with your master key, so keep the [recovery pack](backups.md#recovery-pack) that holds that key. When somebody downloads a file, the box emails that person's name to every administrator with an email address, if it can send email.

## Keep your keys {#keys}

The master key, on the first page of your recovery pack, opens backup files and live backups and authorises their restore. You also need it to restore a copy from Waitron Cloud. Keep the pack that holds the master key each backup needs.

To change the backup key, open **More** in **Backups**, then **Keys and backup check**. Choose **Change the backup key** and type the master key. New backups, except those at Waitron Cloud, then use the next backup key, which a box you removed can't read.

Keep older keys and packs for the backups you still hold. See [Prove access to the selected backup](backup-recovery.md#proof) for what you need when restoring.

## Live backup to your backup location {#bucket-copy}

Demo does not offer this copy.

In **Backups**, choose **Set up** under **Live backup not configured** and enter your backup location's connection details. Choose **Test**, then **Save and turn on**. Check **Last confirmed copy** and **Changes still to copy** to see how recent your copy is. If you lose the box, you lose any sales made since that copy. **Last confirmed copy** tells you how long ago it was made.

Use **Change location** to update the connection. If you need to restore the copy on another box, follow [Choose your copy](backup-recovery.md#source).

If the copy stops, read the reason in the first part of **Backups**. When **Start the copy again** is offered, it retries with the saved settings. If the folder holds a copy Waitron cannot use, choose an unused folder under **Change location**.

If your backup location suggests another box may be writing the copy, use **Change location** only if you know this box is serving the venue. If your backup location shows that another box may have taken over the copy, restarting this box will not resume it. Choose a new folder only if you know this box is serving the venue. If another box replaced this one, switch this box off.
