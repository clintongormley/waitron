# Choose a certificate that setup can use

For a live Spanish venue, choose your `.pfx` or `.p12` certificate file and enter the passphrase
you used when exporting it. Setup does not ask for it in Demo or Preparation.

## Check your venue details {#venue-details}

When you start an empty live setup in Spain, choose the certificate before entering the venue
details. Check the legal name because it appears on receipts. Fill in any missing details.

With a personal certificate, check both the suggested name and tax ID. If they belong to your
adviser, replace both with your business’s details. With a company certificate, you can correct
the name. To change a read-only tax ID, go back and choose the right certificate.

## Correct a refused file {#refusals}

Setup checks the file before running the fiscal test or provisioning the venue. A wrong passphrase
is explained under **Certificate passphrase**. A file that cannot be opened, uses old encryption,
has no private key, has expired, is not valid yet or is for another tax ID is explained under
**Certificate file**.

Correct the passphrase or choose a replacement file, then select **Next**. For a file with no private key or old encryption, export the certificate again with its
private key and modern encryption. The export instructions are on the certificate screen.
If a file exported from a Mac is still refused and the certificate is also installed in Firefox, export it from Firefox instead.

Provisioning runs the fiscal test. If AEAT refuses the certificate, select **Edit** beside the certificate on the review page and choose another file.

If the file is for another tax ID, choose the venue's certificate. If the venue's tax ID is the
wrong one, select **Back** and correct it. If setup says the details are frozen, select **Abandon
this attempt**, then **Enter new setup details**; if that is not offered, use **Start again**.

If a certificate is refused while finishing an interrupted setup, correct it first. Setup then
asks you to confirm ownership again before you continue.

If the box could not check the certificate, try **Next** again in setup or **Save** again in the certificate window. If the check repeatedly cannot finish, export the certificate again with modern encryption or choose another file.

If setup stops during activation, follow [the recovery steps](backup-recovery.md#interrupted-setup).

## Retry a check in Venue settings {#dashboard-check}

Open **Venue settings → Business** to install or replace the certificate. If asked when you install it, [confirm your sign-in](staff.md#account-access).

On a Preparation box you can install it at any time; practice sales are never sent to the tax agency.

If the certificate details fail to load after you install it, select **Try again** to read the saved certificate without installing it again.

If replacing a certificate fails with an HTTP error or an unexpected check failure, the current
certificate stays installed. Check the internet connection, or choose another file in the
certificate window. Select **Save** to check again. Select **Cancel** to stop without replacing
the current certificate.
An HTTP status alone does not tell you whether waiting will help.

If the card says AEAT did not accept the certificate, fiscal records wait. Install a new
certificate.

## Find out what a check observed {#diagnosis}

When repeating Save does not explain the failure, open **Diagnose connection** from the certificate
card in **Venue settings → Business**, or after a refused install. Opening the panel sends no query.
It keeps **Observed**, **Cause** and **Available choices** separate: an HTTP status or a closed
connection alone does not establish why the request failed. When the check finds what is wrong with
the file, the panel says so and leaves out **Cause**.

## Choose what you inspect {#diagnosis-source}

Choose **Installed certificate** to inspect the certificate file stored on this box, or
**Selected replacement, not installed** for the file and passphrase you choose here.
Select **Use this certificate**, then select **Read again**. This checks the chosen certificate file locally
without a network query. It does not substitute the installed certificate for a replacement file.
If no certificate is installed, the panel asks directly for the file and its passphrase.

The **Saved installation record** describes a past installation. Its type and installation time
are not verified current facts until the panel says that the certificate file matches that record.
After a successful local inspection, you can see the configured environment, destination and
certificate file type.

## Sign in at the action {#diagnosis-authority}

If you can read the card but cannot manage the system, use **Sign in with permission to manage the
system**, or **Stop**. Sign-in can change the dashboard account. After any account or permission
change, choose your file and enter its passphrase again, select **Use this certificate** and **Read again**.
Sign-in does not resume a check or Save for you.

## Read the result within its limits {#diagnosis-results}

After local inspection succeeds, **Run check** sends one read-only query using that certificate file.
It files no invoice and installs nothing. **Check again** is another explicit attempt; the panel
does not retry automatically. A completed query describes that attempt, not a promise that a later
filing will succeed. [Box status explains the waiting records](box-status.md#retry-now).

The check allows 30 seconds for opening the file, connecting and reading the reply, then up to two
seconds for cleanup. An oversized reply, a timeout, an unreadable reply and an HTTP response are
different observations. If the browser loses the answer, the result is unavailable; no remote
cause has been established. You can select **Read again** for a new local inspection or **Stop**.

If the installed certificate changed meanwhile, select **Stop and reload saved card**. This closes
diagnosis and makes an ordinary signed-in card read. Reopen diagnosis, select **Use this certificate** and
inspect again before running another check. **Read again** cannot reuse the old revision.

## Stop, copy or choose a replacement {#diagnosis-stop}

**Stop**, or Escape, cancels the attempt and closes the panel. Diagnosis leaves the installed
certificate and fiscal records unchanged. **Copy evidence** copies a limited diagnostic summary
when you choose it; it excludes the file, passphrase and certificate identity details.

Use **Install certificate**, **Replace certificate** or **Edit selected file** to return to the separate editor.
Only that editor's **Save** can install a certificate, after running its own checks.
This panel cannot repair the box's network configuration or a persistent external refusal.
Its evidence can help you choose your next step, but another identical check is not a repair.
