# Going live

A Preparation box does not change into a live one. To open the real restaurant, export the setup you practised with, import it on an empty box and start selling there. Do it at a time when you are closed.

## Before you start {#before-you-start}

Have these ready:

- An empty box. If you have only one box, you can [reset it](servers.md#reset-this-box) after you download the export. Its practice data is then gone, and its tills stop until you pair them again.
- The tax agency certificate file and its passphrase. See [Choose a certificate that setup can use](aeat-certificate.md).
- Your mail server’s name, username and password. The export does not carry them. See [Set up a mail server](email.md#set-up).

Before you go on, keep a full backup of the Preparation box and its [recovery pack](backups.md#recovery-pack) somewhere else. With both, you can [restore the backup](backup-recovery.md#source) on an empty box and start again.

- **If you have never set up backups:** open **System → Box status**, choose **Shut down this box** and confirm with your password. Choose **Download checked backup**, then **Cancel and resume work**. The box does not sell until you do.
- **Otherwise, or if there is no Shut down this box button:** make sure [scheduled backups](backups.md#archives) are on and go to off-box storage. In **Backups**, choose **Back up now** and wait until the page shows the new copy off the box.

Cloud may refuse to connect the new box, for example with **This request is unavailable.** This can happen if the Preparation box has a backup location saved in Waitron Cloud, even with those backups turned off. The venue then cannot be connected yet, and its online menus stay on the Preparation box. If that box is connected to Cloud, use a second box instead of resetting it: after a reset, its menus stay closed until the new setup is connected.

## Export your setup {#export}

On the Preparation box, finish your changes, then download a [configuration export](backups.md#configuration-export). Later changes on that box are not in the file.

If the box is connected to Waitron Cloud, download the export while it is still connected and before any reset. Only then does the file keep the web address in your menus’ printed QR codes. Leave the Preparation box switched on so its menus stay open until you connect the new box.

The export leaves out sales, paired devices and the printer each one uses, card provider details, mail server details, the connection to Cloud and backup settings.

## Set up the new box {#set-up}

**One restaurant at a time.** If several restaurants share a tax ID, do not set up a box while another of their boxes is being set up or restored, is taking over from its main box or is [recovering from an invoice identity conflict](box-status.md#invoice-conflict). Open the setup page only when that box has finished. If the page was already open by then, reload it and fill it in again, or wait three minutes after the other box finishes before you choose **Provision this box**. Otherwise two boxes can use the same invoice numbers, and the tax agency refuses one restaurant’s invoices.

Connect the new box to the venue’s network and switch it on. While the Preparation box is on, `waitron.local` may open that one, so use the address with numbers that the new box’s screen shows, such as `http://192.168.1.21/setup/trust`. A box you have reset still opens at `waitron.local`.

The new box’s certificate page may say “If this venue already uses Waitron for real sales, do not install this certificate.” Sales on your Preparation box are for practice. Check that the address belongs to the new box, install its certificate and continue.

Choose **Start a new restaurant**. If setup has found the Preparation box, it offers **Join it as a spare** first: do not choose that. **Start a new restaurant** is below it, under **Other choices**. Switch on **I understand this cannot be undone** and confirm. From then on, this box sends every sale to the tax agency.

Under **Import a configuration**, choose the file, enter its passphrase and choose **Review configuration**. Choose **Same tax ID** if the same business will issue the invoices, or **New tax ID** if another business will. Then fill in your account, check the venue details, add the certificate, enter your mail server and choose **Send test message**. Check the summary, choose **Provision this box** and keep the page open until it finishes. If it asks whether the time is correct, check it and answer.

Save the new [recovery pack](backups.md#recovery-pack). The Preparation box’s pack does not open the new box’s backups.

## If the Preparation box used Waitron Cloud {#connect-cloud}

Skip this section if you have never connected to Cloud. It applies if you chose **Same tax ID** and downloaded the export while the Preparation box was connected. Otherwise the printed QR codes do not carry over, and the new box connects to Cloud as a new venue.

Leave the imported menus as they are until the new box is connected. Those that were online keep their printed QR codes.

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

- **Menus:** the menus you published in Preparation arrive published, with the same prices, and scheduled versions stay scheduled. Once a till is paired, check them in **Point of Sale**. If one is still unpublished, open it in the dashboard, choose **Review and publish**, then **Publish now**.
- **Opening hours:** open **Calendar** and check the hours in all four [seasons](opening-hours.md#seasons). Unless you changed them in Preparation, they are 10:00 to midnight, every day.
- **Printers:** USB, Bluetooth and network printers stay switched on or off as they were. If the new box is a different machine, plug the USB printers into it and pair the Bluetooth ones again. Follow [After importing a configuration](printers.md#after-import), which also covers print agents on other devices and office (A4) printers. Then check in **Prep stations** that every station has a printer or a screen. A dish sent to a station with neither does not reach the kitchen. Last, open **Printers** and choose **Print test page** in the row menu of each printer you use.
- **Devices:** on every till, phone and tablet, [install the new box’s certificate](table-service.md#certificate-trust) and [pair it](devices.md#add-a-device). Then check in **Devices** which printer each till uses. If you reset the same box, its certificate has not changed, so you only need to pair them.
- **Staff:** except for yours, imported accounts cannot sign in yet. In **Users**, choose **Enable and send invitation** from each person’s **⋮** menu. See [Account access](staff.md#account-access).
- **Cards:** [set up your card provider](modules.md#set-up) and add your card readers.
- **Bank account:** if you chose **New tax ID** and close bills as a deferred payment, [enter the business’s bank account](table-service.md#business-details).
- **Time:** if the till says payments are waiting for the box’s time, [confirm it](box-status.md#clock-waiting).
- **Backups:** open **Backups** and check that [backups are on](backups.md#archives). A backup from the Preparation box restores a Preparation box, not your real restaurant.
