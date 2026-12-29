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

If the box could not check the certificate, try **Next** again in setup or **Validate again** in the certificate window. If the check repeatedly cannot finish, export the certificate again with modern encryption or choose another file.

If setup stops during activation, follow [the recovery steps](backup-recovery.md#interrupted-setup).

## Retry a check in Venue settings {#dashboard-check}

Open **Venue settings → Business** to install or replace the certificate. If asked when you install it, [confirm your sign-in](staff.md#account-access).

Choose the file, enter its password and select **Continue**. Check the legal name and tax ID, then select **Validate certificate**. The window stays open while Waitron checks with AEAT. When you see **Valid**, select **Save** to install the certificate.

On a Preparation box you can install it at any time; practice sales are never sent to the tax agency.

On a Preparation box, **Change** and **Replace certificate** on the [Go live page](going-live.md#before-you-start) open the same window, where you choose the file.

If the certificate details fail to load after you install it, select **Try again** to read the saved certificate without installing it again.

If AEAT answers with an error, or the check fails unexpectedly, while you replace a certificate, the
current one stays installed. Select **Validate again** to check again, or **Back** to choose another file or to leave with **Cancel**.

If the card says AEAT did not accept the certificate, fiscal records wait. Install a new
certificate.

## Validate the installed certificate {#validate}

When a certificate is installed, its card in **Venue settings → Business** has
**Validate certificate**. Select it, then select **Validate**. Waitron checks the dates and the tax ID
on the certificate. If they are right, it asks AEAT.

You get one of three answers:

- **Valid**: AEAT accepted the certificate.
- **Not valid**: the certificate has expired, is not valid yet, is for another tax ID, was not
  accepted by AEAT, or cannot submit records for your tax ID. Select **Replace certificate** to
  install another one.
- **Could not be checked**: Waitron could not read the certificate file, could not reach AEAT, or got
  an error from AEAT.
  AEAT may also leave the check unanswered.

The window says which reason applies. If **Validate again** is shown, select it to
repeat the check.

If you can read the card but cannot manage the system, select
**Sign in with permission to manage the system**. This can change the dashboard account.

**Valid** describes the certificate at that moment and does not promise that a later filing will
succeed. [Box status explains the waiting records](box-status.md#retry-now).
