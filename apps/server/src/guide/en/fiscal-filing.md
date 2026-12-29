# Fiscal filing

**Fiscal filing** shows how this box's invoice records are being sent to AEAT, the tax agency,
which records need a decision, and which carry a warning. An administrator can send a correction
from a case that offers one.

## Open the page {#open}

Open **Sales and tax → Fiscal filing**. Managers and administrators see it.

The page reads the box when you open it. To update the figures, choose **Refresh**.
If the refresh fails, the previous figures stay on screen. Check **Last read** before
comparing them. It shows a day and time such as **Today 13:09**.

## An identity conflict {#conflict}

When this box has stopped issuing invoices because of an identity conflict, a red box at the top
says so and lists each invoice involved with what AEAT holds for it. Select a linked invoice number
to open its filing case. AEAT's own words, its fingerprint and the installation name are under
**Technical details**. Choose **Open conflict recovery** and follow
[Recover an invoice identity conflict](box-status.md#invoice-conflict). You need the master key.

## Sending progress {#progress}

**Sending progress** counts the box's records by where they are: waiting, sending, accepted,
accepted with errors, refused or set aside. **Oldest waiting** and **Last accepted** show
whether records are still going out. **Refused** leaves out an invoice once it has been put right
or sent again. To try waiting records again without waiting for the box's pause, use **Retry now**
on [Box status](box-status.md#retry-now).

In Demo and Preparation, practice sales are never sent to the tax agency. The report counts them as accepted, and **Last accepted** shows the time of the newest record. An invoice with a warning may say **Practice: shown as accepted.**

If the page says nothing can be sent until the tax agency's certificate is installed, install it in
**Venue settings → Business**.

## Filing cases {#cases}

Each row is a record that still needs a decision; **Reason** says why. Select the row or the chevron
at its end to see the record, its status, AEAT's reply in Spanish and **What happens now**. To open
a case in a new tab, hold Ctrl or Cmd while you click the row. You can also use the browser's link
menu. The codes and fingerprints your tax adviser may ask for are under **Technical details**.

When a message in the alert pop-up, the Alerts bell or the **Open** or **Handled** tab in **Alerts**
links to a case, select **filing case** to open it here. On [Box status](box-status.md#rows), the same link
appears when the summary or the reason points to one open case. You can open the case in a new tab
with Ctrl-click, Cmd-click or the browser’s link menu. The pop-up’s message opens the bell.
For messages or reasons covering several records, **Go to Fiscal filing** opens the list from
the bell, Alerts and Box status.

When AEAT refused a record for its operation description, the case shows AEAT's message beside the
description: correct it there and choose **Send the correction**. When AEAT refused a simplified
or full invoice because its date was in the future, give the day the sale really happened and
choose **Send the replacement**: Waitron issues a replacement receipt correction, or for a full
invoice a replacement invoice correction naming the same customer, dated today. Only an administrator can send either; anyone else can sign in as one from the
case. The box then emails or prints the replacement by itself. **Alerts** lists one that could not
be sent, whose email or print failed, or that is waiting on a switched-off printer. To print a
replacement or send it by email from a till, open it in **Bills**, where a full invoice's can also
go to the office printer.

When AEAT refused a correction for a future date, the case asks for no day:
**Send the replacement** issues the correction again, dated today.

Once the box's time is right and AEAT holds the original invoice, Waitron does this by itself and
**Alerts** says so. If the bill has been reopened, it waits until the bill is closed again. It waits
for you if AEAT refuses the new one too, or if this box was restored from a backup or took over from
another box after the refused correction was issued.

When the refused simplified invoice
is the credit issued when a receipt was made a full invoice, Fiscal filing offers its replacement
only once AEAT holds that receipt and that full invoice. If AEAT refused the full invoice too, the
credit can be replaced only once the full invoice is put right; if Waitron cannot put it right,
your tax adviser decides what to issue.

When AEAT refused an invoice or correction for any other reason, the case shows AEAT's message and
one button, **Send again**. An administrator presses it, and the box files the same invoice again,
with the same number, date and amounts. The case closes at once. If AEAT refuses the invoice again,
a new case opens. When the message says a tax number «no está identificado en el censo», sending
again helps only once AEAT has that number; if the customer's number is wrong, AEAT refuses the
invoice again. Use **Change customer** on the till instead.

When AEAT answers with a technical error of its own, no case opens and there is nothing to do: the box
sends the record again by itself.

When AEAT refuses everything the box sends for any other reason, **Alerts** usually shows AEAT's
code and words. Sales go on, and the box tries again at least every hour. What clears it depends on
the cause:

- **AEAT does not recognise the tax number (4104 or 4107):** check **Legal name** in **Venue
  settings → Business**. If it is not the name AEAT has, choose **Change** next to it and correct
  it. If it is, only AEAT can clear it.
- **The certificate may not send for this business (4112):** install another in **Venue settings →
  Business**, or have its holder registered at AEAT with power to act for the business.
- **AEAT has suspended the business's access (4141):** only AEAT can clear it. Write
  to the email address in its message.
- **Any other code:** usually nobody at the venue can clear it. Waitron must correct it.
  Use **Report a problem**, then **Send to Waitron Cloud**, to tell Waitron.

The records then go at the next try, or sooner with **Retry now** on
[Box status](box-status.md#retry-now).

When two or more invoices that offer **Send again** were refused with the same code, a line above the
list says how many, with one button, for example **Send 200 again**. An administrator presses it,
then again in the window, to send them all.

When AEAT refuses a receipt already cancelled in Waitron, its case stays open beside a
**Cancellation set aside** case, and Fiscal filing offers no fix for either.

The table lists the newest 200 cases. When there are more, it says how many; export them to see
every one.

## Warnings {#warnings}

**Warnings** lists the open alerts about records that deserve a look. Nothing here changes a
record.

- **AEAT answers that did not match what was sent**: AEAT answered a group of records with a
  different number of lines, so Waitron used none of its answer: it put each record back to be sent
  again. **Technical details** shows each record sent, where it stands now, and AEAT's lines.
- Under **Invoices with a warning from Waitron's own check**, you see issues AEAT may point out
  and totals that do not match the tax lines. When the filing status is known, it appears beneath
  the warning. **Technical details** shows the fields and check codes. If a warning is about totals,
  check that sale's prices.

A warning leaves the list once its alert is marked handled in the bell or on the **Alerts** page.
The export carries every open warning, not only those on screen.

## Export the cases {#export}

In a practice export, the totals count records as accepted. Individual cases and warnings keep the saved sending status.

**Export these cases for your tax adviser** reads the box again and downloads one file with every
open case, not only the 200 on screen, together with the rest of the page.

## Possibly missing history {#missing-history}

**Possibly missing history** shows where AEAT may hold invoices that this box does not. Neither list
says that an invoice is missing.

- **Invoices AEAT holds that this box did not issue**.
- **Identity changes without a handover**: for example after a restore, each with the last invoice
  the box holds under the earlier identity, if it holds any.

When either list has a line, choose **Export these cases for your tax adviser**: the file carries
both lists.

The check with AEAT starts at the oldest month of invoices this box holds. Before relying on
earlier months, ask your tax adviser to check AEAT's records for them.
