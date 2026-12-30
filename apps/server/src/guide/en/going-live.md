# Going live

When you have finished practising, your Preparation box becomes the real restaurant from the Dashboard. Your products, tables, tills and staff stay, and everything you sold for practice goes. Do it while you are closed, because the tills stop while the box restarts.

If the box is connected to Waitron Cloud, it stays connected. Your menus’ printed QR codes stop working while the box restarts and reconnects, then open the same menus again.

## Before you go live {#before-you-start}

Only an administrator whose account has an email address can go live. Waitron cannot go live in safe mode. Choose **Go live** in the bar at the top of the Dashboard.

The page shows the legal name and tax ID that your invoices will carry, and the certificate that sends your sales to the tax agency. If the name or the tax ID is wrong, choose **Change** and type the correct one. If the box has a certificate, a new tax ID needs **Validate certificate** before you save. If the installed certificate belongs to a company with another tax ID, choose **Replace certificate**, open your own and type your tax ID there. To use another certificate, choose **Replace certificate**, or **Install certificate** if the box has none. They all open [the window you know from Venue settings](aeat-certificate.md#dashboard-check). If the box cannot use its certificate, the page says why, and **Go live** appears once you have installed one that works.

**Restaurants that share a tax ID.** On the page, switch on **Another venue uses this same tax ID** and enter up to 6 letters or digits in **Invoice numbers start with**, such as B2. If you already entered them in Preparation, they are filled in. Use different ones for each restaurant; only one of them can leave the switch off. Otherwise two boxes can use the same invoice numbers, and the tax agency refuses one restaurant’s invoices. If Waitron Cloud finds another venue in your account with the same tax ID, the page switches this on for you. It warns you if that venue already uses your letters or if you both leave the switch off. The check misses venues in other accounts and depends on a reply from Waitron Cloud. It can also miss matching letters if another venue is still in Preparation and hasn’t pressed **Go live**, or if a live box hasn’t reported its letters yet. Check what you typed before you choose **Go live**, because you cannot change it once the box is live.

**Restaurants with the same letters, or with none.** Take them live one at a time. Do not choose **Go live** on one box while another of their boxes is going live, is being set up or restored, is taking over from its main box or is [recovering from an invoice identity conflict](box-status.md#invoice-conflict). Open the **Go live** page only when that box has finished. If the page was already open by then, reload it.

## What is deleted and what stays {#what-stays}

All sales, open orders, bookings, hours worked and purchases from Preparation are deleted for good, including future bookings. If you may want to look at them again, [download a backup](backups.md#download) first and keep it with its [recovery pack](backups.md#recovery-pack). It restores a Preparation box, not your real restaurant.

These stay:

- Your products, menus, tables and opening hours.
- Your users, with the same passwords, PINs and passkeys, and the rota from today on. Everyone except you signs in again.
- Your tills and printers. You do not need to pair them again.
- Your SumUp card readers.
- Your mail server and backup settings.

**Stripe does not stay.** If you use it, your card readers stop working until you [set up Stripe again](modules.md#set-up) and add them.

## Go live {#go-live}

Tick **I understand this cannot be undone**, choose **Go live** and confirm it is you if asked. From then on, the page shows three steps:

- **Checking your certificate with the tax agency**.
- **Setting up the live restaurant**. The box prepares its invoice numbers from the moment you open the **Go live** page. If you choose **Go live** sooner than about two and a half minutes after that, this step waits for the rest. Anything the tills sell meanwhile is still practice, and is deleted too.
- **Restarting the box**. The tills work again when the box is back.

Keep the box on and the page open. If you do close it, the box carries on: choose **Going live** in the bar at the top of the Dashboard to see how far it is.

If the box cannot check its time over the internet, the page shows its time beside your device’s. If both are right, choose **Confirm the time**. In that case, the two and a half minutes start when you choose **Go live**.

When the page says that your restaurant is live, every sale is real and is sent to the tax agency.

## Save the recovery pack {#save-pack}

Choose **Next: recovery pack** straight away, then download, print or copy the pack. You need it to open your backups, so keep it somewhere safe, away from the box. Keep the pack you had in Preparation too, because it opens your earlier backups. Then choose **Go to Dashboard**.

If you left without saving it, open **Overview** and, under **Still to do**, choose **Download a new recovery pack**. The same list shows what else is missing, such as connecting Stripe.

## If it fails {#if-it-fails}

Nothing from Preparation is lost, and the page says why if the box knows. Choose the button it offers for that cause or **Start again**, or choose **Go back to Preparation** to carry on practising. If the box had already stopped the tills and could not open them again, they cannot sell until you choose **Go back to Preparation**.

If the tax agency refused your certificate and you think it would accept it now, choose **Validate certificate**, beside it on the **Go live** page, to ask again.

If the box restarts but the live restaurant does not open, the box shows a page of its own. If it offers **Go back to Preparation**, choose it and enter an administrator’s email and password or the master key. If it says that the change between Preparation and Live did not finish, choose **Try again**. Once the live restaurant has opened, there is no way back.

## Go live on another box {#another-box}

Use this way if the real restaurant will run on a different machine. You export the setup you practised with, import it on an empty box and start selling there. Do it at a time when you are closed.

Have these ready:

- An empty box. If you have only one box, you can [reset it](servers.md#reset-this-box) after you download the export. Its practice data is then gone, and its tills stop until you pair them again.
- The tax agency certificate file and its password. See [Choose a certificate that setup can use](aeat-certificate.md).
- If you use your own mail server, have its name, username and password ready. The export does not carry them. See [Set up a mail server](email.md#set-up).

Before you go on, keep a full backup of the Preparation box and its [recovery pack](backups.md#recovery-pack) somewhere else. With both, you can [restore the backup](backup-recovery.md#source) on an empty box and start again.

To make that backup, [download it](backups.md#download) from the Preparation box’s Dashboard and keep the file on another device.

Cloud may refuse to connect the new box, for example with **This request is unavailable.** This can happen if the Preparation box has a backup location saved in Waitron Cloud, even with those backups turned off. The venue then cannot be connected yet, and its online menus stay on the Preparation box. If that box is connected to Cloud, use a second box instead of resetting it: after a reset, its menus stay closed until the new setup is connected.

## Export your setup {#export}

On the Preparation box, finish your changes, then download a [configuration export](backups.md#configuration-export). Later changes on that box are not in the file.

If the box is connected to Waitron Cloud, download the export while it is still connected and before any reset. Only then does the file keep the web address in your menus’ printed QR codes. Leave the Preparation box switched on so its menus stay open until you connect the new box.

The export leaves out sales, paired devices and the printer each one uses, card provider details, mail server details, the connection to Cloud and backup settings.

## Set up the new box {#set-up}

**Restaurants that share a tax ID.** On **Your venue**, switch on **Another venue uses this same tax ID** and enter up to 6 letters or digits in **Invoice numbers start with**, such as B2. Use different ones for each restaurant; only one of them can leave the switch off. Otherwise two boxes can use the same invoice numbers, and the tax agency refuses one restaurant’s invoices. Setup cannot check this for you: check what you typed before you choose **Provision this box**, because you cannot change it once the box is live.

**Restaurants with the same letters, or with none.** Set them up one at a time. Do not set up a box while another of their boxes is being set up or restored, is going live, is taking over from its main box or is [recovering from an invoice identity conflict](box-status.md#invoice-conflict). Open the setup page only when that box has finished. If the page was already open by then, reload it and fill it in again, or wait three minutes after the other box finishes before you choose **Provision this box**.

Connect the new box to the venue’s network and switch it on. While the Preparation box is on, `waitron.local` may open that one, so use the address with numbers that the new box’s screen shows, such as `http://192.168.1.21/setup/trust`. A box you have reset still opens at `waitron.local`.

The new box’s certificate page may say “If this venue already uses Waitron for real sales, do not install this certificate.” Sales on your Preparation box are for practice. Check that the address belongs to the new box, install its certificate and continue.

Choose **Start a new restaurant**. If setup has found the Preparation box, it offers **Join it as a spare** first: do not choose that. **Start a new restaurant** is below it, under **Other choices**. Switch on **I understand this cannot be undone** and confirm. From then on, this box sends every sale to the tax agency.

Under **Import a configuration**, choose the file, enter its passphrase and choose **Review configuration**. Choose **Same tax ID** if the same business will issue the invoices, or **New tax ID** if another business will. Then fill in your account, check the venue details and add the certificate. If you use your own mail server, enter its settings and choose **Send test message**. Check the summary, choose **Provision this box** and keep the page open until it finishes. If it asks whether the time is correct, check it and answer.

Until the box can [send email](email.md#set-up), print receipts and invoices. Staff invitations and password resets cannot go out by email.

Save the new [recovery pack](backups.md#recovery-pack). The Preparation box’s pack does not open the new box’s backups.

## If the Preparation box used Waitron Cloud {#connect-cloud}

Skip this section if you have never connected to Cloud. It applies if you chose **Same tax ID** and downloaded the export while the Preparation box was connected. Otherwise the printed QR codes do not carry over, and the new box connects to Cloud as a new venue.

The imported menus that were online keep their printed QR codes, unless you delete them or change their address.

The last step, **Connect this venue**, cannot be undone. When you choose it:

- The Preparation box loses its access to Cloud.
- Its backups in Waitron Cloud are deleted after 30 days.
- Your menus’ QR codes stop working for a few minutes. Then they open the new box’s menus.

On the new box, open **System → Cloud services**, choose **Connect to Cloud**, then **Open Cloud**. Sign in with the Cloud account that owns the venue, check that Cloud shows the right venue and choose **Approve this venue**. If Cloud asks you to verify your identity, choose it again afterwards.

Back on the box, choose **Check connection**. Check the business, then choose **Connect this venue**. After a few minutes, scan a printed QR code with a phone to see that the menu opens. The box may go on saying for a short while that the public address is not ready.

About a minute later, if the Preparation box is on and has internet, its **Cloud services** page says **This restaurant now sells on another box.** Its tills show [the same notice](till-notices.md#notices).

## Switch off the Preparation box {#switch-off}

Skip this section if you reset your only box.

The tills paired with the Preparation box still take practice sales, even after the new box is live. If the new box has taken over its Cloud connection, they show the notice above. Otherwise, the order screen does not say so. In both cases, **Cash** and **Other card machine** show **Preparation** beside the title. The receipt is always marked as a test document. Those are not real sales and do not reach the tax agency. Switch that box off before you pair any till with the new one, and leave it off. A few minutes later, `waitron.local` opens the new box.

## Before the first real sale {#before-first-sale}

Work through this list in the new box’s dashboard.

- **Menus:** the menus you published in Preparation arrive published, with the same prices, and scheduled versions keep their date. In **Menus**, look for any marked **Unpublished**: the tills do not offer those. Open each one you want to use, choose **Review and publish**, then **Publish now**.
- **Opening hours:** open **Calendar** and check the hours in all four [seasons](opening-hours.md#seasons). Unless you changed them in Preparation, they are 10:00 to midnight, every day.
- **Printers:** USB, Bluetooth and network printers stay switched on or off as they were. If the new box is a different machine, plug the USB printers into it and pair the Bluetooth ones again. Follow [After importing a configuration](printers.md#after-import), which also covers print agents on other devices and office (A4) printers. Then check in **Prep stations** that every station has a printer or a screen. A dish sent to a station with neither does not reach the kitchen. Last, open **Printers** and choose **Print test page** in the row menu of each printer you use.
- **Devices:** on every till, phone and tablet, [install the new box’s certificate](table-service.md#certificate-trust) and [pair it](devices.md#add-a-device). Then check in **Devices** which printer each till uses. If you reset the same box, its certificate has not changed, so you only need to pair them.
- **Staff:** except for yours, imported accounts cannot sign in yet. First check that the box can [send email](email.md#set-up). In **Users**, choose **Enable and send invitation** from each person’s **⋮** menu. See [Account access](staff.md#account-access).
- **Cards:** [set up your card provider](modules.md#set-up) and add your card readers.
- **Bank account:** if you chose **New tax ID** and close bills as a deferred payment, [enter the business’s bank account](table-service.md#business-details).
- **Time:** if the till says payments are waiting for the box’s time, [confirm it](box-status.md#clock-waiting).
- **Backups:** open **Backups** and check that [backups are on](backups.md#archives). A backup from the Preparation box restores a Preparation box, not your real restaurant.
