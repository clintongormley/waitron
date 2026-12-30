# Keep recovery keys and investigate a box

## Keep the recovery pack

In **Backups**, open **Scheduled backup** and choose **A folder on this box**, **S3-compatible storage** under **Off-box storage**, or both, then save. Bucket
archives copy the current bucket settings when you save. Later edits to your backup
location do not move those archives. The recovery pack says where the archives
and the live backup were kept when it was printed, or that those places could not be read or
printed, but never how to sign in to their bucket, so
keep your own way to sign in to that bucket away from the box.

**Recovery pack** in **Backups** prints one PDF holding the master key: see
[Print a new recovery pack](recovery-document.md). Keep the pack secret and off the box, outside the
bucket. Keep earlier packs while you keep any backup that might need their keys. When it says
the pack is out of date, print a new one: the pack from first setup names no copies, and an older
pack does not follow a copy to a new place.

See the [archive settings reference](../../apps/server/README.md)
and [restore procedures](../developers/offline-fiscal-restore.md).

## Restore this box’s settings

If the main box offers **Restore settings**, you can recover its settings without losing
sales made since the last backup. If you have already switched to the spare box, leave the
old main box off.

Use the master key that protected the saved settings. If you changed keys after the copy
was made, you need the earlier recovery pack. Check that no other box is taking sales for
this restaurant, tick the box and choose **Restore settings**. Wait for the box to restart.

If the box has lost its settings and has no saved copy, it cannot take sales, even if it is
your only box. Restoring a full backup can lose sales made after that backup.

## Recover from an interrupted first setup

If the repair page offers **Start again**, choose it. After the box restarts, choose **Join or
recover a restaurant**. If the page offers **Recover from backup**, choose that to open
**Join or recover an existing restaurant** after the restart. If another box is running Waitron, choose **Add
this box as a spare** when offered. Continue as the main box only if any replacement box is
switched off for good. Either way, Waitron sets the old files aside.
[Restore as on a new box](hour-recovery.md#recover-while-first-setup-is-blocked). Keep
the selected copy's master key ready and, for a bucket or Cloud copy, its recovery pack, kit or
Cloud login. A backup file
carries two databases, the venue's (`db.dump`) and the old box's own (`node.dump`), and a file
without `node.dump` is refused (`restore.archive_incomplete`, `apps/server/src/restore.ts`).

## Capture detailed logs while reproducing a problem

Open **Diagnostics** with an account that has **Manage backups, updates and certificates**. The list starts with warnings
and errors and shows times in the venue’s time zone. Search by event, detail or request ID.
Choose **Turn on detailed logging** before reproducing a problem. Right after reproducing it,
choose **All levels (last 5 minutes)**. Detailed logging lasts 15 minutes. The expiry appears above
the list.

**Pause** freezes refresh; **Resume** starts it again. **Clear** removes only the displayed
lines. It does not delete saved logs, so the next refresh can display them again.

The [diagnostics screen](../../apps/dashboard/src/screens/diagnostics-screen.ts),
[API](../../apps/server/src/diagnostics-api.ts) and
[verbosity controller](../../apps/server/src/verbosity.ts) describe these controls.
The proposed one-touch problem-report system is separate work.

## Reconnect a print agent

Open `http://<agent-host>:9110`, or its configured setup port. A connected agent refuses
network access to its setup page; inspect that page on the agent's host through localhost.

If it cannot reach the venue, **Join a new network** starts a five-minute wait.
**Cancel reset** or a successful reconnect cancels it. If the wait ends while still
disconnected, the agent forgets its approval and saved box list. On a separate agent,
save the new box address and approve its join in the dashboard. A container-fixed box
address cannot be changed on that page. On the venue's spare box the agent prints through the main
box. When it cannot reach the main box, the page says so and offers no new reset; it prints again
once it reaches the main box or this box becomes the main box. If the agent was deleted on the main
box, open **Printers**, then **Print agents** and **Add an agent**, and choose **Add** beside its
name under **Previously added print agents**.

This resets print-agent connectivity, not the venue database or fiscal identity. The
[setup page](../../apps/print-agent/src/setup-page.ts) and
[agent](../../packages/print-agent/src/agent.ts) retain the connection and reset rules.

## Pair a Bluetooth printer

In **Printers**, open **Add a printer** and scan. Choose **Pair and add** beside an
unpaired Bluetooth printer, enter the PIN from its manual, then complete the add form.
Use **Show all devices** if the scan result is hidden by the printer filter.

**Pair** on an already active printer pairs it again without adding a registration.
Use **Delete** to remove the Bluetooth printer and ask its boxes to unpair. If Waitron says
a box may still be paired, make sure the box is on and wait for any Bluetooth request to finish. Then add the printer and choose **Delete** again.

See the [printer screen](../../apps/dashboard/src/screens/printers-screen.ts),
[printer API](../../apps/server/src/print-printers-routes.ts) and the
[box installation instructions](../../deploy/README.md) for the host's Bluetooth setup.
