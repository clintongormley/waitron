# Email

Before relying on your mail server, send a test using your mail provider's settings. In the dashboard,
the test goes to your own account address. During setup, it goes to the administrator address
you entered.

Before saving or removing a mail server, confirm your sign-in in the shared window if asked.
[Your confirmation](staff.md#account-access) lasts 15 minutes or until your session ends.

## Set up a mail server {#set-up}

Outside Demo, open **System → Email**. With **Manage boxes** (Admin by default), choose
**Set up mail server** or **Change mail server**, enter your provider's settings and send a test
before saving. Enter fresh login details when changing an authenticated mail server. Waitron never
shows the saved password. Opening **Email** needs **Manage staff details**. The **Mail server** section also needs **Manage backups, updates and certificates**.

Mail sent through your saved mail server and the test on this page use your venue name alongside
the sender address. If the page says the saved sender address is not valid, choose
**Change mail server** and correct **Sender address** before testing again.

If you add your own mail server, enter its settings and send a test to the administrator address. Setup tests only a mail server that offers a username-and-password login. If yours takes mail
without a login, skip it when setup allows it. Otherwise, use a mail server with a login for setup.
Then add yours in **System → Email**,
where **Use authentication** can stay off. You can skip the mail server in **Start a new venue**, in development or when you
are signed in to Waitron Cloud in **Prepare your venue**. A box connected to Cloud sends its
emails through Cloud while it has no mail server of its own. Cloud does not send
[some warnings about the box](box-status.md#emails), such as the one that the main box is waiting for its
spare box. For those you need your own mail server. If you use your own mail server, saving it
sends invitations and password reset emails to real inboxes. Check **System → Email** to see how
invoices are sent. Your own mail server takes priority when you save one. Development boxes
keep invoice email locally.

To email receipts and invoices, also add a contact email on the department's **Receipts** tab in **Departments**.

In Demo, use the **Email inbox** link in the top bar. With **Manage staff permissions**,
you can read captured messages below the list. Right-click a message to open it in a new tab.
If you opened a message from the list, use **Back** to return to the list.

## Use a Google Workspace app password {#google-workspace}

In the Google account you use to send mail, turn on **2-Step Verification**.
Open `https://myaccount.google.com/apppasswords` and create an app password.
In **System → Email** in Waitron, turn on **Use authentication**. Enter your full Google Workspace
email address in **User**, paste the app password into **Password** and send a test.

If Google does not offer app passwords, check your organisation’s sign-in policy. For example,
a policy that requires only security keys can block app passwords.

## Write your collection emails {#guest-emails}

If you use your own mail server, open **System → Email → Guest emails**.
In **Order ready**, write where to collect the order. Place the cursor where you want
the number and choose **Order number**. Waitron fills it in for each order.

In **Collection receipt**, you can add a message above the order link.
Leave a language blank to use the usual ready message or send the receipt without
an extra message. Save both emails together.

## Email the daily sales report {#daily-report}

In **System → Email**, turn on **Email the daily report**, choose recipients and save. Each
recipient needs an account email address and access to **Sales & takings**. Set up a mail server
on the same page, or connect the box to Waitron Cloud.

After the automatic close, the email shows the most recently ended trading day's totals. If a bill
cannot be closed, the email still goes, about an hour after the day ends. Its totals may leave out
some or all of that bill. **Alerts** names the bill until it closes, and the email is not sent again.
The bill then counts on the day the box closes it.
Open the link and choose **Download daily report** to save the full report from the box. You may also receive
this email after the box restarts.

To see an earlier day, open **Sales & takings** and select the day. Choose a printer and select
**Print category sales**, or select **Download for accountant (XLSX)** if you can export reports.

## Account email through Cloud {#cloud-account-email}

Invitations, password reset emails and email-change codes use your saved mail server. If you
leave the mail server blank on a box connected to Cloud, Cloud sends those messages, and
**System → Email** says that Waitron Cloud sends your emails.

On a live box or one configured for test filings, managers with an email address can receive certificate
expiry reminders through Cloud when the box is connected to it and has no mail server.

Enter the temporary password from your invitation in **Password** when you sign in to the
Dashboard. Open the Dashboard on a network that can reach the box. If your name appears on a
paired till’s sign-in list, choose it and enter the six digits from the invitation to set your PIN. Cloud’s invitation lists
only your built-in roles. It omits the venue’s optional privacy link. If you request another temporary password, use the
newest email. An earlier message may still arrive later.
If you rely on Cloud email and it becomes unavailable, restore Cloud. Outside Demo, you can
also add a mail server in **System → Email**. If your saved mail settings are unusable,
queued invitations, password resets and email-change codes wait for working settings. Correct
the settings and send another test before requesting a new temporary password.

## Check delivery failures {#delivery-failures}

If an email that should have gone has been waiting for over an hour, **Alerts** says so. The alert's
**Go to Email** button opens **System → Email**.

With **Manage staff permissions**, open **System → Email** and look under **Couldn't deliver**
while Waitron Cloud sends your emails. For delivery failures in the last 31 days, you'll see the address,
message, date and time in your device's time zone, and reason.

You can retry an invoice, daily sales report, box alert, attendance question, shift cover or swap email, or monthly Hours reminder.
**Retry email** appears while the box can recreate the message for the same address. For attendance
questions, the box first finishes processing changes for that day.

If the address now works, choose **Retry email**, type the full address shown and choose
**Send retry**. Cloud tells you if it queued the email,
the address is still blocked or you need to wait. If Cloud asks you to wait, you can try again from
the date and time shown. If Cloud cannot confirm the retry, choose **Retry email** again, type the
address and choose **Check and send**. Waitron checks the previous attempt first. If it still cannot
confirm what happened, it can send another copy only after 24 hours from the previous attempt.

If Waitron Cloud pauses some emails, review **Couldn't deliver** and choose **Resume sending**
when it appears. If only Waitron can lift the pause, the notice tells you.

## Check the test result {#test-results}

An accepted test means the mail server took the message. Check your inbox, including junk mail.
If it is missing, check the recipient address and your mail provider's delivery information.

If the result says the mail server name was not found, check its spelling. For a certificate
refusal, use your provider's mail server name and a trusted certificate. If Waitron marks **Port**,
check the port in your provider's settings. Setup tests mail servers that offer a username and
password. If yours accepts mail without a login, see [Set up a mail server](email.md#set-up).

If the mail server refuses encryption, check **Encryption** and **Port** against your mail
provider's settings before sending another test. Changing encryption leaves the port you entered
in place.

If the mail server refuses the username or password, check both before testing again. If the mail
server does not answer in time, check the port and encryption before sending another test.

A test can end without confirming that the mail server accepted the message. The message may
still arrive, so check your inbox. During setup, send another test to confirm your settings.

If setup asks you to test email, test again after changing the settings or administrator address.
Continue becomes available after the mail server accepts a test of those settings for that address.

## Remove a mail server {#remove}

With **Manage boxes** (Admin by default), choose **Remove mail server**, read the confirmation and choose **Remove**. **Cancel** keeps the settings.
Removing the mail server clears its saved login details too; enter them again if you set it up later.

To use a different mail server, choose **Change mail server**. If you remove your mail server
and the box is connected to Cloud, Cloud sends your [emails](email.md#cloud-account-email), except
[some warnings about the box](box-status.md#emails). A live or test box that is not connected stops
sending emails, including receipts, invoices, invitations and password resets. Sales continue. On a development box without
a Cloud connection, check the test inbox. If the settings fail to reload after removal, retry loading
them. The removal has already succeeded.
