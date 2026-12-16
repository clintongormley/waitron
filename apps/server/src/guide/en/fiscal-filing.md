# Fiscal filing

**Fiscal filing** shows how this box's invoice records are being sent to AEAT, the tax agency,
which records need a decision, and which carry a warning. It sends nothing by itself; an
administrator can send a correction from a case that offers one.

## Open the page {#open}

Open **Sales and tax → Fiscal filing**. Managers and administrators see it.

The page reads the box when you open it. To update the figures, choose **Refresh**. Check **Last
read** before comparing the figures. It shows a day and time such as **Today 13:09**.

## An identity conflict {#conflict}

When this box has stopped issuing invoices because of an identity conflict, a red box at the top
says so and lists each invoice involved with what AEAT holds for it. Select a linked invoice number
to open its filing case. AEAT's own words, its fingerprint and the installation name are under
**Technical details**. Choose **Open conflict recovery** and follow
[Recover an invoice identity conflict](box-status.md#invoice-conflict). You need the master key.

## Sending progress {#progress}

**Sending progress** counts the box's records by where they are: waiting, sending, accepted,
accepted with errors, refused, held or set aside. **Oldest waiting** and **Last accepted** show
whether records are still going out. To try waiting records again without waiting for the box's
pause, use **Retry now** on [Box status](box-status.md#retry-now).

If the page says nothing can be sent until the tax agency's certificate is installed, install it in
**Venue settings → Business**.

## Filing cases {#cases}

Each row is a record that still needs a decision; **Reason** says why. **Held behind it** counts
the records waiting behind that one. Select the row or the chevron at its end to see the record,
its status, AEAT's reply in Spanish and **What happens now**. To open a case in a new tab, hold Ctrl
or Cmd while you click the row. You can also use the browser's link menu.
The codes and fingerprints your tax adviser may ask for are under **Technical details**.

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
case. The box then emails or prints the replacement by itself.

A receipt's replacement is emailed to an address the receipt or a copy of it was emailed to, unless
the mail server refused that address. It prints instead when the receipt was printed and no email of
it was sent, or when the replacement cannot be emailed. It prints on a receipt printer the receipt
was sent to, the one it came out of if that is still switched on. When every printer it was sent to
is switched off or deleted, the replacement prints on the one the issuing till uses now.

A full invoice's replacement goes the way the refused invoice went: to the same email address, or on
the same receipt or office printer. If an invoice correction was filed against that invoice, the
replacement goes the way the newest correction went.

**Alerts** lists a replacement that could not be sent, or whose email or print failed, until it
reaches the customer. To print a replacement on a till, open it in **Find a bill or receipt**, where a
full invoice's can also go to the office printer or by email.

When the refused simplified invoice
is the credit issued when a receipt was made a full invoice, Fiscal filing offers its replacement
only once AEAT holds that receipt and that full invoice. If AEAT refused the full invoice too, the
credit can be replaced only once the full invoice is put right; if Waitron cannot put it right,
your tax adviser decides what to issue.

When AEAT refuses a receipt already cancelled in Waitron, its case stays open beside a
**Cancellation set aside** case, and Fiscal filing offers no fix for either.

The table lists the newest 200 cases. When there are more, it says how many; export them to see
every one.

## Warnings {#warnings}

**Warnings** lists the open alerts about records that deserve a look. Nothing here changes a
record.

- **AEAT answers that did not match what was sent**: AEAT answered a group of records with a
  different number of lines, so Waitron used none of its answer: it put each record back to be sent
  again, except any already on hold, which stayed on hold. **Technical details** shows each record
  sent, where it stands now, and AEAT's lines.
- Under **Invoices with a warning from Waitron's own check**, you see issues AEAT may point out
  and totals that do not match the tax lines. When the filing status is known, it appears beneath
  the warning. **Technical details** shows the fields and check codes. If a warning is about totals,
  check that sale's prices.

A warning leaves the list once its alert is marked handled in the bell or on the **Alerts** page.
The export carries every open warning, not only those on screen.

## Export the cases {#export}

**Export these cases for your tax adviser** reads the box again and downloads one file with every
open case, not only the 200 on screen, together with the rest of the page.

## Possibly missing history {#missing-history}

**Possibly missing history** shows where AEAT may hold invoices that this box does not. Neither list
says that an invoice is missing.

- **Invoices AEAT holds that this box did not issue**: each invoice that a check with AEAT found
  under a series this box no longer uses, and that this box did not issue.
- **Identity changes without a handover**: for example after a restore, each with the last invoice
  the box holds under the earlier identity, if it holds any.

When either list has a line, choose **Export these cases for your tax adviser**: the file carries
both lists.

The check with AEAT starts at the oldest month of invoices this box holds. Before relying on
earlier months, ask your tax adviser to check AEAT's records for them.
