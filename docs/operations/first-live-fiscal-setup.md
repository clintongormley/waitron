# Set up your first Live fiscal identity

If another venue uses the same tax ID, switch on **Another venue uses this same tax ID** on **Your
venue** and enter letters or digits that no other venue uses in **Invoice numbers start with**. Only
one venue can leave the switch off. Setup cannot check this against the other venues. The letters
cannot be changed once the box is live.

Set up boxes whose invoice numbers start the same way one at a time: boxes of one venue, or of
venues with this tax ID that typed the same letters or none. Do not set up a box while another of
them is being set up or restored, is going live, is taking over from its main box or is recovering
from an invoice identity conflict. Open the setup page only when that box has finished. If the page
was already open by then, reload it and fill it in again, or wait three minutes after the other box
finishes before you choose **Provision this box**. Otherwise two boxes can choose the same names,
even when both clocks are correct.

The Dashboard's **Go live** page asks for the same letters, filled in if the Preparation box has them.
It cannot check them against the other venues either. If the numbers of two boxes start the same way,
open that page only when no other of those boxes is doing any of those things. If the page was
already open by then, reload it.

## Review the business and clock

The box must run a Waitron release. None has been published yet. On any other build, the start
after a Live setup is refused as `server.unreleased_build` and the recovery page says "Waitron
is not installed correctly on this box". Choose **Technical details** at the bottom to see the code.

Choose **Start a new restaurant** in the local setup wizard and enter the administrator details.
If you start empty for a Spanish venue that files with AEAT, choose the certificate before you
enter the venue details. Check the tax ID and legal name the certificate supplies, and correct
the legal name if needed. If you imported a prepared configuration, review whether it belongs
to this same taxpayer before continuing. If it came from another venue with this tax ID, make sure
**Another venue uses this same tax ID** is on and enter different letters.

Leave the mail server blank or enter your settings and send a test message.
On **Review and provision**, check the business details, what your invoice numbers start with
if you share the tax ID, the time zone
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

If nobody saved the recovery pack, sign in to the live Dashboard as an administrator.
On **Overview**, under **Still to do**, choose **Download a new recovery pack**.
The download starts when the box confirms the new key. In **Backups**, you still
need to choose **Download** or **Print** to see **Continue**.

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

If you see **Stop this setup**, choose **Cancel** to let the other person continue. Stopping ends
their attempt and restarts the box. It keeps the files. Choose **Reconnect** after the restart.

On the stopped setup page, **Start again** opens the choice of a new setup or a restore after the
box restarts. If Waitron cannot open the restaurant’s data, choose **Recover from backup** or
**Set up again**. [Check what you can recover](hour-recovery.md#recover-while-first-setup-is-blocked)
before you choose. Keep the state and venue folders intact if the outcome is uncertain.

Anyone who can reach the stopped page over a secure connection can start recovery without a
password. The box asks about a replacement before moving the old files aside. If another box is running Waitron, choose **Add this box as a spare**.
Confirm a restart as the main box only if any replacement is switched off for good. If you see **Set up secure connection**, follow the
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
If the box shows **Setup stopped before it finished**, choose **Start again**. Confirm only
if any replacement box is switched off for good. Wait for the box to set the files aside and
restart before you run the command again. If Waitron cannot open your restaurant’s data,
[check what you can recover](hour-recovery.md#recover-while-first-setup-is-blocked) first.

`--yes` does not
answer the retention question. Production additionally needs the accepted readiness
receipt. Supply login secrets through their private prompts or supported environment variables,
never command arguments. `WAITRON_INITIAL_VENUE_INPUT` cannot supply Live activation authority.
The [provisioning reference](../../packages/provisioning/README.md) describes the options.
