# Modules

## Set up a card provider {#set-up}

Open **Modules** in System to configure a card provider.

Select the provider's row, or choose **Configure** in its menu. Enter its credentials and choose **Save**.
Use **Cancel** to discard your changes. To keep your place in the list, open the provider’s link in
a new tab. You can also copy the link from the row or its **Configure** action.
Each reader's status is on [Card readers](card-readers.md#offline-unknown). For unfinished payments, open **Check card payments**
in **Sales and tax**.

The **Enabled**, **Disabled** and **All** filters show a module's state separately from its
configuration. **Add a module** shows disabled modules in the same list. Choose **All categories**
to see all optional modules.

## Enable tips or a test account {#payment-settings}

Open **Venue settings → Venue** and find **Payments**. Turn on **Offer tips at the till** and
choose **Save**. With tips on, **Pay** on a table's bill first shows the guest their bill.

On a Prepare box, configure your provider's test credentials in **Modules** first. Open
**Card readers** under **Hardware**. In **Settings** at the top of the page, turn on
**Use card providers' test accounts** and choose **Save**.
Turn it off to return to the card simulator.

## Disconnect a card provider {#disconnect-provider}

To remove a provider's saved credentials, choose **Disconnect** in its Modules row menu,
then **Disconnect this provider?** to confirm. Remove its readers on
[Card readers](card-readers.md#remove) first: a provider with readers switched on can't be disconnected.

## Turn a card provider on or off {#provider-state}

As an administrator, choose **Turn off** in the provider's row menu and confirm. Remove its
readers on [Card readers](card-readers.md#remove) first; a refusal names any readers still switched on and links you
there. Turning it off keeps its credentials for earlier payments and refunds.

To add readers again, select **Disabled** or **All**, then choose **Turn on** and confirm. **Configured** tells you whether its
credentials are saved; it is separate from **Enabled**.

## Turn Bookings on or off {#bookings-state}

As an administrator, choose **Turn off** or **Turn on** in the Bookings row menu and confirm.
**Waiting for restart** means the change is saved. Open **Box status** in System and choose **Restart the box**
when you can pause service. Tills reconnect; check and resend any station send interrupted by the restart.
Your saved bookings stay on this box when Bookings is off.

If the main box repeatedly fails to start, its recovery page offers **Switch Bookings off and start again**.
Open the secure address and enter an active administrator's password, or choose **Stop** to leave it unchanged.
An administrator without a password cannot use that recovery action.

## Turn Payments or Spanish workforce rules on or off {#module-state}

As an administrator, choose **Turn off** or **Turn on** in the module's row menu and confirm.
**Waiting for restart** means your choice is saved. Open **Box status** in System and choose
**Restart the box** when you can pause service. Check and resend any station send interrupted by the restart.

Before turning Payments off, turn every card provider off, removing its readers first.
After restarting, you can still take cash and enter cards taken on a separate terminal. Earlier
payments, refunds and payment checks remain available. To add readers again, turn Payments on,
restart, then turn the provider on.

With Spanish workforce rules off, you can still plan rotas and record working time. Spanish-rule
checks and the Spain time-record export are unavailable until you turn the module on and restart.
Your personal-data download keeps your clock records in `clock-entries.json`; its Spanish-format
`time-record.pdf` and `time-record.xlsx` files are omitted while the module is off.

## Check abandoned-order refunds {#abandoned-refunds}

If a customer leaves after a SumUp charge, open **Check card payments** in **Sales and tax** and check **Abandoned-order refunds**.
Waitron attempts one full refund when SumUp identifies the payment as yours, the amount matches and no refund exists.
A payment taken outside Waitron on the reader stays for you to check.

**Refund confirmed** means SumUp lists the full amount returned. For an unconfirmed payment, use its charge date, reference and amount to check it in SumUp before refunding there, so you do not return the money twice.
Check this list even if an earlier payment warning is still open in Alerts.

## Resolve a held card payment {#resolve-held-payment}

In **Sales and tax**, open **Check card payments** and find the payment under **Held: paid out at a different amount**.
Use the order number and bill name to find the payment. For a paid delivery that was handed over or whose table was removed, look for its recorded place.
Check how much the customer was charged and how much you still hold in your card provider's dashboard.

- **Refunded.** Refund the held amount in the provider's dashboard and confirm the refund there.
- **Put on a bill.** Ring up the dishes again on a new bill. Use a till whose profile allows
  payments on a separate card terminal. To record the existing charge, choose **Card** or **Other
  card machine**. Choose **Paid outside Waitron** where offered. Apply the amount the
  provider confirms you still hold, up to the amount due. Leave any unpaid balance due or collect
  it separately. Check any excess with your provider before recording the outcome. Do not charge the card again.

On the held payment, choose **Record outcome** and select what you did. Add a note if useful,
enter your manager PIN and choose **Record**.
