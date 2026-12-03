# Backups

Use **Backups** in the dashboard to choose where you keep copies and to prepare what you need if the box fails. Keep a copy outside the box so a lost box does not take your only backup with it.

## Recovery pack {#recovery-pack}

Choose **Print the recovery pack**, type your master key, then choose **Print the recovery pack** and complete the sign-in it asks for. Use **Download PDF** or **Open to print**, then keep the pack locked away, off the box.

If the master key is lost, or someone who should not have it may have seen it, choose **Make a new master key**. Download or print the new pack, then choose **Continue**. Keep the old pack, and every earlier pack, for as long as you keep any backup that might need one of those keys.

Check this card after you open emergency start in Cloud or make a new master key. Follow its instructions to print a new pack and keep the older packs it asks you to keep. For a lost or exposed pack, follow [Common losses](data-protection.md#breach-losses). For emergency start, see [Check emergency start in Cloud](servers.md#cloud-emergency).

## Check a backup {#check-a-backup}

Check that you have the key you need before the box fails. On the **Recovery pack** card, choose **Check a backup**, enter the master key and choose **Check the backup**. The box checks the newest scheduled backup in your configured folder or archive bucket. The card shows the date of the last successful check and the key you used.

If the backup needs an older key, use the pack with the key shown in the message. If the backup's secrets did not open, choose **Make a new master key**, then check again after the next backup, or choose **Report a problem**.

## Configuration export {#configuration-export}

To reuse your setup for a new venue, enter and confirm an export passphrase of at least 12 characters, then choose **Download configuration export**. Keep the downloaded file and its passphrase somewhere safe. To recover this venue from a backup instead, follow [Recover from backup](backup-recovery.md#source).

## Scheduled backups {#archives}

For a **folder on this box**, enter a full path. The example `/var/lib/waitron/backups` is the box's own backup folder. If its disk fails, a copy there goes with it. Choose a bucket or Waitron Cloud to keep a copy off the box.

For an **S3-compatible bucket**, enter the bucket name, region, access key ID and secret access key from your storage provider. Enter an **Endpoint** or a **Folder inside the bucket** if needed. You can choose the bucket on its own or keep the folder and bucket together.

Choose the days and time, then set how many backups to keep and how old they may be. Leave **Let the box choose** selected if you want backups after close and the day's reports. Then choose **Turn on backups**.

If your saved settings could not be loaded and **Turn on backups** is available, select it again to retry.

If you can choose **Waitron Cloud**, it uses the box’s Cloud connection. Select **Every day** so Cloud can receive backups on your venue's schedule. Waitron Cloud decides when its old copies expire.

Once backups are on, use **Change destination or schedule** and **Save changes** to adjust them. Check the day and time of the last backup for each destination and act on any failure shown there.

If Cloud becomes unavailable, open **Change destination or schedule** and choose **Remove Waitron Cloud**. Keep a folder or bucket selected and save your changes.

## Keep your keys {#keys}

The master key, on the first page of your recovery pack, opens backup files and bucket copies and authorises their restore. Keep the pack that holds the master key each backup needs.

To change the backup key, choose **Change the backup key** on the **Recovery pack** card and type the master key. New backups then use the next backup key, which a box you removed can't read.

Keep older keys and packs for the backups you still hold. See [Prove access to the selected backup](backup-recovery.md#proof) for what you need when restoring.

## Continuous copy to your bucket {#bucket-copy}

Demo does not offer this copy.

In **Continuous copy to your bucket**, enter your bucket's connection details. Choose **Test**, then **Save and turn on**. Check **Last confirmed copy** and **Changes not yet in the bucket** to see how recent your copy is.

Use **Change bucket** to update the connection. If you need to restore the copy on another box, follow [Choose your copy](backup-recovery.md#source).

If the copy stops, read the reason beside **Bucket copy**. When **Start the copy again** is offered, it retries with the saved settings. If the folder holds a copy Waitron cannot use, choose an unused folder under **Change bucket**.

If the bucket suggests another box may be writing the copy, use **Change bucket** only if you know this box is serving the venue. If the bucket shows that another box may have taken over the copy, restarting this box will not resume it. Choose a new folder only if you know this box is serving the venue. If another box replaced this one, switch this box off.
