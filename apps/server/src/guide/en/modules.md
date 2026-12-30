# Modules

## Set up a card provider {#set-up}

Open **Modules** in System to configure a card provider.

Select the provider's row or its › chevron. If the row has a menu, you can also choose **Configure**. Enter its credentials and choose **Save**.
Use **Cancel** to discard your changes. To keep your place in the list, open the provider’s link in
a new tab. You can also copy the link from the row or its **Configure** action.
Each reader's status is on [Card readers](card-readers.md#offline-unknown). For unfinished payments, open **Check card payments**
in **Sales and tax**.

The **Enabled**, **Disabled** and **All** filters show a module's state separately from its
configuration. **Add a module** shows disabled modules in the same list. Choose **All categories**
to see all optional modules.

## Offer tips {#payment-settings}

If you set up from scratch with Payments on, tips are on. This includes Demo. To change the
setting, open **Venue settings → Venue** and find **Payments**. Set **Offer tips at the till**
and choose **Save**. When tips are on, enter up to three percentages under **Suggested tips**.
The starting rates are 5%, 10% and 15%. Leave boxes empty to offer fewer, and enter at least one.
Guests can also choose **Other amount**. Switching tips off keeps your saved rates for next time.

After the first clock-in, choose **Who gets the tips** even if you have switched off tip offers.
If you have several departments, open each one separately. Choose **Each waiter keeps their own**
or **Shared**. For shared tips, choose **By hours** or **Equal**. Select **Who takes part** in
either case. Until you change the list or how you share tips, you can still change the first start date on its own.
When you change the list or how you share tips, **Applies from** shows
today's trading day. You can choose an earlier day. Only your changes apply from that day.
Choose **Save**.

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
**Waiting for restart** means the change is saved. Open **Box status → Box** in System and choose **Restart the box**
when you can pause service. Tills reconnect; check and resend any station send interrupted by the restart.
Your saved bookings stay on this box when Bookings is off.

If the main box repeatedly fails to start, its page can offer **Start without bookings**.
Open the page at the secure address, choose it, enter an active administrator's password and choose
**Switch Bookings off and start again**, or **Stop** to leave it unchanged.
An administrator without a password cannot use that recovery action.

## Record a booking's payment {#booking-payment-record}

When a company pays for its booking before the day, record the payment against
the booking. Waitron issues the company its receipt or full invoice straight away and prints or
emails it, as you choose. On the night staff add the payment to the table's bill instead of
charging it again ([Use a booking payment on a bill](table-service.md#booking-payment)).
You need **Manage bookings**, which managers have by default.

In **Bookings**, find the booking and choose **Record a payment…** (in its row menu on a phone).
You can record a payment while the booking is **Booked**.
Enter the **Amount** and, in **Received
on**, the day you received the money, which cannot be after today.

In **Payment method**, choose **Cash** and the drawer you put the cash in. Waitron opens it for payments received today. For a transfer or cash kept elsewhere, choose **Outside Waitron**. This leaves the cash count unchanged. You can add a transfer reference in **Note**. Money taken on a separate card machine is **Outside Waitron**.

Choose **Print receipt** and a **Receipt printer**, or **Email receipt** and enter the address. The
list starts on the venue's own printer when one is set
([Venue printers](printers.md#venue-printers)). For a full invoice, choose **Full invoice instead**,
enter the company's name, tax number, address and country, and choose **Print invoice** or **Email
invoice**. Then choose **Record payment**.

If the receipt cannot be printed or emailed, you can still record the payment, and the dashboard
has an alert for its receipt ([Print from dashboard Orders](table-service.md#dashboard-documents)).
**Full invoice instead** shows only when the invoice can be printed or emailed.

The receipt or invoice is dated the day you record it and has one line naming the booking's date
and number of guests, at the dine-in VAT rate of the day the money arrived. When the money arrived
on an earlier day, the record sent to the Tax Agency gives that day as the date of the operation.
If the booking later moves, the line keeps the date it had when you recorded the payment. A receipt
above the simplified-invoice limit is refused, and nothing is recorded
while the box waits for its time to be confirmed.

The booking lists each **Advance payment** with its invoice number, amount, payment method and date and, once it is no
longer waiting, what became of it: kept by the restaurant, refunded from a drawer or outside Waitron, or used on a bill, with
any part refunded from there, for example **€8.00 refunded in cash** or **€8.00 refunded
outside Waitron**. If you have access to **Invoices**,
open the number to see the document over the list for its issue date. You can open it in a new tab
to keep your place in **Bookings**.

Choose **Email** to send the receipt or invoice to the address you enter. On a phone, choose the
document by number in the booking's row menu.
If the contact email is missing, use **Go to Receipts** to add it if you can change venue settings.

If the daily check found a card refund, the booking shows it separately. You can only keep or refund the balance. If the full amount went back, you can cancel or mark a no-show without choosing what to do with the payment.

On a **Completed**, **Cancelled** or **No-show** booking, choose **Issue corrected receipt…** or **Issue corrected invoice…** for a payment refunded to the card in full. This corrects the document without returning any more money. On a phone, open the booking’s row menu. You need **Manage bookings** and **Issue corrective receipts and invoices**.

When a booking still has money to keep or refund, **No-show** and **Cancel** each open a
dialog that says what the guest paid. Choose **Keep** to keep the money, or **Refund…** to
choose where the money comes from. Either way, Waitron corrects the payment's receipt or invoice to zero. **Back** in the dialog closes it and leaves the booking as it was. On a phone,
**Cancel** is **Cancel booking** in the booking's row menu.

On such a booking, **No-show** and **Cancel** need the **Issue corrective receipts and invoices**
permission as well as **Manage bookings**. Without them, the dialog says so and keeps its choices:
choose one again to sign in as someone who has them, and Waitron then makes that choice.

If a card refund shows **No answer yet**, choose **Check again** on that payment. If the refunds under way cover the whole balance, **Cancel** or **No-show** frees the table without sending another refund. For a partial refund, wait for the answer before you decide what to do with the balance.

A payment still waiting has **Refund…**, whatever the booking's status. On a phone, it is in the
booking's row menu, for example **Refund €40.00 advance payment…**. It opens a dialog that says
how much to refund to the guest. You refund the whole amount left. Waitron corrects the payment's receipt or invoice to zero. **Refund…** needs
**Manage bookings** and **Issue corrective receipts and invoices**.

For either refund you also need **Give cash refunds**. Check the selected method before you confirm.
Choose **Cash** and the drawer you take the money from. If you already returned the money another way,
choose **Outside Waitron**. You can add a reference in **Note**.

To refund a payment taken on Waitron's card reader to its original card, choose the card. If several payments are waiting, use **Refund…** on each one. The receipt or invoice is corrected once the card company confirms the refund. **Check again** also needs **Give cash refunds**; on a phone, it is in the booking's row menu.

The corrected receipt or invoice is emailed to the address the original was emailed to. If the
original was not emailed, it prints on the venue's receipt printer (a receipt) or invoice printer (a full invoice)
([Venue printers](printers.md#venue-printers)). If it cannot be emailed or printed that way, it is not
sent: the dashboard has an alert for it, and it is in **Bills** on the till,
where you can print or email it
([Bills](table-service.md#find-a-bill)).

In **Download for accountant (XLSX)** in **Sales & takings**, the correction's own row, not the
original's, shows the money you kept, less its VAT, under **Kept as compensation (EUR)**, that VAT
under **VAT the customer could ask back (EUR)**, or the money you refunded under **Refunded to the
customer (EUR)**.

When a bill uses the payment of a **Booked** or **Seated** booking, and none of the booking's
other payments is still waiting, the booking becomes **Completed** by itself.

## Turn Payments or Spanish workforce rules on or off {#module-state}

As an administrator, choose **Turn off** or **Turn on** in the module's row menu and confirm.
**Waiting for restart** means your choice is saved. Open **Box status → Box** in System and choose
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

**Refund confirmed** means SumUp lists the full amount refunded. For an unconfirmed payment, use its charge date, reference and amount to check it in SumUp before refunding there, so you do not refund the money twice.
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
