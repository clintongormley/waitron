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
shows the saved password. Opening **Email** needs **Manage staff details**. The **Mail server** section also needs **Manage the system**.

Mail sent through your saved mail server and the test on this page use your venue name alongside
the sender address. If the page says the saved sender address is not valid, choose
**Change mail server** and correct **Sender address** before testing again.

While setting up with **Prepare your restaurant** or **Start a new restaurant**, enter your mail server settings and send a test to the administrator
address. Setup tests only a mail server that offers a username-and-password login. If yours takes mail
without a login, use one that has a login during setup, then switch to yours in **System → Email**,
where **Use authentication** can stay off. You can skip the mail server in development or when you
[choose Cloud for staff email during test setup](email.md#cloud-staff-email). If you use your own mail server, saving it
sends invitations and password reset emails to real inboxes. Check **System → Email** to see how
invoices are sent. On a test box, Cloud sends invoices if you have enabled paid email in Waitron
Cloud and left the mail server blank. Your own mail server takes priority when you save one. Development boxes
keep invoice email locally.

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
on the same page, or use paid email on a box paired with test Cloud.

After the automatic close, the email shows the most recently ended trading day's totals. If a bill
cannot be closed, the email still goes, about an hour after the day ends. Its totals may leave out
some or all of that bill. **Alerts** names the bill until it closes, and the email is not sent again.
Open the link and choose **Download daily report** to save the full report from the box. You may also receive
this email after the box restarts.

To see an earlier day, open **Sales & takings** and select the day. Choose a printer and select
**Print category sales**, or select **Download for accountant (XLSX)** if you can export reports.

## Choose staff email during test setup {#cloud-staff-email}

In Prepare, sign in to Waitron Cloud. If the email step offers **Send staff email through Waitron
Cloud**, tick it, leave the mail server blank and continue. Once the box restarts and connects, Cloud can send staff invitations, password reset emails and email-change codes.
Setup’s last page says whether the box connected.

If the box could not check Cloud staff email, choose **Try again**. If it asks you to sign in again,
choose **Sign in to Waitron Cloud** and continue from the venue details. You can also enter and
test your mail server settings on the email step.

If you choose Cloud and leave the mail server blank, Cloud also sends account security notices,
role change notices and the warning to a staff member's previous address when someone else
changes it in **Users**. Managers with an email address can also receive box alerts about low
space, backups, rolled-back upgrades and clock corrections.
Administrators with an email address can also be told when somebody
[downloads a backup](backups.md#download).
If you add your own mail server, Waitron uses it for those messages. For invoice email, check the
**Mail server** section in **System → Email**. It shows when Cloud is configured to send invoices.

If you have already set up a paired Prepare box, open **System → Email** and choose
**Enable Cloud staff email**. Sign in and approve in Cloud, then return to the box and choose
**Check Cloud staff email**. If setup could not confirm Cloud staff email, open **System → Email** from the done screen.
If Cloud approval is unavailable, use **Set up mail server**. Choose **Sign in as an administrator**
first if the page offers it.

## Account email through test Cloud {#cloud-account-email}

Invitations, password reset emails and email-change codes use your saved mail server. If you
leave the mail server blank and enable email through test Cloud, Cloud sends those messages.
If **System → Email** shows that Waitron Cloud sends invitations and password reset emails, you can
send them with the mail server left blank.
In Demo outside development, enable Cloud email to send to the recipient's real inbox. Otherwise,
open Demo's **Email inbox**.

On a box configured for test filings, managers with an email address can receive certificate
expiry reminders through test Cloud when Cloud email is on and the box has no mail server.

Enter the temporary password from your invitation in **Password** when you sign in to the
Dashboard. Open the Dashboard on a network that can reach the box. If your name appears on a
paired till’s sign-in list, choose it and enter the six digits from the invitation to set your PIN. Cloud’s invitation omits your
roles and the venue’s optional privacy link. If you request another temporary password, use the
newest email. An earlier message may still arrive later.
If you rely on Cloud email and it becomes unavailable, restore Cloud. Outside Demo, you can
also add a mail server in **System → Email**. If your saved mail settings are unusable,
queued invitations, password resets and email-change codes wait for working settings. Correct
the settings and send another test before requesting a new temporary password.

## Check delivery failures {#delivery-failures}

If an email that should have gone has been waiting for over an hour, **Alerts** says so. The alert's
**Go to Email** button opens **System → Email**.

With **Manage staff permissions**, open **System → Email** and look under **Couldn't deliver**
while paid Cloud email is on. For delivery failures in the last 31 days, you'll see the address,
message, date and time in your device's time zone, and reason.

You can retry an invoice, daily sales report, box alert, attendance question or monthly Hours reminder.
**Retry email** appears while the box can recreate the message for the same address. For attendance
questions, the box first finishes processing changes for that day.

If the address now works, choose **Retry email**, type the full address shown and choose
**Send retry**. Cloud tells you if it queued the email,
the address is still blocked or you need to wait. If Cloud asks you to wait, you can try again from
the date and time shown. If Cloud cannot confirm the retry, choose **Retry email** again, type the
address and choose **Check and send**. Waitron checks the previous attempt first. If it still cannot
confirm what happened, it can send another copy only after 24 hours from the previous attempt.

If Waitron Cloud pauses paid email, review **Couldn't deliver** and choose **Resume sending**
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

On a production box, keep a mail server for receipts, notices when orders are ready, the daily
report and monthly Hours reminders. Choose **Change mail server** to replace it. If you have enabled test Cloud email,
Cloud can send [account email](email.md#cloud-account-email). Sales continue. On a development box without
Cloud email, check the test inbox. If the settings fail to reload after removal, retry loading
them. The removal has already succeeded.
