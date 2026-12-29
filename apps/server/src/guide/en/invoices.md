# Invoices

When the tax office asks to see the venue's invoices, show them from **Invoices** in
**Sales and tax**.

## Show invoices yourself {#show-invoices}

Open **Invoices** on your own sign-in. You need an access role that includes
**See invoices for the tax office**. At the venue it works without the internet.

The list opens on **Issued: This month**. Open that filter to choose **Last month** or
**From / To** and enter both issue dates. Use **Search** to find an invoice by its number, the
customer's name or their tax ID.

Open **Filters** to narrow the list by **Amount**, **VAT rate**, **Kind** or **Operation**. An
amount can match the total, base or VAT. Use **Operation** for the date of the sale. Under
**From / To** you can enter either operation date by itself. Choose **Any date** to clear that
filter. **Clear all** clears the panel's choices and keeps your issued dates and search.

In **Issued**, you see when the venue issued the invoice in its own time zone, for example
**Today 21:30**. A cancelled invoice stays in the list, marked with its cancellation date,
such as **Yesterday**.

Choose an invoice's row or its › chevron to preview its pages. Ctrl-click (Cmd-click on a Mac) to open the preview
in a new tab. You can copy that address to open the same invoice later. Choose **Download PDF**
for a copy or **Print…** when the window offers it. An invoice made from a receipt shows that
receipt's number. If the list ends with **Show more invoices**, choose it to see the rest.

To hand over a whole month, choose **Download** above the list. It names the month of the first date in the
**Issued** range. The box prepares one file with a copy of every invoice issued that month and
a spreadsheet of those invoices. The file downloads by itself when ready. You can use other
Dashboard pages meanwhile, but keep the Dashboard open. If the download does not start, a notice
offers it. The file then stays on the box for an hour.

If the box cannot prepare the file, you see the reason below the guide link on Invoices.
If you scroll past it or open another page, the reason appears in a floating notice.

## Give an inspector their own sign-in {#inspector-sign-in}

An inspector can have their own sign-in when the box's email is set up
([Email](email.md#set-up)), because their first password arrives by email.

- In **Access roles**, create a role that holds only **See invoices for the tax office**. With
  only that role, the inspector sees **Invoices** and their own **Account settings**, and
  nothing else.
- In **Users**, add the inspector with their email and that role. Waitron emails them an
  invitation; see [Account access](staff.md#account-access).
- They sign in at the venue or, with [Remote access and Dashboard outside the restaurant](servers.md#remote-access) on, from outside.
- They can choose **Download** above the list to prepare a month's invoices, each as a copy,
  with a spreadsheet of them. The file downloads by itself when ready.
- When the visit ends, disable their account in **Users**.

## VAT return and corrections {#vat-return}

**VAT return (modelo 303)** in **Sales and tax** prepares the file you upload to AEAT for a month or a
quarter. Choose **Year**, **Period** and **Declaration type**, then **Download file**. Nothing is
sent to AEAT from here.

The file's sales side counts the VAT that belongs to the period and was recorded by its last day,
so a correction, a cancellation or a late ticket recorded after the period ended never changes its
sales figures. It appears instead in the corrections of the period it was recorded in.

Before you file, also choose **Download corrections (XLSX)** for the same period and give both to
your adviser. Its first two sheets list what was recorded in the period for earlier periods:

- **Summary**: base and VAT for each earlier period, VAT rate, and whether it is a reduction or an
  addition.
- **Corrections**: one line per invoice, kind and VAT rate, with the day it was made, its kind
  (**Corrective**, **Void**, **Date moved out**, **Date moved in** or
  **Issued after its sale's period**), its invoice number, the invoice it corrects and the period
  it belongs to.

On the **Given free** sheet, you can see which dishes and whole bills were given free or discounted
to zero on bills opened in the period. Each row represents one dish or whole bill and shows its
**Invoice number**, **Menu price (EUR)** and **Estimated cost (EUR)**. A row counts only what is still
on a bill, so a dish taken off the bill is not listed. The estimated cost is the menu price without VAT less the department's estimated margin,
and stays blank when the department has none.

The **Wrong VAT rates** sheet lists the takeaway sales charged a rate later
[recorded as wrong](products.md#vat), with the VAT short or overpaid on each.

Set a department's margin in **Departments**: open the department and fill in
**Estimated margin** on its **Details** tab. What is left of the price without VAT after ingredients
and preparation, staff time included. Used to value what you give away free. The workbook uses the
margins saved when you download it, so changing one also changes the estimates for earlier periods.
