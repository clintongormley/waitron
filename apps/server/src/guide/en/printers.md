# Printers

When a printer stops, open **Printers** and choose **Show only these** to see the printers that
need attention. On a phone, you can read the status and the kinds of printing each printer does in
its row. In the wide table, **Prints** lists the till profiles and prep stations that use the printer,
and **Dashboard receipts** or **Dashboard invoices** when it is a [venue printer](printers.md#venue-printers).
**Department receipts** names the departments whose receipts it prints.
**Reached through** names the print agent when one applies.

## Add a printer {#add-printer}

In **Printers**, choose **Add a printer** beside the page title. Waitron searches for
network, USB and Bluetooth printers. Choose **Add** beside a printer and name it. Under
**What will it print?**, choose which device profiles use it for receipts and payment slips
or which prep stations use it for kitchen tickets. For an office printer, choose the profiles
that use it for full invoices. You can also leave the choices unticked. Choose **Add printer**.
If you added a new receipt printer, calibration opens next.

If you add an A4 printer through the main box and want to move it to another agent, close and
reopen **Add a printer**. Choose **Use this agent** beside the agent that can reach it.

A Bluetooth printer must be in pairing mode first. Choose **Pair and add** beside it, enter its
PIN and choose **Pair and add** again. When the setup window opens, choose what it prints and add the printer.

If a network printer is not found, select the **Add one by its network address** heading, type its IP address and choose
**Connect**. When Waitron finds it, choose **Add** if offered or **Close** to leave the search.

To remove a receipt or station printer, choose **Delete** in its row menu or details. The
confirmation shows where the printer will be removed and any pending print jobs that will stop.
To use it again, choose **Add a printer**, then **Add** beside it. A recognised printer keeps its name and calibration, so you
do not need to name or calibrate it again. Choose what it prints before you add it again.

**Delete** also asks each box that reports the Bluetooth printer paired to unpair it. Put the
printer in pairing mode and choose **Pair and add** to bring it back. If Waitron says a box
may still be paired, make sure the box is on and wait for any Bluetooth request to finish. Then add the printer and choose **Delete** again.

To print station tickets, choose the printer on each station in **Prep stations**. A printer
chosen on every station prints the whole send, for the pass. To add a printer to all stations at
once, choose **Put on every station** in its row menu. **Add a station** starts with the printers
every station already uses ticked: keep the pass printer, and untick any the new station should
not use.

## Calibrate a receipt printer {#calibrate}

Calibration has three steps. It opens after you add a new receipt printer, and **Calibrate printer**
on the printer's details runs it again.

- Enter **Paper width** and **Print resolution** if you know them. To measure instead, open
  **Not sure? Measure it with a test print**, then choose **Print width test**. Choose the last
  number you can see in full on the ruler and measure the QR code’s black square without its white
  border. Waitron fills in the paper width and print resolution.
- Choose **Print sample receipt**. Check that the text fits and is easy to read. If it does not,
  choose **No, go back and measure the paper** to reopen the measurement.
- Answer **Is it portable?**. If it is, choose which documents it prints when someone picks it up.
  For a fixed printer, say whether a cash drawer is plugged in. If it is, choose **Test open drawer**
  and report what happened. If it stayed closed, check the cable socket and the lock. You can still
  choose **Save**.

If a calibration test fails, its reason appears above the buttons at the bottom of the window.

## Printer details {#printer-details}

Choose a printer’s row in **Printers** or its name in the wide **Print queue** table to open its
details. Ctrl-click either link (Cmd-click on a Mac) to open the details in another tab.
Ctrl-click **Edit…** in the row menu or **Edit** in the details window (Cmd-click on a Mac) to open the editor in another tab.
For a receipt printer, you can also Ctrl-click **Calibrate printer** in the details window.

The status at the top tells you when the last job was sent and names a reported failure. If jobs are
waiting, choose the waiting count to open the **Print queue** for this printer. Under **Prints**,
look for the type of printout you need. Open a linked profile, department or station to check its
assignment. Under **Connection**, check **Connected by** for the receipt printer's
saved address or identifier.

If a network printer can't be reached, check that it is switched on and its network cable is in.
If a USB or Bluetooth printer can't be reached, check its connection to the agent that reaches it.
If the line under the status says **The print agent isn’t answering**, open **Print agents** to see
where the agent runs. Check that that device is switched on and connected to the network.

For a receipt printer, choose **Edit** to change its name, paper width, print resolution,
cash drawer or portability. For a network printer, you can also change the address and type the port number.
Turn on **Is it portable?** to choose what it prints when someone picks it up.
Choose **Calibrate printer** if you need to measure the paper or test the drawer. In a receipt
printer's row menu, **Print test page** prints a sample receipt with the venue's header but a
made-up business name and tax number, in the venue's receipt language, marked as a test and not
an invoice. For an A4 printer, use **Edit** to rename it or **Print test page** to check it.
If the request fails, its reason appears above the buttons in the printer’s details.
To remove it, choose **Delete** in its row menu. Check where the printer will be removed and
whether any pending A4 invoice jobs will stop. To use it again, choose **Add a printer**, then **Add** beside it and **Add** again. It keeps its saved
name and settings. Assign its devices and device profiles again.

In **Devices**, click the device's row to edit it.
Choose **Inherit** to follow the profile's equipment, or choose a named item to set it on this
device. On a phone, the device row lists the printers it uses. In the wide table, a blank equipment
cell for a supported role means the device follows the profile.

Waitron alerts you when a device's battery is low. If the battery percentage in **Devices** is
grey or missing, check its charge on the device itself.

In the wide **Devices** table, check **Invoice printer** to see the choice set on a device. **· A4** or
**· Letter** after the printer's name gives an office printer's page size.

If a Bluetooth printer still appears in Waitron but lost its pairing, put it in pairing mode.
Open **Add a printer** and choose **Pair** beside it, or use **Pair again** if its details offer it.

If **Delete** warns that the drawer has a balance or a pending count, follow the instructions under
**Close first**. On the named till, choose **Close the drawer** and leave zero cash. If no till is listed,
assign the drawer in **Devices** first. If the printer’s cash drawer setting is off, open **Edit**.
If **Is it portable?** is on, switch it off. Turn on **Is a cash drawer plugged into it?**.
**Delete anyway** keeps the balance and any pending count if you later add a printer at the same
address and Waitron restores its registration.

If **Portable printer** is on, choose **QR label…** in the printer's row menu and stick the label on
it. Staff scan it to pick the printer up. In Chrome on an Android phone, **NFC sticker…** writes a
sticker they tap instead.

If the list of printers fails to load, choose **Try again**. You can still print the label from this computer.

## After importing a configuration {#after-import}

USB, Bluetooth and network printers stay switched on or off as they were. Some still need you:

- **USB printers:** if this is a different box, plug them into it.
- **Bluetooth printers:** if this is a different box, put each printer that was paired with the old one in pairing mode, because the pairing stays there. Open **Add a printer**, choose **Pair** beside it, enter its PIN and choose **Pair** again.
- **Print agents on other devices:** if you have any, [pair them](printers.md#print-agents) again.
- **Office (A4) printers:** add them again with **Add a printer**.
- **Venue and department printers:** if you had chosen the demo printer for any of them, [choose another](printers.md#venue-printers).

## Venue printers {#venue-printers}

At the top of the **Printers** tab, **Venue printers** sets where the dashboard prints the
correction of a booking's payment, or of a guest's payment with its own receipt or invoice: a
receipt on the **Receipt printer**, a full invoice on the **Invoice printer**. **Record a payment…**
starts on the same printers, and staff can choose another there ([Record a booking's
payment](modules.md#booking-payment-record)). The invoice printer can be a receipt or an A4 printer.
Choose a printer in each, or **None** to print nothing there, and choose **Save**. You need **Manage
devices and printers**. Deleting a venue printer clears that choice.

A department can have its own receipt printer. In **Departments**, open the department, choose
its **Receipts** tab and set **Receipt printer**. A department without one uses the venue's.
Waitron prints a department's receipts there when it issues a bill at day end, or when you choose
**Close without paying** or **Count as paid** on a device that cannot print receipts. **Defer payment** does not use this printer.

For online collections, the counter department’s receipt printer prints a slip for the bag when
the order goes to the kitchen.
If guests can choose between counters, check the department on the slip too.
If neither the department nor the venue has a receipt printer selected,
Waitron uses the counter tills’ receipt printer if they have just one between them.
Before you hand the order over, check its number, name, pickup time and dishes.

## Print queue {#print-queue}

Open **Print queue** to see why a job is waiting. Filter by printer to see its jobs together. To add or remove a computer that prints, see [Print agents](printers.md#print-agents). If no print agent sees a USB or Bluetooth
printer, check the printer connection and its print agent. A connection message can appear
alongside the last reported printing error. If a send fails, the job shows the reason and any failed attempts. The preview shows the same reason.
Before you reprint, check the status. **Done** means the job was sent without a reported error, even if an earlier attempt failed.
A kitchen ticket can still be queued after several failed attempts. Waitron keeps trying if it can’t connect to the printer.

If prints take several seconds to start over Bluetooth, switch the printer off and on again.

Find the job by its name in **Printout**. If an order has moved, look for its kitchen ticket
under its current table. Choose **View printout** to check the document, printer, time and status.
The preview shows the table printed on the kitchen ticket.

Open **View printout** in a new tab to see the preview over the queue. Back closes a preview
you opened from the queue.
Check older pages for a finished job that has moved off the linked page.

Use the arrows at the bottom or the Left and Right keys to move through the printouts on that queue
page. On a small screen, scroll sideways across a wide printout. Choose **Reprint** from the preview
or the queue when it is offered. If a reprint request fails while the preview is open, look
above the preview’s buttons for the reason. If the preview cannot load a printout, choose **Try again**.

When a job is stuck or failed, choose **Print on another printer** on its row to see which
printers can handle it. If several jobs are stuck on one printer, **Print all N on…** above the
queue offers printers that can take the whole group. The message counts any jobs that need
their own printer. After sending, the queue shows how many moved and how many were skipped.

If the queue shows an A4 invoice printed, **Reprint** sends a marked copy to any active receipt
or A4 printer. If printing failed or the queue says **May have printed**, check the printer and use
**Orders** to send the invoice again.

While the print agent is sending a full invoice to a receipt printer, you can’t print it again,
retry or email it. If the printer runs out of paper, load a new roll and let the job finish.

If an A4 job says **Held** because the printer is out of paper, add paper and let the job finish.
In the wide table on the **Printers** tab, check **Last sent** to see when the last job was
sent to each printer. Open **Customise columns** to add **Pending jobs**. On a phone, open the printer's
details to see how many jobs are waiting.

Drawer commands cannot be resent. If the till shows **Drawer didn’t open**, check the printer’s
power and connection, then use **Open drawer** if you still need it open. If no result was
reported, check whether the drawer opened before opening it again.

If the dashboard recorded the refund against this drawer, the count already includes it even if the drawer didn’t open. Don’t record the same withdrawal again.

If you moved other cash by hand, [record it on the till](table-service.md#drawer-cash-entry).

Choose **Reprint** to send a receipt to another active receipt printer. If the original already
printed, you get a marked copy. For an A4 copy of an invoice sent to a receipt printer,
use **Orders**.

You can choose narrower paper for payment slips, refund receipts, category sales reports,
kitchen tickets and notices, and collection tickets. Print queue keeps the original details
and fits them to the new roll.
If Print queue shows that a kitchen ticket printed, the copy is marked
as a reprint and shows the time you reprinted it.
Older jobs may offer fewer printers. Other printouts reprint
only on their own printer.

You can reprint a refund receipt for seven days.

You can move a printout waiting on a disabled printer, or on a USB or Bluetooth printer that no
print agent sees.
The queue cancels the printout on the first printer when you move it. Choose **Older print jobs**
to find a job past the latest 100.

If Print queue says a printout’s saved data has expired, open **Orders** to print a receipt or
invoice from the sale. For slips, reports, kitchen printouts and collection tickets, you can only
reprint from the queue while the job still has its saved data.

## Print agents {#print-agents}

In **Printers**, open **Print agents** to see where each agent runs and which printers it reaches. **Runs on** tells you whether the agent runs on this box, the spare box or another device. Check **Bluetooth** before pairing a printer with that agent.

To rename an agent, select its row or choose **Edit** from its menu. To open the editor in another tab, Ctrl-click the row or **Edit** (Cmd-click on a Mac).

The main and spare boxes each have a built-in agent. If you connect a USB or Bluetooth printer to a different device, choose **Add an agent** and follow the setup steps. In the dashboard, find the request by name and time under **Print agents asking to pair**. Choose **Pair** on its card and tap the number shown on the agent’s setup page. If the numbers do not load, choose **Try again**. If you closed the dialog before pairing, open it again and wait for a new number. After pairing, find and add its A4 printers again.

To remove an agent, choose **Delete** in its menu. Printers reached only through that agent stay listed and cannot print until you add the agent again.

To use a saved agent you still trust, choose **Add an agent** and **Add** beside its name. Jobs still queued for it may print when it returns.

If you deny a request, the agent can appear again under the other requests as **Previously denied**. To pair it, choose **Pair** and tap the number it is showing.

## Card readers {#card-readers}

Card readers have their own page in this guide: [Card readers](card-readers.md).
