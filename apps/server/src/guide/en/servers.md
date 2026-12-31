# Servers

Open the box’s address for the dashboard, or add `/app/` to open the till. Update saved till bookmarks and add your home-screen shortcut again from the new address. Your enrolled browser keeps its device sign-in.

On an Android phone or tablet the page may first say it cannot be found; when Chrome then asks
whether it can reach devices on your local network, allow it. A VPN switched on in the device, such
as Google VPN, can stop it opening `waitron.local`: switch the VPN off on devices that run the till.

## When you open the spare box {#spare}

If you see **This is the venue’s spare box**, open the main box to reach the restaurant screens
and data, with **Open the main box** when the page shows it. The spare takes no sales and offers no dashboard sign-in.

The spare’s page also tells you how the main box looks from the spare. If the main box has stopped
answering, it says for how long and links to the [switch page](servers.md#emergency). If it says the spare
cannot reach the main box, check the network cable of each box: until the spare can reach the
main box, it could not take over if the main box failed.

## Add a spare box {#adding-a-spare}

While a joined spare is switched off, the main box waits at each start until an administrator
[lets it take over without the spare](servers.md#carry-on) or
[removes it](servers.md#remove-a-spare).

Before you start, check two things on the main box:

- It has a backup key, which the spare needs. If it has none, open **More** in **Backups**, then
  **Keys and backup check**, and choose **Change the backup key**.
- The live backup in **Backups** is off. The venue copies its changes to one place at a time,
  and a spare takes that place. To add a spare anyway, open the **Live backup** page and choose **Turn off**; your
  backup location then stops receiving the venue's changes, and in this version it cannot receive them again
  while the spare is there.

You also need a device signed in to the main box with an account that can open **System →
Servers**.

The new box needs the same version of Waitron as the main box, or a newer one.

Connect the new box to the venue's network and switch it on; it needs no internet connection.
Because `waitron.local` reaches the main box, use the new box's own IP address.
Open the link on its screen, such as `http://192.168.1.20/setup/trust`. You do not need to install the new box's certificate: accept
your browser's warning, choose **Join or recover** on the first screen, then **Add a spare box**.
If you choose **Continue to setup** there instead, "Set up this box" says when it finds another
Waitron box running a restaurant on the network and offers **Join it as a spare** first, which opens
the same join page.

Enter the main box's address by its name, `https://waitron.local`, and choose **Join**; its IP
address, such as `https://192.168.1.10`, is refused. The new box shows a six-digit code and a link
to the main box's Servers page.

On the main box, open **System → Servers** (the link opens it) and choose **Check** beside the
request. If both boxes show the same code, choose **Join** on the new box and **Add as spare** on the
main box, in either order. If the codes differ, choose **No**.

If the new box says the main box's list of boxes is full, open **System → Servers** on the main box
and sign in. If a box is already removed, choose **Clear from list** on it. Otherwise, choose
**Remove from venue** on a box you no longer use, then **Clear from list**. Choose **Start again**
on the new box for a new code.

Leave the new box's join page open. The new box then takes its first copy over the venue's network
and restarts as the spare. Its page asks you to print its [QR code](servers.md#switch-label) and
attach it to the box.

If the new box says **The main box removed this box**, open **System → Servers** on the main box
and sign in. If its row still says **Removed**, choose **Clear from list**. On the new box, choose
**Start again** and confirm. After it restarts, open its setup page to ask for a new code.

If the new box says **This box cannot join**, switch it off. On the main box, open **System → Servers**,
choose **Remove from venue** on the new box's row and turn on both statements, then choose
**Clear from list**. [Install Waitron](another-box.md#install) on the new box again, then follow this part from
the start.

On the main box, open **System → Servers** and find the **Main box** and **Spare box** rows. On the spare's row, check its delay in seconds and **Last copy received**.
Keep both boxes switched on. If the copy is more than a minute behind or **The box cannot tell how recent the copy is** stays on screen,
check that the spare is connected to the restaurant's network. **Rebuilding the copy** means you should leave both boxes on while the copy is restored.

A switch first brings this spare's copy up to date. Check the copy offered on the handover page before switching.
The bell and **Box status** warn when sending or applying changes is delayed, or the spare cannot be reached for two minutes.

If the spare offers **Reset this box** after an interrupted join, open it and use the address
shown there to find the matching row on the main box’s **Servers** page. Use **Remove from venue**
and **Clear from list** as directed on the reset page.

## Print a QR code for each box {#switch-label}

A new restaurant's box offers its QR code on its **Setup complete** page, and a spare on its own page:
choose **Print QR code** and attach it to that box. To print one again, open **System → Servers** on the main box, open the box's row menu, choose **Print QR code**, then **Print**. If the main box fails, scan the spare's QR code with any till or phone on the venue's
network to open its [switch page](servers.md#emergency).

## Remove a spare box {#remove-a-spare}

On the main box, open **System → Servers**, open the spare's row menu and choose **Remove from venue**. For a
spare that has finished joining, first switch it off and make sure nobody is restoring the venue from a backup or switching it to another box, then turn on both statements. Once it is removed, the main box stops waiting for it at
each start, and you can save your backup location or add another spare. To use that machine again, reset
it from a terminal and add it as a new spare. The old main box this one took over from is wiped
from its row ([read more](servers.md#old-box-returns)).

If the list fails to reload after **Remove from venue** or **Clear from list**, choose **Try again** to see the current list before you make another change.

## Start in safe mode {#safe-mode}

If the main box keeps failing to start, open its secure address. If you see **Start in safe mode**,
choose it, enter an administrator’s email and password or the master key and confirm.

You can still take orders, send them to the kitchen, print and take cash. To take cards, use a
separate card machine. Bookings stay saved but hidden. Online orders and Waitron Cloud services,
including Cloud backups and emails, are off.

When the Dashboard says **Off in safe mode**, leave your settings as they are. You can still send email through your own mail server.

While Bookings is off, you can’t deduct a booking deposit from the bill. You can refund it afterwards in **Bookings**.
If your only backups are in Waitron Cloud, new versions won’t install automatically while Cloud is off.

Safe mode stays on across restarts. When you can pause service, select **Choose what to turn on** in the Dashboard. Sign in as an administrator if asked. Turn on one or more parts. Online orders also turn on Waitron Cloud.

Choose **Turn on and restart**. No till can sell while Waitron restarts. If the start fails, Waitron tries again with the previous settings. The banner tells you what’s still off. Safe mode ends when nothing is left to turn on.

## Reset a Demo or Preparation box {#reset-this-box}

Open the **Servers** page at the box’s own address and choose **Reset this box** from the menu on the **This box** row. You need **Manage boxes**. If a spare is still part of the venue, follow [Remove a spare box](servers.md#remove-a-spare).

If your standalone box fails to start and the recovery page offers **Reset this box**, you can choose it there without signing in.

On a Preparation box, download a [configuration export](backups.md#configuration-export) first if you want to reuse your setup. Reset erases the venue’s data, local backups and the Waitron Cloud connection. Keep the export somewhere you can reach after the reset.

To open the real restaurant with the setup you practised with, follow [Going live](going-live.md).

Type the word shown, choose **Reset this box** and sign in again if asked. The box keeps its certificate. Wait for Setup to open, then choose how you want to set up the box.

## Start here when the main box has failed {#emergency}

If you have no spare and the box won’t start, open its HTTPS address on another device. If you see **Save a backup**, choose it and enter your master key. Keep the page open and check the file in Downloads. Before you restore it with the master key, shut down the old box and leave it off. The file won’t include any later sales. If the page warns that another box cannot start from this copy, use an older backup instead.

Use a spare that has finished joining this venue. Switch off the old main box and keep it off,
because two running main boxes could take payments and file separately. A switch cannot
be undone.

If your POS device turns red, keep it open. When the main box answers again, you can
carry on with your basket. If the spare is answering, choose **Switch to the spare box**.
Sign in on the spare with **Manage boxes** to take over. Once the main box has been silent for about half a minute, a
till, phone or dashboard that reloads the venue’s usual address also lands on this page. A main
box that restarts for longer than about 20 seconds, during an update for example, brings a
reloading device here too; if you did not mean to switch, do not switch, and reload the
page once the main box is back. From any other device,
open the spare’s HTTPS address with `/handover/emergency` at the end, for example
`https://spare.example/handover/emergency`, or scan the spare's [QR code](servers.md#switch-label).

The page first checks whether the main box answers your device. If it does, the page says **The
main box is answering**: choose **Go back to Point of Sale** (**Go back** when you did not come from a
till) and carry on. If you still need to move the venue, select the heading **I still need to move the venue
to this box** for the link to the main box's Servers page and [hand over](servers.md#hand-over)
from there; if the main box is broken, switch it off and choose **Check again**.

If the main box is silent, the page says what switching does and, when the spare knows, for how
long. Check that the main box is plugged in and its network cable is connected; if it starts
working again, keep using it. Until you choose **Switch to this box**, **Go back to Point of Sale** (**Go back** when you did
not come from a till) leaves without switching.

Choose **Start switching**, enter an administrator’s email and choose **Continue**, or pick a
saved passkey offered in the email field. If you typed the email, choose **Use your passkey**, or enter your password
and current authenticator code, if set up, and choose **Sign in with password**. Type the password
carefully: a wrong one restarts the spare, which then brings its copy up to date before you can try
again.

**Preparing the venue** applies the changes the spare already received from the main box, then
checks the copy. The spare may restart; keep the page open. If that takes more than a minute or
cannot be done, **Use the copy this spare holds** offers the copy already on it, usually the one
from when it joined, with nothing newer. When the copy is checked, read **Latest sale or order in
this copy** in the venue’s time zone. Anything newer may be missing. Then choose **Proceed**.

If automatic preparation fails, you can use an encrypted backup. On **Preparing the venue**,
choose **Use a backup file instead**. Plug the USB stick or drive with the backup into the spare,
choose **Look again**, choose the file in **Backup file** and select **Use this backup**. If the
spare's own key does not open it, the page says "This backup needs the master key dated …": type
that master key or choose its recovery pack, then select **Use this backup** again, or choose
**Choose another file**. Keep this page open while the spare restarts, then check
**Selected backup** and its latest sale or order before you choose **Proceed**. Choose a backup made
after this spare joined its current main box.

If the page says "This box's disk is full", or that the box cannot copy or open the backup within
its size and free-space limits, free disk space on the spare before choosing the backup again.

On **Ready to switch**, tick all three statements and say why you are switching. Choose **Switch to this box**. **Switching to this box** then checks this box's time and starts the
venue by itself; keep the page open while this box restarts. Only if this box cannot check its time
over the internet does it show **Check the time** with this box's time and this device's. If both
are right, choose **Confirm the time**. If only this device's is right, choose **Your device is
correct**; otherwise correct this device's time and choose **Check again**. You enter your password and code once; if the code expires, enter its
current replacement when asked and try the step again. With a passkey, the page asks for it when
you choose a step and the spare needs it, usually once, and again only if the page waits 15 minutes for you to choose a step; if instead it
says your passkey sign-in needs checking again, choose the step again (after **Switch to this
box**, choose **Try again**, or use your password). Your reason and statements
stay in place.

If the copy changes before you switch, the page goes back to **Preparing the venue**: check its
latest sale or order, choose **Proceed** and tick the three statements again. If the copy fails its
check when you choose **Switch to this box**, the page goes back there too: choose **Try again** or
**Use a backup file instead**.

Once you have chosen **Switch to this box**, reloading or
opening the address on another device finds the switch; sign in and choose **Try again**. An unfinished controlled handover offers its own progress page. If the copy cannot be verified
against the saved switch, stop and keep both boxes’ data intact.

When the venue has started, **This box now runs the venue** says not to reset the old main box: it
may hold data this box does not have. When it is switched on again, it sends its invoice records
and working hours here by itself and stands down. Afterwards, choose [**Wipe and remove**](servers.md#old-box-returns) for it on this
box's Servers page in the dashboard. On the till, a bill that was open in the copy
asks [**Has this table paid?**](table-service.md#copied-bill) before staff take payment for it.

If emergency hosting is available for your venue, the red screen also offers **Start the venue in the cloud**, even without a spare. The option is visible on the sign-in screen and to all staff. [Check what you need](servers.md#cloud-emergency) before opening it.

## Keep the failed box’s data {#old-box-returns}

Use the new main box after it starts. Keep the failed box and its data for the return flow.
Invoice records with their recorded payment facts, and working hours, can return to the new main
box; this does not replay orders, stock changes, printing or drawer openings. Do not wipe the old box while you
still need its data.

Switch the old box on and keep it connected: it returns its invoice records and working hours by
itself. It also sends invoice records of earlier main boxes that the new main box does not have
yet. Until its own records arrive, its row in **System → Servers** on the new main box says
**Waiting for the old main box to return its invoice records and working hours**, and the venue
cannot be handed over again or that box removed. The old box's own page can keep saying it is
sending after that row stops waiting; leave it switched on.

The sales and payments it returns count in **Sales & takings** on the day they arrive, because the totals
of a day no longer change once its report is written. If the old box sold €123.45 on the 23rd and returns it on the
24th, the report for the 24th includes that €123.45 and says so under the money received and under
**Gross total**. The cash shown for the 24th then includes money that went into a drawer, or to the
bank, on the 23rd, so do not expect to find it in the drawer on the 24th. Each invoice keeps its own
date, and the VAT return counts it in the period when it was issued.

A person added on the old box after the copy comes back disabled, with their hours but no email
address: add their first and last names and email address with **Edit…**, then
[re-enable their account](staff.md#account-access) rather than adding them again. If you already
added them again, leave the returned account disabled: Waitron refuses to re-enable it while
another account has the same name. The working-time export lists both accounts' hours under that
name.

If someone clocked in or out on both boxes around the switch, check that person's hours for that
day and fix them ([how](staff.md#hours)).

If the old box will never come back with its data, choose **Will not return** in its row menu.

While its invoice records and working hours are still awaited, or after **Will not return**, its row menu also offers
**Wipe and remove**. Its dialog warns that the old box has not returned all its invoice records and
working hours: before it wipes itself it tries once more to send them, then its databases are set aside on it
instead of deleted, and are no longer used. Tick that you have downloaded its data, or that you
accept this, before you confirm. The dialog's **Download the old main box's data** button, below,
works here too.

Once its invoice records and working hours are back, **Wipe and remove** needs no tick. The dialog says the old
main box may hold data that this box does not have and gives the old box's address when its row
has one: open it and [download that data](servers.md#handed-over) before you confirm, because once
the wipe starts it can no longer be downloaded. Or choose **Download the old main box's data**
under that line: this box fetches the old box's data from it. If this box cannot reach it, use
the old box's own page. A **CAUTION** line in the dialog means the recovered
records exist only on this box until a backup is made. Once you confirm, the row says
**Wipe asked**. The old main box wipes itself and leaves the list the next time it is on and can
reach this box, then restarts on setup's first page:
[re-add it as a spare](servers.md#adding-a-spare) from there, comparing the code it shows with the
one on this box. If it was already wiped by hand, choose **Remove from venue**. If this main box is
itself replaced before the old one has wiped itself, the old one never receives the wipe: choose
**Remove from venue** on the new main box and wipe it from a terminal.

**Remove from venue** and **Clear from list** do not cancel a wipe you already requested. Once you remove the old box, the main box no longer accepts records from it, even on the last attempt before a wipe. If the removed box missed confirmation that its records arrived and the wipe required that confirmation, reset it from a terminal. If a **Removed** row remains, choose **Clear from list**.

If you have not requested a wipe, you can remove the old main box without wiping it. Choose **Remove from venue** in its row menu.

Whether or not you requested a wipe, if the old box has not returned its invoice records and working hours, tick that it has been wiped or will never be switched on again. If
it does come back, wipe it from a terminal, and never choose **Take over as the main box** on it.

## Hand over to a spare box {#hand-over}

Use this flow only with a spare that has finished joining the venue.

On the main box, open **System → Servers**. Open the spare’s row menu and choose **Hand over the
venue**. Read the explanation. Choose **Stop** to keep the venue on this box, or **Hand over the
venue** to stop sales here and move the final copy. If asked, [confirm your sign-in](staff.md#account-access).
A recent confirmation is reused; a recovery-code confirmation must be replaced with your current
authenticator code. You need an account with a password, and that password and your current
authenticator code, if set up, ready to sign in on the spare. A passkey cannot complete that step.

If the spare reports too little disk space when you hand over, choose **Stop**, make room on the spare and
hand over again. The main box keeps selling. If an encryption key is missing or different, choose
**Stop** and join the spare again before handing over.

Before sales stop, this box checks its venue data. If the check refuses the handover, choose **Stop**
and keep selling here. Keep this box and its data. You can try the handover again later. If it still
refuses, keep the venue on this box. For an urgent switch, follow the [emergency procedure](servers.md#emergency) with a working backup.

Keep both boxes connected. The handover page opens on the spare and follows the transfer. Once the
copy is ready, enter the same administrator account and choose **Continue to clock check**. Tick
**These details are correct.** and choose **Proceed**. Wait while the page compares the clocks. If
the spare cannot check its time over the internet, the page first shows the spare's time and this
device's: check that both are right (both are shown in the venue's time zone), then choose **Confirm the time**. If the clocks differ, the page asks which time is correct: **This device** sets the spare's time from
the device you are using and the page carries on; after **The box** or **Both times are wrong**,
correct this device's time and reconnect. Choose **Continue** to start the venue on the spare.
An authenticator code lasts under a minute. If yours runs out before the page uses it, the page asks
you to check your password and code: enter a fresh code and choose **Try again** to carry on.
Before **Proceed**, **Edit these details** goes back to the sign-in.
If the page says this box is restarting, keep it open until **Continue to this box** appears.
Payments already recorded remain in the transferred copy.

If an answer is lost on the Servers page, keep the dialog open and choose **Check handover progress**.
On the spare’s handover page, you can reload to read progress. Do not start another handover.
A waiting message describes the last attempt; keep both boxes connected while they try again.
If the copy check keeps failing, read [how to switch to a spare](servers.md#emergency).

## After the handover {#after-hand-over}

Use the new box’s address. If the old box’s page offers **Progress**, follow it to resume the
handover on the spare. Keep the old box and its data, switched on and connected: it returns its
invoice records and working hours to the new box by itself, and until they arrive the venue cannot be handed over
again ([read more](servers.md#old-box-returns)).

On a till, keep the screen open; it follows the main box once that box is taking sales.

## When a box no longer runs the venue {#handed-over}

If you open a box's address, or its till or dashboard, and see a page titled **This box no longer
runs the venue**, that box has stepped down. It takes no sales and sends nothing to the tax agency.
Use **Open the dashboard on the new main box.**, when the page shows it, to go to the box that runs
the venue.

While something needs you, the page also shows a line that says what to do. While a
[handover](servers.md#hand-over) is unfinished it can also offer **Progress**: use it to finish the
handover on the spare.

Keep this box running while it returns its invoice records and working hours to the main box. Filing with the tax
agency continues on the main box.

Before the main box wipes this box, download its data under **Download this box's data**. Enter the
email and password of an administrator, or of an account with **Manage boxes**, as they were when
this box last ran the venue, and the authenticator code if the account uses one, then choose
**Download**. Or choose **Sign in with a passkey** and use a passkey that account had then; the file
then downloads straight away. Google sign-in does not work here. The file's **Invoices** tab lists the invoice
records; its first line says whether they are only those the main box did not have or every one this
box holds. After an [emergency switch](servers.md#emergency), the file also has **Orders**,
**Payments and cash**, **Working hours** and **Activity** tabs. Each tab's first line says what it
lists, normally from shortly before the last sale or order in the copy
the new main box started from.

When someone chooses **Wipe and remove** on the main box, this box wipes itself. The
page then says so, and the box restarts shortly on setup's first page, ready to [join again as a
spare](servers.md#adding-a-spare). The wipe removes this box's venue data, including sale lines
and local backups, which this return does not carry; keep the old box's data if you need them. If Wipe and remove
was chosen before its invoice records and working hours were all back, or the main box lacks invoice records or working
hours this box holds, it sets its databases aside instead of deleting them.

If the return stops because an invoice record clashes with one on the main box, continue using
the main box and keep the old box's data if you still need it. The return is not confirmed.
Once you have downloaded this box's data, you can still choose **Wipe and remove** on the main box:
this box then sets its databases aside instead of deleting them, including the records it could
not return.

If the page says the main box could not store some of this box's working hours, its invoice
records are back. Download this box's data before anyone chooses **Wipe and remove** on the main
box: after an emergency switch, the file's **Working hours** tab lists this box's hours, from the
time its first line gives when it gives one. Restarting this box does not help. The wipe then sets
this box's databases aside instead of deleting them, so any earlier hours are kept there too.

After an emergency switch, the new box keeps its figures when the two boxes disagree about a payment on the same invoice and the return can finish. Open **Payment differences** in **Handover intervals** to compare the two entries or download the spreadsheet. If the old box was still refunding part of that payment, the amounts are in **Alerts** instead. If both boxes asked to open a drawer for the same cash refund, the report shows both entries but the refund counts once.

The alert **Money not recorded on this box** lists what the old box took or refunded. If a receipt was issued, check the receipt and refunds. Count only what the guest paid towards the bill, excluding tips. Don’t record or charge that amount again, even if this box still shows it as due. If a payment has no receipt and its order is open on this box, record it in **Pay** with **Cash** or **Other card machine**, without charging the guest again. Enter any tip as a tip. If the old box also refunded part of that payment, record only what is left. The refunds the list says were made need nothing more. Don’t choose **Refund** for them, because the guest would get the money twice. If this box already had the payment, its bill still counts the refunded money as paid. The next night’s payment check corrects this if the payment has no receipt and the refund was made through SumUp. If you can open **Orders** and an order has no button, it is not on this box.

If the list says **It is not known whether it went through**, look for that payment or refund in your card provider’s account, by its time and amount. If the payment was taken, treat it like the others in the list. If it was not, the guest has not paid that amount. If the refund was made, don’t make it again. If it was not, the guest has not had that money back.

After a confirmed wipe, the comparison keeps only the report fields, without provider references or the original data signed by the old box. If the main box cannot confirm the return, you can download the stopped box’s data there. The automatic return has stopped.

If the page reports a clock difference, check the clocks on both boxes and keep both running
while the return retries. Do not wipe the old box.

The page uses the language your browser prefers among English, Spanish, Catalan and Valencian, with English as the fallback.

## Check handover intervals {#reconciliation}

After an emergency switch, open **Handover intervals** under **System**, to check the period
whose activity may be missing. You need permission to view reports. The list shows the previous
and new main boxes, the latest sale or order time in the copy, the declaration and activation times, and
the reason entered at takeover. All times use the venue's time zone. **Unknown** means the copy
held no dated sale or order; it does not mean that no money is missing.

Sales, cash-up, category reports and VAT show a handover warning with a link to this list. Check
the handover dates before deciding whether the figures cover the period you need. Use **Refresh
handover status** to check again. The warning stays after an inventory is received.

Use **Refresh intervals** to check the inventory receipt. **Inventory receipt confirmed** means
the new box accounted for all batches in an inventory advertised by the old box. It does not
confirm missing activity or amounts, or reconstruct cash-ups. An unconfirmed receipt needs a
complete return; if the old box already stopped sending, restart it while it remains restricted
to resend. If the old box's page says the main box could not store some of its working hours,
restarting does not help: download its data instead ([how](servers.md#handed-over)).

Below the intervals, **Returned invoices** shows each newly received invoice with its source
box, generating installation, original issue date and recorded amounts. Invoice rows show a
readable kind beside their original type code. Corrections and cancelled invoices appear separately.
**Not recorded** means that amount is absent from the record. Use the search box to find returned invoices, sort by **First received**, and use the page buttons to
read more; **Refresh invoices** returns to the first page.

Tracking starts with this feature. Invoices already held in a copy are not added, so an empty
list is not a complete history of earlier returns. To find a bill invoiced on both boxes, use
**Bills from before a switch or restore** below.

**Bills from before a switch or restore** lists every bill that was open or printed in the copy
this box started from, and how it ended. **Not answered yet** means the till still asks
[**Has this table paid?**](table-service.md#copied-bill) for it: answer it on its table or at the Counter.
**Two invoices** means the old box was paid for the bill and this box also issued an invoice for
it. If the guests paid on both boxes, refund this box's payment
([how](table-service.md#give-money-back)). If you can export reports, **Download spreadsheet**
saves the same list for your accountant.

Answer for [online orders for collection](table-service.md#copied-collection) in **Bills**.

The report notice also tells you when returned invoices are recorded, independently of the dates
you select. Follow the notice’s **Check handover intervals** link; **Returned invoices** is below
the intervals. Check the invoices’ original issue dates. Use the figures displayed in each report;
do not add the list’s amounts to report totals.

## This box cannot reach the spare box {#waiting}

If the main box cannot reach the spare box at startup, it waits because the spare may have taken over. While it waits, it takes no sales and sends nothing to the tax agency.

If **The other box answered** shows an address and a download without a takeover form, this box cannot confirm which box is in charge. You can save its data, but it cannot take over while the other box answers.

If you see **Another main box is still live**, compare the time of the last sale on this box with the sales on your tills. To use this box, switch the other one off or unplug it from the network. If this box previously replaced the other one, it starts taking sales automatically once the other box stops answering. Otherwise, the takeover form appears.

## Checking the main box {#waiting-for-bucket}

After a power cut or crash, the main box can show **Checking the main box** for up to a minute. It asks your backup location whether another box has replaced it. In a real restaurant, the box also asks Waitron Cloud if it is connected. If either shows that it has been replaced, the box stays stopped and says so. If one of them gives no usable answer, the box starts after that minute and emails managers. If you have moved service, use the new box and leave the old one switched off.

## Take over as the main box {#carry-on}

If you know the other box is switched off, you can let this box take over. Open the box
at its `https://` address, sign in as an administrator under **Take over as the main box**, and
tick both statements. This box keeps checking the other box. If it learns that the other box has taken over, it stops taking sales. If the other box is a spare you no longer need, [remove it](servers.md#remove-a-spare)
once this box is running, so it stops waiting for that spare at each start.

Before you wipe the box you won’t use, download its data to keep a copy of its sales. Leave it switched off until you wipe it.

If the other box answers, this box stays stopped. If the replacement fails after an [emergency switch](servers.md#emergency), switch it off and reopen the old box’s page. You can try to take over again when the form appears. A completed planned handover is final.

Below the form, the page also offers **Download this box's data**, the same download as on
[a box that no longer runs the venue](servers.md#handed-over).

If the backup confirms that another box has taken over, this box cannot take over.
If the other box is running, choose **Open the other box**. If it has failed and is switched off, choose **Recover from backup** when offered. Sign in again and have your master key ready. If the backup confirms the switch after this box takes over, this box stops taking sales.
Use the new main box. Older boxes may share an address: check which box you opened.

Keep this box running with its data while it returns records. A reset from a terminal remains
possible, but it deletes this box's venue data even if the return has stopped or is unfinished.

After a box becomes the main box, open the **Scheduled backup** page in **Backups** and check that each backup folder is on this box.

## Connect to Waitron Cloud during setup {#setup-cloud-sign-in}

Open setup at the box's own address, usually `https://waitron.local`, not at its IP address. Choose **Prepare your restaurant**
and enter the administrator’s details. If setup then offers **Sign in to Waitron Cloud**, choose it
and sign in or create an account. Setup resumes at the venue form in the same tab. The box connects
the venue to Cloud after you save it and the box restarts. Setup’s last page
says whether the box connected; you can also check **System → Cloud services**.

The venue form names the Waitron Cloud account you signed in with. If it is the wrong one, choose
**Use another account** and sign in again. Setup keeps the administrator’s details.

Until you save the venue, you can start the sign-in again if it expires or you move to another
device. On another device, open setup at the same address and enter the administrator’s details
again. Starting again ends the earlier sign-in.

If your test Cloud account has one Spanish business with no tax number or venues, type the name in
**Venue name** or the street and number in **Address line 1**. Choose a suggestion, then check the
address and fill in any missing fields. If the business uses a separate registered address, turn off
**Same as the venue's address** and type into its **Address line 1** as well. Waitron may send what
you type in these search fields to Google Maps for suggestions. You can also enter the addresses
by hand.

Once you are signed in, you can leave the mail server blank in the email step, and
[Cloud sends your emails](email.md#set-up). Otherwise, enter your mail server. If you cannot finish signing in,
choose **Skip** and connect later from **Cloud services**. If you skip or import a configuration,
fill in the addresses by hand and enter your mail server.

If your Cloud session expires or you sign out before the venue is registered, finish saving the
venue. Then go to **System → Cloud services**, choose **Sign in to Waitron Cloud** and use the
same Cloud account to finish registering the venue.

## Turn remote staff access on or off {#remote-access}

To open the Dashboard from outside, sign in as an administrator on the main box. In **System → Cloud services**, turn on **Remote access**, then **Dashboard outside the restaurant**. Check whether the box can email sign-in codes and choose **Turn on**. Open the address under the switch to sign in.

Turning off **Dashboard outside the restaurant** ends outside sessions but leaves the online menu available. Turning off **Remote access** turns off both. When you turn remote access back on, turn the Dashboard on separately.

On a Preparation box, open **System → Cloud services** and choose **Sign in to
Waitron Cloud**. Sign in with your existing Cloud account. The same browser tab returns to the
box to connect your venue. Keep that tab open. If the connection stops, choose **Sign in to
Waitron Cloud** again in the same tab. If you closed it and Waitron says the previous request is
still active, wait for that request to expire before trying again.

If Waitron asks you to check the connection details, open **Venue settings**. Review the saved name and address under **Venue**, and the tax details under **Business**, then try again.

Start the venue’s free trial in **Billing** to use remote access. **Cloud services** shows when remote access needs the trial. After
starting it, choose **Refresh status** to check the connection again.

If asked when you turn remote access on, [confirm your sign-in](staff.md#account-access).
Turning it off needs no new sign-in confirmation.

If **Cloud services** says an imported menu is unpublished, choose **Review and publish**, then
**Publish now**, and connect again. If a version is scheduled, cancel it first under
**Scheduled versions**. After the switch to live sales, the menu's printed address opens the version
you published. If links and printed QR codes for an imported menu will stop
working because you deleted it or changed its address, **Cloud services** warns you before you
connect, and names the menu after the switch. To use its printed address again, enter it in
**Customer menu** on a published menu, switch on **Online** and save. If the reply to the switch is lost,
choose **Check connection**.

After you restore a backup, [connect the box to Cloud](backup-recovery.md#after-recovery), even if the backup was made while the venue was connected.

If someone stops Cloud access on the box or removes the venue in Waitron Cloud, **Cloud services** says access has ended. If it says **This restaurant now sells on another box**, [switch off the Preparation box](going-live.md#switch-off). If another box has replaced this one, the page says so, and **Connect again** asks first, because the other box loses its Cloud access once this box is connected. When **Connect again** appears on the main box, it asks Waitron Cloud for the same venue. Choose **Open Cloud** and ask the Cloud owner to approve the request there. Back on the box, choose **Check connection**, then **Connect this venue**. If the page then says that the venue belongs to a different business from the one chosen, the Cloud owner can open the same request again and choose the right business. **Connect again** adds the venue to Waitron Cloud as a new venue instead, and QR codes already printed will not open its menu. If the code has expired, choose **Start again** first. If remote access is off, turn on **Remote access**. On a Demo or Preparation box, **Connect again** adds the venue to Waitron Cloud as a new venue instead. If **Sign in to Waitron Cloud** then appears, choose it to finish.

If **Cloud services** says **Cloud demo expired**, you can still use the Demo on the box.

If Cloud says another box took over and this box could not confirm it, check which box is serving before reconnecting.

Keep **Remote access** on if guests use your online menu. Turning it off stops orders through
the menu and the printed QR codes no longer open it. If you opened the Dashboard from outside, it will close here too. Keep the box’s local address handy.

On the main box, open **System → Cloud services**, switch off **Remote access** and confirm
with **Turn off**. Choose **Cancel** to keep it on. Your other Cloud services stay connected.

The **Remote access** switch shows your saved choice. If a change fails, check the saved choice and choose **Refresh status** to retry the connection. **More → Stop Cloud access** is the separate stop for all Cloud services.

If the box finds for five minutes that customers may be unable to open your online menu, the bell warns you and **Go to Cloud services** opens this page.

## Send automatic error reports {#error-reports}

Automatic error reports are on by default, except in Demo. You can turn them off on **Review and
provision** during setup or in **System → Cloud services**. When you first connect
to Cloud, the box can send earlier errors too. If you turn reporting off before
connecting, it sends none. Restoring a backup brings back the choice saved in that backup.
In **Cloud services**, open **More** if the box is connected. Choose **What is sent** beside **Automatic error reports** to see
what the box shares and, when available, an example report.
The example's `logs` list is always empty:
automatic error reports carry no log lines.

Once the box is connected to Waitron Cloud, it sends error codes, their
sources, the Waitron version, times and incident counts under this box’s Cloud
registration. If the same open incident repeats, it counts once. The box holds
reports while it cannot reach Cloud. Choose **Turn off** to discard
the reports still waiting to be sent.

The box also reports when Waitron does not start. This report holds the same details and, for an
unknown error, can also hold the name of the Waitron function where it stopped. The same switch
turns it off.

## Approve Cloud owner recovery {#cloud-owner-recovery}

If you are recovering a Cloud owner account, verify your email on Cloud’s recovery page first.
At the venue, open **System → Cloud services** on the paired main box and choose **More → Recover a Cloud owner account**.
A box administrator must be signed in; use **Sign in as administrator** if asked.

Check the email and account. **Approve recovery** lets you finish on the same
recovery page in Cloud and set up sign-in again. **Refuse recovery** ends that request permanently.
**Cancel** sends no decision. After approval is recorded, return to the same Cloud recovery page to finish.

## Check emergency start in Cloud {#cloud-emergency}

Open **System → Cloud services** on the main box and select **Emergency start in Cloud**.
The window says whether Cloud reports that emergency start is available, shows the venue's
**Cloud address** and when the details were last checked. If Cloud does not offer emergency start,
the row is not shown.

If emergency start is switched off, your Connected plan is inactive or a payment method is
missing, choose **More → Open Cloud account** to put it right. **Cloud cannot start this venue yet** means the
hosting path is not available for this venue. Earlier details are labelled as such. The daily
price is an estimate excluding VAT.

With permission to manage the box, the window also lists the authorised users, and the users who
still need to set up two-factor authorisation in their profile. The window does not start the venue.

If the main box stops answering, keep the till open. When the red screen offers **Start the venue in the cloud**, choose it to see a QR code for the Cloud address. Scan it with your phone, or choose **Open here** to leave the till and open it in this browser. **Close** returns to the till.

Have the master key (in the recovery pack), your Waitron password and an authenticator or recovery code ready. Passkeys do not work there. The option stays hidden until Cloud has made emergency hosting available for your venue.

When emergency start in Cloud is available, the recovery pack's first page also carries a QR code for the Cloud address, with the address printed under it. Keep the pack locked away off the box. If **Backups** says a pack has no Waitron Cloud QR code, [print a new pack](backups.md#recovery-pack) before you need it. **Print the recovery pack** in this window opens **Backups**.

On the locked copy, sign in with your Waitron email, password and authenticator code, or choose **Use a recovery code**. After signing in, check your name, the copy’s stop time and when Cloud last heard from the old box. If Cloud status is unavailable, choose **Try again**. This page does not yet offer the declaration or start the venue.
