# Confirm the venue time zone

## When trading is stopped {#stopped}

If the venue's saved time zone is missing or invalid, Waitron stops trading before starting its payment and invoice work. Sign in to the dashboard. If your account cannot configure the venue, choose **Sign in as a manager**. This signs you out and opens sign-in. Use an account with permission to configure the venue to confirm its time zone.

## Confirm {#confirm}

The page shows the time zone for the venue's saved country and province, with the local date and time there, the business day and the time your business day starts. Before that time, the business day can be yesterday. For example, at 01:30 on 15 October with a business day that starts at 06:00, the business day is 14 October.

Choose **Confirm time zone**. The time your business day starts and its scheduled changes stay as they are.

## After saving {#restart}

Waitron saves the zone and requests a restart. Trading stays stopped until startup checks pass. Choose **Reload** after the restart. If the page cannot read the latest status, choose **Check status**; a successful save stays saved.

If the save reply is lost, the page checks the saved status before letting you confirm again. A zone already saved does not need a second confirmation. Old invoices and payment facts keep their recorded dates and amounts.

## Receipt dates {#receipts}

Your receipt and its reprints show the date and time recorded when the invoice was issued. A later zone change does not change that date or the invoice date in its QR code.
