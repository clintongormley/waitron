# Print a new recovery pack

The recovery pack is one PDF holding what you need when the box fails. Its first page holds the
master key, with its name and QR code, five short steps for when the box has failed or is lost, and
where each copy of the venue's data was on the day the pack was made, or a line saying that those places could not be read or printed. It never holds a storage
password or access key. The pack from first setup names no copies, because none are set up yet:
print a new one once backups are set up, and again when a copy moves. When emergency start in Cloud is
available, the first page also holds a QR code for the venue's Cloud address. Printing another copy
needs the current master key; if you have lost the recovery pack,
[generate a new master key](#generate-a-new-master-key) instead. You need the system-management
permission and a secure (HTTPS) connection to that box.

1. Open **Backups**, then **Recovery pack**. Check the latest pack’s number and date.
   The page warns you if the pack is out of date or the box cannot read where you keep
   your copies. Choose **Print**.
2. Type the current master key, or choose the recovery pack PDF that holds it. Printing changes no
   key: the new pack holds the same master key. A wrong master key prints nothing. If the master
   key is lost, choose **Generate a new master key** instead (below).
3. Choose **Print the recovery pack**. If Waitron asks you to confirm it is you, use your password or
   **Use your passkey**. If your account uses an authenticator app, also enter a code from it or one
   of your recovery codes. This confirmation covers protected actions in this browser for 15 minutes
   or until your session ends. Signing in with your password also counts for 15 minutes, as does a
   passkey if your account has no authenticator app, but not for making a new master key
   or changing your own sign-in details.
4. Choose **Download PDF**, **Open to print**, or both. The box keeps no copy, so save the
   pack or print it twice before you leave the page. Keep each one locked away in a different place,
   off the box.
5. Keep older packs for older backups. After **Generate a new master key**, restoring an older
   backup may still need an earlier master key. A new master key cannot authorise restoring an
   older backup whose master key you have lost.

For example, keep Monday's pack while you keep Monday's backup, even if you make a new master key
on Tuesday. Check the key name on the selected copy when you [recover the box](hour-recovery.md).

If the pack did not reach this browser, the dialog says so and explains each choice: print it again,
or stop and change nothing.

## Generate a new master key

In **Backups**, open **More**, then **Keys and backup check**, and choose **Generate a new master key**. The dialog asks you to keep the old pack, and every
earlier pack, for as long as you keep any backup that might need one of those keys; it gives no date.
Choose **Generate a new master key** and confirm it is you as above, even if you have just signed in. It makes a new master key in a
new pack, but the box keeps the current master key until the pack has reached this browser: the
browser then sends the new key back, and only then does the box take it.
While the box is making or taking the key, **Stop** and Escape do nothing. Once the box
takes the key, the dialog shows it with its name. Choose **Download** or **Print**, then
**Continue**. **Copy** puts just the key on your clipboard.

If nobody saved the recovery pack, sign in to the live Dashboard as an administrator.
On **Overview**, under **Still to do**, choose **Generate recovery pack**.
The download starts when the box confirms the new key. In **Backups**, you still
need to choose **Download** or **Print** to see **Continue**.

Restoring any new backup then needs the new master key. New backups are encrypted with a backup key from it, except those at Waitron Cloud, which use Cloud's own key. If the dialog or the page says backups still use a backup key from the old master key, choose **Change the backup key**.

If the dialog cannot finish, it says which of these happened:

- **The new master key did not reach this browser**, or **the box did not take the new master key**: the
  box kept the current master key, and the dialog shows no new key. **Generate a new master key** tries again; **Stop** closes the window.
- **The box may be using this new master key**: the browser could not confirm whether the box took
  it. The dialog still shows the key, with **Download** and **Print**. Save or print the pack, then
  choose **Try again**, which asks the box again: the dialog then carries on as above, or says the
  box did not take the key, or asks again. If you choose **Stop** instead, keep that pack anyway: the box may be using its key.

During an unfinished first setup, carry on in the tab that was doing it (reloading that tab
carries on until activation starts) and use that flow's recovery-pack step. Follow [first Live setup](first-live-fiscal-setup.md); do not start a
fresh identity just to obtain another pack.

## Change the backup key

In **Backups**, open **More**, then **Keys and backup check**. Choose **Change the backup key** and type the master key, or choose the recovery pack PDF. New backups, except those at Waitron Cloud, then use the next backup key, which a box you removed can't read. A wrong master key changes nothing. Backup files from before and after the change open with your master key.

## Implementation references

The dashboard card is [recovery-pack-card.ts](../../apps/dashboard/src/screens/recovery-pack-card.ts)
and its dialogs [recovery-pack-dialog.ts](../../apps/dashboard/src/widgets/recovery-pack-dialog.ts),
which makes a new key's pack through [new-recovery-pack.ts](../../apps/dashboard/src/widgets/new-recovery-pack.ts),
and [backup-key-dialog.ts](../../apps/dashboard/src/widgets/backup-key-dialog.ts).
The server's [recovery pack routes](../../apps/server/src/backup-recovery-pack-api.ts) check
`system.manage`, the secure connection and a fresh sign-in, check a typed master key before printing, make a new master key when asked
and take it only when the browser sends it back with its pack's receipt, and keep a record of the venue's latest pack, with a digest of the places it printed, and each master key's name and check value, never the
key itself, the places or the rest of the pack's contents. [Route tests](../../apps/server/src/backup-recovery-pack-api.make.test.ts), [copy place tests](../../apps/server/src/backup-recovery-pack-api.copies.test.ts)
and [confirm tests](../../apps/server/src/backup-recovery-pack-api.backup-key.test.ts) cover the request boundary; [dialog tests](../../apps/dashboard/src/widgets/recovery-pack-dialog.test.ts)
and [card tests](../../apps/dashboard/src/screens/recovery-pack-card.test.ts) cover the actions.
This procedure grants no restore or fiscal activation authority.
