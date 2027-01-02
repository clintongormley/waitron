# Users

Use **Users** to keep your team's details and access roles up to date. Access roles decide what
each person may do; staff roles put them on the rota and on the devices that take that role.

To find a setting, type its label in **Search pages** and choose the window to open; if several rows offer it, choose the one you want.

Use **Search users** to find a name, email or phone. Open **Filters** and choose **Access roles** or **Status** to narrow the list; **Any status** includes disabled accounts.

Remove a chosen filter with **✕** on its tag below the toolbar. When two or more tags show, choose **Clear all** to remove them together.

Search and column sorting cover everyone who matches your filters. Use **Previous page** and **Next page** to move through the results, 50 people at a time.

On a computer, to see surnames, open **Customise columns** and show **Last name, first name**.

## Names and contact details {#staff-details}

When you add someone, leave **Takes part in the tips** off unless they join the list today.
With several departments, choose the ones they join. You need permission to change venue
settings, and only departments where you have chosen **Who gets the tips** appear.

If you manage the rota, the contract of a new user opens once you save. Choose **Not now** to add it later.

As a manager, select a person's row, or choose **Edit…** in its menu, to change their names and phone number.
To keep your place in the list, open the row or its **Edit…** link in a new tab with Ctrl-click
(Cmd-click on a Mac). The tab opens **Users** with that person's editor. Close it to see the list,
or use your browser's Back button to close an editor you opened from the list.

Their email is their login address. Changing someone else's address needs an extra permission, which only Admin holds by default.

For a foreign phone number, start with `+` and its country code, for example `+44 7700 900123`.

Choose **Language** and **Save** to set their saved language. If their dashboard follows their
browser, choose the language explicitly, even if it is already shown. The dashboard picks it up
when reloaded, signed in again or returned to; the till uses it at their next sign-in. Changing your
own preference here leaves the current page in its present language.

## Account access {#account-access}

Keep at least one active admin who can sign in to the dashboard with a password, Google or a
passkey. A PIN alone only gives access to the till.

Managers can add a person and send their invitation, resend an invitation, reset their
PIN or login, and disable or re-enable their account. Resetting a PIN clears it; the person
chooses its replacement. Resetting a login clears their credentials and sends a new invitation if
email is set up; for when Waitron refuses it, see
[Common losses](data-protection.md#breach-losses). To disable an account, choose **Disable** in the person’s row menu and confirm. Disabling an account also deletes the person's
PIN, password, passkeys, two-factor settings, recovery codes and Google link. Re-enabling it sends a new invitation. Waitron refuses to reset the login of, or re-enable, a person with no email address until you add one with **Edit…**. You can change another person's sign-in only when you
hold every permission they hold.

You can set a colleague's first PIN on a till while their account is Pending, including after
**Reset login** or re-enabling their account. They appear Active in Users and can sign in to any
till their role allows. They can set their first dashboard password later via **I’ve forgotten my password**.
Waitron emails them that their password changed, and they keep the same PIN.

Open **Access roles — what they may do**, tick the roles the person needs and untick any you want
to remove. Press **Save**. Locked roles stay ticked. You can change a role only when
you hold all its permissions. A person with **No access role** can still sign in and use their own
pages. Role changes leave invitations and temporary passwords usable.

To configure account email, open [Email settings](email.md#set-up). If an invitation does not arrive within a few minutes, check the recipient’s junk mail and Email settings before resending. Only the newest temporary password works. Waitron limits invitation resends to one per minute.

If your name appears on a paired till’s sign-in list, choose it and enter the six digits from your
invitation. Enter a new PIN twice, then choose **Save** to sign in. If you need a Dashboard password
later, choose **I’ve forgotten my password** on the Dashboard. You keep your till PIN.

To set up an invited account on the Dashboard, open it on a network that can reach your box.
Enter your email and type the six digits from the invitation in **Password**. Then choose a
password for the Dashboard and a PIN for the till. You have 24 hours to save them with that
temporary password.

To sign in with a different email address, choose **Change** beside the address on the sign-in screen.

On the passkey screen, **Log in with passkey** starts passkey verification and **Use your password**
opens the password screen.
On the password screen, choose **I’ve forgotten my password**. The acknowledgement is the same
for every address. Enter the temporary password from the email in **Password**. It looks like
`K7MQ-4XPD-9RTW`. You can use lowercase letters and leave out the hyphens. From outside,
enter your authenticator or recovery code too if you’ve set up the app.
Type your new password twice and choose **Save password** within ten minutes. Your old password
works until you save the new one. Outside, saving signs you in. At the venue, sign in with
your new password and your authenticator code if you use one.

At the venue, five failed attempts with a temporary password start a 30-minute wait.
If you request another temporary password during that wait, Waitron confirms the request but sends no email.
If you were using an invitation, request a new one after the wait.

If you forget your till PIN, choose your name, then **Forgot PIN?** under the keypad. Enter the
six-digit code from your email, choose a new PIN, and enter it again to save it. After saving,
sign in with your new PIN. If you request another code, use the most recent one.

Waitron asks you to sign in again before you invite someone, resend an invitation, reset their
login, disable or re-enable their account, or change an email, role or account status in **Users**.
This includes changing your own email in **Users**. Creating, copying, editing or deleting an
access role also needs this confirmation. Names, phone numbers and PIN resets do not need
this confirmation. You also confirm before you change backups or the backup key, download a backup or recovery files, or export
configuration or another staff member's data. The same window
covers connecting or disconnecting payment providers, changing the mail server or Cloud
connection, turning on remote access or the Dashboard outside the venue, preparing a replacement box, installing a tax certificate,
changing the tax ID in Preparation, the legal name, the registered address or the bank account
and removing a box. Use your password or passkey, plus an
authenticator or recovery code if your account uses one. The
confirmation covers these actions in this browser for 15 minutes, or until your session ends.
Signing in to the Dashboard with your password or passkey also counts for 15 minutes. Google
doesn’t, nor does a passkey if your account uses an authenticator app.
Changing your own sign-in details and making a new master key still ask after you sign in.
Choose **Cancel** to leave the action undone. If the disk is full, open **Box status** and use
**Free** to make room before confirming. See [Free space on the box](box-status.md#free-space).

## Contracts and rule profiles {#contracts}

In **Users**, open the menu beside a name and choose **Open contract…** to enter the start date and weekly hours.

You can also open a contract from **Rota**. Choose **Person**, open the menu beside the name and choose **Open contract…**.

If several people follow the same rules, create a profile in **Contracts → Rule profiles**. Choose it on each contract. For example, if one person needs a longer rest between working days, use **Custom rules** on their contract. Remove that rule to use the profile's rest period again.

Check the profile’s starting figures against your agreement. If someone goes from 30 to 40 hours a week on 1 March, change their hours and save. In **Applies from**, choose 1 March. February keeps the old hours.

If someone worked here before you started using Waitron, open **Before Waitron** in their contract. Choose the day you want to count from. If you see fields for hours worked and holidays taken, enter just the hours and days from the start of that year up to the day before the date you chose. If you owed the person time off on that date, enter the hours and minutes and set **To be taken by** to the last day they can take it.

In **Full time, in a year**, set how many extra hours you first give back as time off, as a percentage of the full-time year. You’ll see the hours beside it. **Given back within** sets the deadline. The same percentage and deadline apply to hours someone still has to make up. If you switch off time off or choose **Paid**, you can still set **Most to make up** and **Made up within**.

For hours beyond that allowance, choose how to compensate them under **Extra hours**. **To be taken within** sets the deadline for taking that time off. **Most paid extra hours** is a separate limit. In **Part time, in a year**, set the limit as a percentage of the person’s contracted hours. To change the allowance for one person, open **Custom rules** in their contract and choose **Add rule**.

In the rule profile, switch on **Public holidays use up holiday days** if public holidays during leave count against the holiday allowance. You can change this for one person in **Custom rules**.

In **Rest and days off**, choose **2 days together** if two separate days off won’t do. Set **Most days in a row** to 6 and the rota warns you about a seventh day, even if it falls in the next week.

If someone can’t work on Tuesdays, open their contract, choose **Custom rules → Add rule** and select **Cannot work**. Tick Tuesday. If they’d rather have Tuesdays off but can work if needed, choose **Prefers not to work** instead.

To see or change pay in a contract, you need both **Manage the rota** and **See and change pay and staff cost**. In **Access roles**, give the second permission only to people who need to see wages.

If you see **Hours changed, check the pay**, check the monthly or yearly amount. For example, if someone goes from 40 to 30 hours a week, Waitron does not automatically reduce their pay. If the pay is still right, choose **Keep this pay**, then **Save**.

Set **Most hours in one stretch** to 5. If you schedule someone in the bar from 12:00 to 15:00 and in the kitchen from 15:00 to 18:00, the rota warns you on the first shift. The two shifts count as 6 hours because there’s no gap between them. The venue’s automatic break doesn’t split the stretch.

Under **Nights and public holidays**, set **Night hours** and turn on **Warn about night shifts**. With night hours from 22:00 to 06:00, a shift from 15:00 to 23:15 shows 1 h 15 min at night.

If your agreement sets full-time hours for the year, enter that figure. Otherwise leave it blank and Waitron works it out from the holiday allowance. If you give 90 minutes off for each extra hour, choose **Time off** and enter **1.5**. Under **Nights and public holidays**, turn on each kind of extra pay you give and enter its percentage.

If you schedule someone outside their contract dates, the warning gives the contract’s start or end date, even without a rule profile.

## Access roles {#access-roles}

Choose access roles for what each person needs to do, rather than for their job title. Their
permissions combine: someone with both Waiter and Accountant access roles can do what either
role allows. Staff roles are separate; they put people on the rota and device sign-in screens
and grant no permissions.

Open **Access roles** under **Team** to create a role for a job such as Accountant. Choose
**Add access role**, enter a name, tick its permissions and press **Save**. Open an existing role
to change its ticks. Use **Copy role** to start from its permissions with a new name. To remove
a custom role, choose **Delete role** and check how many people will lose it before confirming.
You can change or copy only roles whose permissions you hold.

On a phone, open a section to see its permissions. **Needs** lists the permissions missing
from this role. Turn them on separately unless another role already gives them to the person.

To compare two roles side by side, Ctrl-click a saved role or its **Edit** link to open it in a
new tab. On a Mac, use Cmd-click. Choose **Back** from the role to return to the list.

Turn on **Help** in the dashboard banner, then open a permission’s bubble to check what it
allows before ticking it. Staff, Supervisor and Manager are built-in starting points whose
permissions you can change. Admin always has everything, including permissions added later; its ticks are locked.
Built-in roles cannot be renamed or deleted.
If two role names match in your language, look for the built-in label when choosing one.

Give people their roles in **Users**, under **Access roles — what they may do**, and save
there. Creating a role does not assign it to anyone. Keep at least one active Admin who can
sign in to the dashboard.

To see who gave a discount, open **Activity log** under **System**. You need **Manage staff permissions**.
Search for the order number and choose **Orders and cash drawer** under **What happened**. The log covers the last 30 days.
Open a row with an arrow to see the order.

You can also see who opened the cash drawer without a payment or refund, for example for cash in or out or a waiter’s float, and who tested it. Choose **Products and menus** to see who changed a price and compare the old and new amounts.

## Your own account {#own-account}

On the till, open **More** and choose your name. In **You**, you can open your hours or schedule,
change your PIN, choose your language, or update your phone number. When you change your PIN, the
till returns to sign-in. Use your new PIN there.

On the dashboard, open the account menu to choose your language or see **My schedule**.
In **Account settings**, open **Your details** and choose **Edit** to change your name,
display name, email or phone. To change your PIN, choose **Change** beside **PIN**.
Open **Sign-in** for your password, passkeys, authenticator app and Google where available.
Use your browser’s link menu on **Account settings…** to copy its address or open it in a new tab.

Changing your email, PIN or sign-in details needs the same 15-minute confirmation, even if you have
just signed in. If you use an
authenticator, enter its current code for each sign-in change; a recovery code cannot replace it.
You can set a password with **Add** if you normally sign in with a passkey.

Start a foreign phone number with `+` and its country code.

To confirm a new email address, enter the code sent there. If email is not set up, use the email status’s settings link or **Sign in as an administrator** action; then return to your own account, re-enter the new address in **Your details** and save. If the code does not arrive within a few minutes, re-enter the new address and save: only the newest code works.

In **Sign-in**, choose **Add passkey** beside **Passkeys**.
Follow your password manager’s prompt to add it. To remove a passkey, choose **Remove** beside it.
On the venue's network, add and use passkeys at `https://waitron.local`, not at the box's IP address.

At your venue’s outside staff address, enter your usual email and password. On the next page,
use your authenticator app or a recovery code if you’ve set up the app. Otherwise, check your
email for a six-digit code. If the box can’t send email, you’ll need a passkey or an app
you’ve already set up. Google sign-in is unavailable there.

You can add a passkey when Waitron offers one after sign-in or later in **Account settings**.
A passkey works only at the address where you added it. If the outside address changes,
sign in with your password and a code at the new address and add a new passkey there.

## Download your data {#own-data}

Open **Account settings** from the account menu and, on **Your details**, press **Download**
beside **Copy of your data**. You get a ZIP file with your profile and sign-in details as `.json`
files. If the venue plans staff or records working time in Waitron, the download can also hold
your employment details, rota, absences, staff roles and attendance questions as `.json` files,
and your working-time record as a PDF and an Excel spreadsheet (`.xlsx`). There can be an `actions.json` too:
the whole sales already recorded whose void you authorised, the refunds you asked for, authorised
or recorded the outcome of, and the cash-drawer openings you made. It also includes
the cash you added, took out or counted, the drawer closes you finished, bill payments you requested
or confirmed, and receipt reprints you requested. The `adjustments.json` file lists the
item cancellations and discounts you made or approved for someone else. If you
decided any payment holds, look for `payment-holds.json`.

Check `payment-actions.json` for card payments you requested or resolved and refunds you
authorised or confirmed. A payment or refund can also appear in `actions.json`. Look in
`adjustment-credits.json` for adjusted dishes credited to you. You may also see the same
dish in `staff-actions.json`.

Check `service-actions.json` for your order and table service actions. It lists a Counter
order you parked only if you were the last person to park it.
For reopened bills, walk-outs, pay-later closures and answers about copied bills, you see
the order number, your role and the time.
Check `department-transfers.json` for transfers between departments you requested or
resolved. If you withdrew your own request, the entry shows when you sent it and when
you withdrew it.
Check `handover-activations.json` for when you switched to another box and whether it was
a controlled or emergency switch.

Look in `staff-actions.json` for bills, drafts and lines attributed to you, alerts you handled,
recorded activity, mail related to you, receipts you handed over and settings you last saved.
You also see when you created a master key.
If you decided absences, swaps or attendance answers for other staff, or published a rota,
look in `workforce-decisions.json` for the record references and dates.
If you recorded contract terms for other staff, their figures from before Waitron, the days and times they cannot work or prefer, or
rule profile figures, that file gives their record references and dates too.
It also lists the references and dates for hours or holiday days you added to or removed from payroll for other staff and hours you kept as time off for them. For corrections you made to other people’s hours or holiday balances, you see only the record reference and date.

Look in `menu-publications.json` for the menu editions you published or scheduled and the
cancellations recorded under your name. If Bookings is on, `bookings-created.json` lists the
bookings you created, `booking-requests-answered.json` the guests' booking requests you answered,
and `booking-payments-recorded.json` the booking payments you recorded.

A `README.txt` explains each file, who else receives the data, how long it is kept and your
rights. The download never holds a secret such as your PIN or password. For anything else about
your data, ask the venue.

## Download another person's data {#person-data}

As an admin, you can download another person's copy of their data, for example when someone who
has left asks for it. On **Users**, open their row menu and choose **Download their data**. You get the same files the
person gets from **Copy of your data**, with its `README.txt` in the language the person chose,
or the venue's language if they have not chosen one. Managers do not see this action. Waitron
keeps no list of these requests, so note the request and your answer in the venue's own records.
For the one-month answer time and the venue's other duties, see
[Data protection](data-protection.md#who-does-what).

## Copy a customer's data {#invoice-customer-data}

When a customer asks what the venue holds about them, an admin can download a copy. Open
[Find a customer](sales.md#find-a-customer) and choose **Copy a customer's data…** from the **⋮** menu
beside the title. Search for the person and tick their visits. You can search again, for example by
another phone number or by their company's name: the visits you ticked stay ticked, and the bar counts
them all, up to 500. Tick only visits of the person who asked, then press **Download ZIP**.

The ZIP holds:

- `customer.json`: their bookings with their notes and payments, their orders, their online
  payments, and the receipts the box emailed them or tried to.
- `invoices.json`: the name, tax number and address on each of their full invoices, and each email to
  their own addresses. A document other than a Spanish tax ID also has its type and issuing country.
- A PDF copy of each full invoice, and of each receipt that was emailed to them.
- `README.txt`, in the venue's language, which explains the files to the customer.

A file with nothing to hold is left out. The copy is of the person each ticked row shows: the phone,
email or tax number under the name says who that is, or the name when there is none. Anything else a
visit holds, such as another email or the payment of somebody who shared the bill, is left out, even
under the same name. Waitron does not join two details by itself, such as a phone and an email on one
visit, so search for each and tick its row too. An email also brings the full invoices whose original
was sent to it. If two people use the same email address, the file for one can also hold online
payments and receipts of the other, because those record only the address. If no ticked row names
anybody, Waitron makes no copy.

After the download, a line under the bar names what was left out, for example "Left out of the ZIP:
marta@example.com, 612 345 678." It names the first three and counts the rest. `README.txt` tells the
customer only that something was left out, not what. The copy also leaves out visits you did not tick,
details typed for an invoice on the bill itself, and printer records, and the line does not mention
those.

Managers do not see this action. Waitron keeps no list of these requests, so note the request and
your answer in the venue's own records. For the one-month answer time and the venue's other duties,
see [Data protection](data-protection.md#who-does-what).

## Choose a staff role’s colour {#staff-role-colour}

Open **Colour** when you edit a staff role to see which other roles already use each colour.

## Choose where a staff role works {#staff-role-areas}

In **Staff roles**, **Works in** shows where each role applies. Open **Filters** to
find roles by place. To change where a role works, select its row and choose **Everywhere** or
**Only in these places**. If you limit the role, select at least one department or prep station.
In Calendar, those are the places where you can paint staffing for it.

If the list of roles, people or places fails to load, select **Try again**.

To open a role in a new tab, Ctrl-click its row or **Edit…** link (Cmd-click on a Mac).

To take a place off a role, first remove that role's paint from the place in the season or special
day where you painted it. Then return to **Staff roles** and save the shorter list.

If the list shows an unavailable department or prep station, untick it before saving.

## Delete a staff role {#delete-staff-role}

In the staff roles list, choose **Delete** from the role's row menu. Check how many people
hold it and which device profiles have no other visible staff role selected, then confirm. This removes their memberships and the role's staffing blocks.
Existing shifts keep the role's name. To assign new shifts, choose another role.

## Staff roles per person {#job-roles}

In **Users**, choose **Staff roles** when you add or edit someone to put them on the rota and the sign-in list of devices that accept their role. You need permission to manage the schedule.

Press **Save** once for the person's details and both sets of roles. If someone else changed a role list, **Reload** replaces only that list. Check the roles and save again.

## Find a device profile {#device-profiles}

In **Hardware**, open **Device profiles**. Search by name, device kind, where the profile serves
or what it can do. When a match is hidden in the summary, the row shows the matching details.
Select a row to edit it, or Ctrl-click the row or **Edit** in its **⋮** menu to open it in a new tab
(Cmd-click on a Mac). Use its
**⋮** menu to duplicate or delete it. With **Manage devices and printers**, select the count in **Used by** to
open **Devices** showing the active devices with that profile. If a profile is still in use, the
delete dialog offers **Keep it** and **Open these devices**.

On a wide screen, **Where it serves** shows the department and zones, for example “Restaurant: every zone”. To serve a second department, choose **Duplicate**, name the copy and edit its **Department** and **Starting zone**.

When you open **Devices** from a profile, select × on its filter to see all devices again.

Choose **Add profile**, then pick **Counter till**, **Waiter's phone or tablet**, **Kitchen station
screen** or **Pass screen**. Choose **Next** to review and adjust the settings before saving. To
change between a till and a kitchen screen, add a new profile.

When **Try again** appears, use it to reload the missing choices without losing your edits.

On a phone, tap each section heading to open or close it. You can keep several sections open and
press **Save** once for the whole profile.

For a till profile, choose its [starting zone](table-service.md#device-zones) in **Where it serves**.
In **What it can do**, choose the kitchen screen and the stations or zones it covers. Use
**Opens on** to pick the first screen. To run the Pass, switch on both
**Marks orders ready, and fires courses that wait for the pass** and **Marks dishes ready**.

For a kitchen profile, open **Kitchen screen**. Choose the board and the stations or zones it
covers. Choose the actions for **Station** or **Pass** under **What it can do**.
Choose **Pass display** for a screen people only watch. Then choose **Save**.

In **Printers and card readers**, tick the jobs each printer can do for this profile. The first
usable printer you tick for a job becomes its default. When several printers are ticked, use
**Make default** to choose which one tills use when they follow this profile. Select a column
heading to sort the table. Choose card readers below it.

If Waitron refuses the save because a reader was deleted, none of your changes are saved. Review your reader choices and save again.

To print station tickets, choose the printer in **Prep stations**.

If moving or deleting a zone would leave a device profile with nowhere to take orders, choose
another allowed zone or change the profile's department, then try again.

## Who can sign in on a device {#device-profile-sign-in}

Open **Device profiles** and edit the profile used by the device. Under **Who can sign in**,
select its staff roles and save. For example, select Waiter for a device used by your waiting staff.
Everyone holding a selected staff role can sign in; their permissions still decide what they can do.
Leave every staff role unticked to let nobody sign in. When you add a profile, it starts with every
current staff role selected. Copying a profile keeps its selections. When you add a staff role later, select it on the
profiles where its holders need to sign in. A kitchen profile has no **Who can sign in**.
Anyone with a PIN can open **You** on **Station** or **Pass**. The screen still records dish
changes under its own name.

After you change the idle timeout, clocking or the available screens in a device
profile, an open till picks up the change when it has no order open. After the till picks up a new
starting screen, sign out and sign in again to open it.

To use your own account, choose **Someone else…** on the till's sign-in screen. Find your name,
then enter your PIN. You can check your schedule, change your PIN, choose your language or update
your phone. If your venue tracks working time, you can also clock in and check your hours.
Choose **Done** when you hand back the till.
It also returns to sign-in after 30 seconds without a touch or key press.

## Plan the rota {#rota}

Open **Team** → **Rota**, or search for **Staffing**. **Week** is where you assign people and publish a rota. Use **Show** to choose **Everyone** or an area. **Month** shows how many people each area needs. Above each week with a rota, check whether it is **Published** or **Draft**. Select a date to see its roles and times, and choose **Rota for this week** to open that week. **Today** returns you to the current week or month.

To see where you’re short of hours, choose **Year**. Compare **Required** with **Contracted** for each role and season. Only the days from today onwards count in the current season. Contracted hours already exclude holidays, even those nobody has booked yet. Use the arrows to check next year and **Today** to come back.

Before you assign more shifts, check **Each person’s year**. Extra hours turn amber at 90% of the limit and red above it. If you owe someone time off, the first date shown is the earliest deadline. It turns amber with four weeks left and red once it has passed. If someone on a part-time contract reaches full-time hours in a month, check the month shown in red.

Select the [counts of broken rules and wishes not kept](staff.md#rota-warnings) to see what needs attention for each person.

A shift shows the length of its break in grey. If the break doesn’t count as work, an 8 h 15 min shift with a 15 min break adds 8 h to the week.

In **Staffing needs**, open a block and add a note to **Setup time** or **Cleanup time**, such as “Bring the terrace in”. Both are part of the shift. A length marked ↳ follows the service hours. Choose a different length to override it. When you assign someone, the shift keeps its own copy. Edit that shift to change it. Once you publish, the person sees each note with its times on their schedule.

Choose **Role** to see who fills each slot or **Person** to check someone’s whole week. For one area, **Person** shows anyone with a shift there or a role needed there, including their shifts elsewhere. Your browser remembers both choices. You always publish the whole week.

If someone can’t work on Tuesday evening this week, switch to **Person**. Open **⋮** beside their name and choose **Add rule for this week…**. The dates already cover the week on screen. Choose **Cannot work**, select Tuesday, turn off **All day**, enter the hours and save.

If you can see pay, select an underlined staff cost to see the breakdown and who’s left out. Choosing an area limits the day and week totals to that area. To check someone’s whole week across all areas, open **Hours and cost this week…** beside their name.

Before assigning a shift, check the amber dates under the person’s name in **Person** to see when they need to take time off.

To start an empty week, choose **Copy previous week**. You get a draft for all areas, even if you’re viewing just one. It uses the published shifts, or the draft if nothing was published. Before publishing, check for gaps where someone is on leave, their account is inactive or their hours no longer fit that day.

To check staffing without leaving the week, Ctrl-click **Staffing needs** (Cmd-click on a Mac). In **Month**, you can do the same with a season or special day after selecting a date.

If the week, month or labour warnings fail to load, select **Try again** below the date controls.
If you're publishing the rota, retry in the open window. You can publish once the warnings load.

To open a saved shift in a draft week in another tab, Ctrl-click it (Cmd-click on a Mac). The new tab shows the week with the shift open.

Select an open slot to see who can fill it. To close the list, tap outside it or choose **Cancel** on a phone.

If you assign someone who’s on leave or already working at that time, Waitron asks you to confirm. You can save the shift. The warning stays on the shift card.

Open **Team** → **Contracts** → **Rule profiles**. Open the profile for your staff and expand **Notice of the rota**. Turn on the warning and enter 1 to 60 days. A draft warns about each shift that would get too little notice if you published today. If you change a shift’s hours or give it to someone else, the count starts again when you publish the change. You can still publish with a warning.

When you publish, you can review any warnings and each unfilled, partly uncovered or unneeded place. If there’s nothing to review, one press publishes the week.

If you are setting up staffing, follow the steps in **Week**.

- Add the roles you need under **Staff roles**.
- Open each person in **Users** and choose their staff roles.
- Choose **Staffing needs** to paint the current season's standard week. Set how many people you need for each role, area and time, and save it. Use the arrows in the editor to set another season. The setup card in **Week** opens the editor for the week you are planning.
- Open **Week**, put people into the slots and publish the rota.

For a special day, choose its date in **Month** and open its staffing editor. You can switch between **Opening hours** and **Staffing** in either editor. Close the editor to return to the week, month or Calendar view you opened it from.

If staffing or staff roles fail to load, select **Try again** in the editor.

On a special day, a date that follows its season shows the season’s staffing in faint blocks. Adding or changing a block gives the whole date its own staffing, starting with the blocks you see. Use the date’s **⋯** menu to **Follow the season** again or **Clear** staffing for that date. If you copy a date that follows the season, the selected dates follow their own seasons.

When special dates have different business-day starts, use the clock scale beside each date. **Copy to…** keeps the clock times of your blocks. If a block crosses the start on a selected date, remove that date from the selection and paint it separately.

Offer, accept and approve a swap before the shift starts. When you approve it, the published rota assigns the shift to the person who accepted it. Other offers for the shift disappear.

Before you approve a shift swap, open **Team → Approvals** and check the date and hours for each
shift in the request. A shift that ends the following day shows **(+1)** beside the end time.
You can see the same times before accepting an offer in **My schedule** on the till or dashboard.
While either week is being edited, **My schedule** shows **The rota for this shift is being
changed.** below the published date and hours.
**Accept** in **My schedule** and **Approve** and **Decline…** in **Approvals** return when both
shifts are published unchanged. If you manage the rota and save a change to either shift’s person
or hours, or delete either shift, the open swap disappears from both people’s schedules. This
also withdraws offers waiting for a manager’s decision.

To decline a request, choose **Decline…**, check the details and choose **Decline request**. You can give a reason. The person who asked will see it. For a shift swap, both people will see it.

In **Approvals**, check which shifts you’ll need to cover before you approve time off. For a holiday request, check how many days the person would have left if you approved it. Approval removes future shifts from the draft and published rota. Shifts that have started stay. You can’t approve a swap that gives someone a shift starting on an approved day off.

Approving time off also withdraws open swaps for the shifts it removes. If a colleague has already accepted one, decide that swap first.

## What a rota warning means {#rota-warnings}

Select the counts of broken rules and wishes not kept to see what needs attention for each person. A warning about hours or rest tells you where the limit comes from. Look for the person’s contract, the name of their rule profile or **Custom rule**.

In a draft week, select an underlined warning to open the shift or see the person’s hours for the week. If a warning lists several dates, select the date you want to check.

On your phone, a red dot marks a day with a broken rule. Select the counts above the shifts to check the whole week.

If someone finishes at 23:00 on Sunday and starts at 09:00 on Monday, they have 10 hours off. If their profile requires 12, check both weeks before you move a shift.

When you publish, review the whole week, even if you’re looking at one area. To keep the shifts as they are despite a warning, choose **Publish anyway**.

## Hours and breaks {#hours}

When you sign in, check the shift under your name if one appears. Choose **Clock in**, or
choose **I'm not working** to open the till without clocking in; that sign-in does not count as
using the till. If you sign in during a break, choose **End break** to resume, or **Not now** to open
the till; that sign-in counts as using the till.

If Waitron asks where you’re working when you clock in, choose your department. Choose **Both**
or **All** if you’re working in all the departments listed. If you move during your shift, open
**You** and choose **Department**. Your new choice counts towards tips from that minute.

If you add a forgotten shift, choose where you worked when Waitron asks.

If Waitron has questions about your times, **Check your times** appears when you choose
**Clock in**. Choose **That's right** if the clock-out Waitron added is right, or **Fix my hours** to
change or add a time. If Waitron asks about a time you used the till outside your clocked hours,
or a rota shift with no clock-in or clock-out, choose **I wasn't working** if you weren't: the
question closes and your hours stay as they are. If you were working when you used the till, **Fix my hours** keeps that time at the top and offers
only the changes that fit it: a shift's clock-in or clock-out, a separate shift, or, on a day with
no shift, a shift to add. If a manager proposes missing times, check them and choose **Accept** or
**Disagree**. Choose **Answer later** to clock in now; the questions come back at your next clock-in,
and until then your name in **More** and **My hours** in **You** show how many are waiting.

Use **Start break** and **End break** for a pause during your shift. Choose **Clock out** when your work ends, review your day and confirm. To leave the till while staying clocked in, use **Log out**.

Open **More**, choose your name, then choose **My hours**. Choose **Week**
or **Month** to compare your recorded time with the rota. Use the arrows beside the period to see
earlier or later dates, and **Today** to return to this week or month. Open a day to see its rota, recorded
times, and who added them. On the till, while a question is waiting, **My hours** opens on its day,
where you can answer it.

In the dashboard, open **My hours** from the account menu. Open **Check your times** above the period if you have questions to answer.
Use the arrows beside the period to see earlier or later dates, and **Today** to return to this
week or month.
Select a day to review it, then choose **Close** to return to the period.
Ctrl-click a day or **Fix my hours** (Cmd-click on a Mac) to open it in a new tab.
If **Export working-time record** is available, you can start an export with the period you’re viewing. For a single day, choose the same date in **From** and **To**.
If your hours or questions fail to load, select **Try again** in the open window or on the page.

On the till or dashboard, choose **Open totals** to see your tips for the month and how much time off and holiday you have left.

On the till or dashboard, choose **Fix my hours** on the day with a wrong or missing time. The window
shows that day's times: change any that are wrong and fill in any you missed. If you forgot to end a
break, fill in its empty **Break end**. If you forgot to clock a whole break, choose **Add a break**
under that shift's clock-out and enter when it started and ended. On a day with a rota shift, **Rota**
fills in that shift's times; select it again to put back the times the window showed when it opened.
If you’ve already sent one time for approval, fill in just the missing time.
Say why, then choose **Send for approval**. Open the same day to see the request. If the dashboard
says your hours changed, close the editor and choose **Fix my hours** again before sending. If a manager sends you a change, answer it in **Check your
times** or **My hours** on the till, or in the dashboard’s **My hours**.

## Approve finished days {#approve-hours}

On your till, open **More** and choose **Hours to approve** or **To approve**. The number shows how many requests, disputes
and finished days you can act on from the till. To change hours, choose **Edit** on a request or open a row under
**Finished days**. If the day opens for approval, choose **Edit** to change the times. Use **Add a break** inside its shift or **Add a shift** below the list. If a
break has no end before its shift's clock-out, fill in its empty **Break ended**. A time
marked **(+1)** is on the next day. You can change its date in the same row. Check the new total,
enter **Why**, then choose **Save and send to** the worker.

Under **Disputed**, compare the clocked times with the proposal and the worker’s reply. Without a clock-out, you can’t keep an unfinished shift. Choose **Keep as clocked** or, if nothing was clocked, **Count no hours**. To accept the worker’s times, choose **Take Ana’s hours** when offered. To send a new proposal, choose **Propose other hours to Ana…**.

To take back a change before the worker answers, open the day in the dashboard’s **Hours** and choose **Withdraw change**. If you also changed the department of a clocked shift, that change stays. You can change it back in **Edit**.

Before you approve a request, compare **Asks for**, **Clocked** and **Rota**. Check the breaks under each shift. If the times look the same, a different break can explain the change in hours.

If your venue has several departments, you can review a finished shift and change **Department** for the whole shift or choose
**Add a change of department** and enter the time you moved. You can select several departments.
If you change only departments, **Save** leaves the clocked times alone and sends nothing to the worker. If you also change times,
the department changes take effect immediately and the worker gets the proposed times.
Download the accountant’s workbook again if the correction affects a month you already sent.

In the dashboard, open **Team** and choose **Approvals**. Check the number beside **Team** to see how many decisions are waiting for you, including finished days. When you open **Team**, the number moves to **Approvals**.
If you also manage the rota, you’ll see shift swaps and absences here too.
Choose **Approve** or **Decline…** on a request under **Hours**. For a dispute, use the same choices as on the till.
To change the times, choose **Edit** on a request or open a row under **Finished days**. If the day opens for approval, choose **Edit** to change the times. The whole day opens: change the times, add a reason
and check the new worked total, then choose **Save and send to** the worker. The worker can accept
or disagree at their next sign-in.

If **Hours** or **Approvals** fails to load, choose **Try again**.
If you see **Try again** in a correction after sending it, it checks whether the box received
your proposal without sending it again.

In the dashboard, Ctrl-click a row under **Finished days** (Cmd-click on a Mac) to open the day
in another tab and keep your place in the list. The same shortcut works on **Edit** on a request
and **Propose other hours** on a dispute, and on **Open day to propose a change** after you choose a worker and date. In the new
tab, the day opens over **Approvals**.

To change a day nobody asked about, choose the **Worker** and the **Date** below the lists, then
**Open day to propose a change**. A shift that started that day with no clock-out shows an empty
**Clocked out** time. Fill it to close the shift, or leave it empty to send no clock-out. If you
choose your own name, change your hours in **My hours** instead.

Under **Finished days**, days with no hours or at least an hour more or less than the rota come first.
Open each one and choose **Approve**. To change another person’s times, choose **Edit**.
When you compare a shift with the rota, count from the first clock-in to the last clock-out, including breaks. If three ordinary days remain, choose **Approve the other 3** to approve them together. If the list changes
while you review it, check the refreshed times before approving again. Open **Hours** to see changes
that are waiting for a worker’s reply.

To check the status of each day in an export, look for **Day approval** in the PDF or the
**day-approvals** rows in Excel. The total includes recorded hours while approval or a dispute is
open.

## Hours owed {#hours-owed}

To compare each person’s hours with their contract, open **Hours** and choose **Totals** if you see both tabs. For the current month, the difference includes the remaining shifts on the published rota. If you’ve published only the first week, the shortfall can look large.

In Spain, take a November with two public holidays and no leave. For a 40-hour week, count 40 ÷ 7 hours per calendar day and subtract 40 ÷ 6 hours per public holiday. That gives 30 × 40 ÷ 7 − 2 × 40 ÷ 6, or 158 h 6 min.

To give someone time off, plan fewer hours. You don’t need to mark the time off. If the shorter month will use up time off, you can see how much will remain once you’ve published the rota to the end of the month.

At close, a short month uses up the time off due first. If you owe 4 hours and the person works 6 hours less than agreed, they have 2 hours to make up. Extra hours go towards those first. Open their balance to check the deadline. With 12 months, they have until the end of next November to make up a November shortfall. Any hours still short lapse then or when the contract ends. Waitron takes nothing off pay.

Unused holiday days carry over into the next year. In Spain you can only add them to payroll once the contract ends.

**Pay or time off?** Choose a person in **Totals** to see what you owe them. **Add to payroll…** puts hours on the payroll for the oldest open month. If the contract has ended, you can also add unused holiday days. Until that month closes, you can use **Remove** to take an entry off the payroll. **Keep as time off** leaves the hours for the person to take as time off.

If someone comes back early, choose **Change…** beside the booked holiday. Set **Last day** to their last day off. To cancel the whole holiday, choose the option to cancel all the days and confirm. The person sees the change in **My schedule**. If they need a shift that approval removed, add it back to the rota.

Check each date before you plan time off. Extra hours from the same month can have different deadlines. Before you save, an amber warning means this payment brings a full-time person’s paid extra hours to at least 90% of the yearly limit. Red means it goes over. You can still save.

If the balance is wrong, choose **Correct…**, enter the new total and give a reason. To change 9 hours to 12, enter 12. If the contract is still active, set a date for the person to take the extra 3 hours off. For holidays, enter the days left for each year you want to change. The person sees your reason in **My hours**.

In **Rota**, choose **Person** and open the menu beside the person’s name in a week that includes the leave. Choose **Change sick leave…** to bring the last day forward or cancel all the sick leave. The same menu lets you change a holiday, leave or unpaid leave, even in a published week.

## Download for payroll {#payroll-download}

To send the month to your payroll office, choose **Download for payroll (XLSX)** in **Totals**. Until the month closes, the button says **Download for payroll so far (XLSX)**.

The figures can still change while the month is open. The file shows hours worked, contract hours, differences, night and public holiday hours, extra hours and holiday days on payroll, and balances. It includes tips if you can view and export reports. Hours are decimals. For example, 12 h 20 min appears as 12.33. The file has no wages. Waitron pays nobody.

## Close monthly hours {#monthly-hours-close}

In **Days**, use the arrows beside the month to move between months, and
**Today** to return to the current one. Check the closing date, then review the selected month's unresolved hours. For an overnight
shift, look in the month when the shift started.

**Everyone** opens with **Only differences** on. Turn it off to see shifts that match the rota too.
Choose a person to compare worked and planned hours and see every day through today, even days without a shift.
**Hours** compares each shift with the rota. It marks no-shows and shifts that are not on the rota. It marks a shift as **Not on the rota** only if the person who worked it has a published shift that month. It also marks arrivals at least 10 minutes late, departures at least 10 minutes early and shifts at least 10 minutes longer than planned. Breaks don’t count as differences.

Open a day in **Hours** to check the times.
If the day has finished and the times are right, choose **Approve**. Choose **Edit** to propose a change. Ctrl-click the day or **Edit**
(Cmd-click on a Mac) to open it in another tab.
Decide requests and disputes in **Approvals**.

If your account has an email address and [email is set up](email.md#set-up), you receive a reminder
the day before close when the month has missing times to check or requests waiting for review.
Open **Hours** from the email and check that the month matches the reminder.

If you have **Manage backups, updates and certificates**, choose **Change** beside the closing date. In **Venue settings**, under **Venue**, choose **Edit** on **Staff hours**. Use − or + to change **Working days before the month closes**, or type the number, then choose **Save**. The default
gives you three working days to check the hours. Weekends and public holidays on the venue's calendar
do not use up that time. Set it to zero to close when the venue’s day changes on the first of the next month.

If you correct hours after the month closes, choose the person to see the total at close and how much you’ve added or removed since.

To update figures you have already sent for an earlier month, export the whole first month
that closes after the change. Look for **Adjustments from earlier months** in the PDF or
the **adjustments** rows in Excel. Positive minutes increase the earlier total. Negative
minutes reduce it.

After closing, check the [payroll download](staff.md#payroll-download) for the next month for changes to earlier extra hours. You can still correct [hours owed](staff.md#hours-owed).
