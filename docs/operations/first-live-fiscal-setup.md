# Set up your first Live fiscal identity

Set up boxes for the same taxpayer one at a time, including boxes at other venues. Do not set up a
box while another of them is being set up or restored, is taking over from its main box or is
recovering from an invoice identity conflict. Open the setup page only when that box has finished. If
the page was already open by then, reload it and fill it in again, or wait three minutes after the
other box finishes before you choose **Provision this box**. Otherwise two boxes can choose the same names, even when both clocks are correct.

## Review the business and clock

The box must run a Waitron release. None has been published yet. On any other build, the start
after a Live setup stops on the recovery page with `server.unreleased_build` ("This box is running a
test build.").

Choose **Start a new restaurant** in the local setup wizard and enter the administrator details.
If you start empty for a Spanish venue that files with AEAT, choose the certificate before you
enter the venue details. Check the tax ID and legal name the certificate supplies, and correct
the legal name if needed. If you imported a prepared configuration, review whether it belongs
to this same taxpayer before continuing.

Leave the mail server blank or enter your settings and send a test message.
On **Review and provision**, check the business details, the time zone
and the certificate. Choose **Provision this box** and keep the page open.

If the box’s internet time service is out of sync, **Check the time** opens over Review.
If the times agree, choose **Yes** if they’re right or **No** if they’re wrong.
If the times differ, choose **This device** only if its time is right. That choice sets
the box’s clock from your device.
You don’t need to enter your password again. Keep the box running and its clock unchanged
until setup finishes.

The box sends a sample to AEAT’s test service. If the check fails, Review shows the problem
above the buttons. You can edit the details and choose **Provision this box** again.
Once the test passes, setup continues automatically.

The clock and retry checks are in
`packages/fiscal-verifactu/src/setup/first-hour.browser.test.ts` and
`apps/setup/src/setup-app-first-fiscal.test.ts`, including a retry with an imported shop.

## Keep your recovery pack

On **Setup complete**, save the master key before you leave the page. You’ll need it to
open a backup. Choose **Download** to save the PDF, **Print** to open the same document
for printing, or **Copy** to copy the key. After you use one of these controls, choose
**Continue**.

If the box finishes setup but the reply with the pack never reaches this page, keep the page
open while the box restarts. When **Recovery pack** asks for your password, enter the password
for the administrator account you just created. Choose **Make recovery pack** to create a new
master key and save its pack.

If you closed Setup without taking the pack, sign in to the Dashboard as an administrator.
The Dashboard offers to make a new master key. Choose **Stop** to stay signed in and leave
the offer for the next administrator sign-in. If you make a new key, save the pack with
**Download** or **Print**, or use **Copy** to keep just the key.

Keep the PDF or paper outside the box and its backups. Keep an older pack while you retain
backups that need its key. Your Cloud login stays separate.

The English and Spanish browser checks in
`apps/server/src/first-fiscal-document-download.e2e.test.ts` compare the downloaded and
printed files and use the key from the PDF to authenticate the matching backup.

During recovery, select the recovery pack that holds this backup's master key, scan its master key
QR code, or type the master key. The typing check catches mistakes; opening the selected backup still authenticates the
complete secret.
See [recovering a box](hour-recovery.md).

## After an interruption

If setup offers **Try again** after a failed save, use it in the same tab to retry without
changing your details. If the reply was lost, check the attempt before starting over
(`apps/setup/src/setup-app-first-fiscal.test.ts`, “keeps recovery after a lost reply even
when Reconnect sees publication”).

Use **Reconnect** to inspect the attempt. If you see **Start again** and **Recover from backup**,
check the limits below before choosing either. Preserve the state and
venue folders when the page reports an uncertain or conflicting outcome. Do not delete records to
get past a refusal. On the ordinary setup server, either button first asks to stop the setup: the
stop deletes nothing and restarts the box into the repair page, which alone deletes.

**Start again** asks for no password: anyone who can open the repair page can use it and see what it shows — what the setup
reached and whether the setup database could be read. Pressing it
makes the box check what it would delete, and the page shows that before anything is deleted. The
box refuses, in the page's words, when the setup already finished, or when the setup database
holds an invoice or another record Waitron never deletes; when it cannot confirm that
deleting is safe, the page says so and does not offer it. If part of the setup database cannot be
read, the page says "The previous setup process was unsuccessful." without "No invoice was sent to
AEAT.", because the box may not have been able to check that database for invoices, and Start again
still deletes it. If a Start again is cut off, for example by a power cut, the next start finishes it, or
refuses with a page that says what to do. If that page lists files Start again did not create,
such as a venue copied from a backup, it offers **Keep everything and stop** or **Move these files
aside and finish Start again**, behind the administrator password you chose during setup. If the
attempt's recovery-key record is damaged, pressing **Start again** shows "This setup's
recovery-key record is damaged and cannot be read." above what Start again deletes; you can still
choose **Cancel**.

If the setup record’s bytes cannot be parsed as JSON, **Start again** and **Recover from backup** can show a separate warning after a full database read finds no sales or fiscal records. The warning says that Waitron cannot tell whether the setup reached AEAT. Confirming deletes the database, including any menu or staff rows; **Cancel** keeps everything. A missing, unreadable or oversized record, readable JSON with an invalid setup envelope, or unreadable or missing database stays refused. Saved trading settings, any node row, documents and outside evidence also keep their refusals. A setup that has activated and retains its box row therefore still cannot use this way out. If deletion is interrupted, the existing finisher resumes fingerprinted unchanged files; changed files produce an explanation without a Move choice because no readable setup record can identify an administrator.

When the venue database is missing, the box cannot check whether the attempt filed anything to
AEAT or made a sale. Pressing **Start again**
says so, lists what the attempt's own record says it reached — whether it did not start, started
or finished activation — and offers **Recover from backup** there too. Start again then asks you to tick "Nothing was filed to AEAT and nothing was
sold." If the setup already finished, the box refuses instead, with "This setup already finished,
so deleting it is not offered." **Reconnect** remains available. If the attempt's
recovery-key record is damaged, the page also says "This setup's recovery-key record is damaged and
cannot be read." above what Start again deletes, and you can still choose **Cancel**.

If setup saved trading settings and stopped while publishing, you can use this confirmation when
the settings identify this box and the venue write-ahead log is missing or empty. The log can
still hold committed records after the database is lost.

If a file cannot be deleted, or the disk fills part-way through, the page says "Deletion
interrupted. Reload the page to continue.", the box restarts, and the next start tries the deletion
again.

**Recover from backup** is offered wherever Start again is, asks for no password either, is
refused in the same cases, and runs the same deletion. Its confirmation says "Recover from backup
first deletes what was entered in the setup that stopped part way. No invoice was sent to AEAT.
Then you choose the backup." After the box restarts, **Reconnect** opens "Join or recover an
existing restaurant", where the [ordinary restore](hour-recovery.md) opens the same check page for a
backup file, your backup location or Waitron Cloud. Choose **Review backup**, check the business
and the three statements, then choose **Restore backup**. After Start again, **Reconnect** opens "Set up this box"
instead. A reload before Reconnect forgets which was chosen and opens the page's first
screen; if that asks "Is this page secure?", choose **Join or recover** there.
Secure-connection repair is available:
choose **Set up secure connection** on the repair page and follow the
[connection repair procedure](../../apps/server/README.md#repairing-the-secure-connection).
A732's proposed fresh-workspace action and recovery desk were withdrawn by the owner on
21 October 2026. Promotion's browser screen and complete venue-copy adoption remain separate work.

## When both credentials are lost

If you have lost both the administrator password and every recovery pack holding the master key, reinstall the box and set
it up again (owner, 2026-10-21). Reinstallation loses the box's local data. The new setup starts a
fresh fiscal identity and chain; it does not reopen the old account or continue its history.
Keep any separately held archive, bucket or managed Cloud copy: recovering one still requires
its master key and the [ordinary restore checks](hour-recovery.md). Reinstalling cannot
replace that key. This documentation change does not authorise a reset or reinstall now.

## Use the provisioning command

Build the provisioning bundle with `pnpm --filter @waitron/provisioning build`, then run its
`venue` command against the intended migrated venue directory with `WAITRON_STATE_DIR` set.
Choose an absolute `--recovery-pdf` destination outside the host-state and venue folders, naming a
file that does not exist yet. The command never writes over a file there, since it may be an earlier
setup's recovery pack; it says so and stops before it records or waits for anything
(`packages/provisioning/src/cli-first-setup.test.ts`, "a recovery-pack path that already holds a
file is refused, with what to do, before any wait or setup record"). After Start again, name a new
file or move the earlier pack to another folder.
For example, with your real paths:

```sh
WAITRON_STATE_DIR=/var/lib/waitron/state \
  node packages/provisioning/dist/bin.js venue \
    --venue-dir /var/lib/waitron/state/venue \
    --recovery-pdf /media/recovery/olivo-recovery.pdf
```

Follow the venue, password and kept-document prompts; the command asks nothing about the clock or
recent setups. It needs the box's internet time service to say it is synchronised (it asks
`timedatectl show -p NTPSynchronized --value`); otherwise it explains why and stops. `timedatectl`
reports on the machine the command runs on, so run the command on the box itself: where
`timedatectl` is missing or fails, the answer is "not synchronised" and the command stops
(`packages/provisioning/src/timedatectl-reader.ts`;
`packages/fiscal-verifactu/src/initial-hour-setup.test.ts`, "the terminal with only the box's
clock explains and cancels without a question"; `packages/provisioning/src/first-setup-command.test.ts`,
"names the series with no browser when the box's time service is synchronised" and "names none when
the box's time service is not synchronised"). When the name must wait, it prints why and the
time it carries on at, and waits in the same run; keep it running
(`packages/provisioning/src/cli-first-setup.test.ts`, "the venue command claims ownership, waits
out its settle wait saying why and until when, before any venue write, and carries on in the same
run"). If the command is stopped, or refused after the setup began, a later run asks nothing,
changes nothing, says what happened, and is refused with `setup.attempt_conflict`, or
`setup.attempt_uncertain` when activation stopped and the box could not tell whether it finished
(same file, "a retained setup (%s) is refused before any question, and nothing on disk changes").
Choose Start again on the box's setup page, then run the command again. Start again deletes what the
setup entered (`apps/server/src/first-setup-command-start-again.test.ts`, "a command refused before
activation leaves a setup Start again deletes, and the next command run completes"). It deletes
nothing, and the page says why, if the setup already recorded something that must be kept, such as
an invoice (`apps/server/src/first-setup-start-again-held.test.ts`, "an invoice record refuses the
summary and Start again setup.start_again_refused kept-records, and nothing changes"), or if the
box cannot confirm that deleting it is safe. A setup whose activation began but stopped before it
wrote anything to the venue database is deleted too, when nothing else of it is left beyond what
Start again deletes for a setup refused before activation (same file as the first, "a command cut
off at %s before its stamp, with an empty database and nothing outside it: Start again deletes it,
and the next command run completes"). `--yes` does not
answer the retention question. Production additionally needs the accepted readiness
receipt. Supply login secrets through their private prompts or supported environment variables,
never command arguments. `WAITRON_INITIAL_VENUE_INPUT` cannot supply Live activation authority.
The [provisioning reference](../../packages/provisioning/README.md) describes the options.
