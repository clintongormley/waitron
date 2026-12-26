# Card readers

Open **Card readers** in **Hardware** to see every reader and whether it is working. An amber dot
in the **Battery** column means 20% or less, so charge that reader. If a reader's
battery percentage is missing, check its charge on the reader itself.

When both lists lose their connection to the box, **Try again** reloads Card readers and Other card machines together.

Click a reader's row to edit it: rename it or turn on **Prints its own slip**. **Used by** lists
the devices where it was chosen on the device and the device profiles that list it; choose
**Change in Device profiles** to change which profiles use it.

To edit a reader in a new tab, Ctrl-click its row or **Edit…** in the **⋮** menu
(Cmd-click on a Mac). To check its status in a new tab, Ctrl-click **Details** in the same menu.

To let staff pick a reader up by scanning it, choose **QR label…** in its menu and stick the label
on it. In Chrome on an Android phone, **NFC sticker…** writes a sticker they tap instead.

## Connect your card provider {#connect-provider}

Card readers take payments through your card provider's account, SumUp or Stripe, so connect it
before you add readers. Until one is connected, **Card readers** offers **Connect a card
provider** in place of **Add a card reader**. Choose it, select your provider's row, enter its
credentials and choose **Save**. For SumUp, enter your **API key**; if the key covers more than one
merchant, choose one under **Merchant**. Saving takes you back to **Card readers**. More in
[Set up a card provider](modules.md#set-up).

## Practise a card payment {#demo-card-reader}

On a Demo or Prepare box, start a card payment at the till. On the **Demo card reader**, choose
**Approve**, **Decline** or **No answer**. The box simulates the payment. Choose **Cancel payment**
to return to Pay before sending anything.

To practise checking an unanswered payment, choose **No answer**. In the Dashboard's **Payments**,
choose **Check with provider** and confirm. This ends the practice attempt without recording a charge.

## Test a SumUp reader {#test-sumup}

On a Prepare box, choose **Test…** in the reader’s **⋮** menu. **Charge €1.00** takes real money
when you tap your card. Waitron then requests a refund. SumUp may keep a fee.

Closing the window leaves the test running. Choose **Test…** again to see the result. Wait for
the refund before restarting the box. A restart clears the result and can interrupt the refund.
If the charge or refund is uncertain, check your SumUp account before testing again.

## Add a reader {#add-reader}

Choose **Add a card reader** beside the title. If more than one provider is connected, choose one
first. The list shows the readers on your provider's account:

- A reader **not in Waitron yet**: change its name if you like and choose **Add**.
- A reader marked **Removed or switched off**: choose **Add** to bring it back.

If your reader isn't listed, choose **Pair a new reader**. For a SumUp Solo, follow
[Pair a new SumUp Solo](card-readers.md#pair-sumup). With Stripe, **Pair a new reader** asks for
the reader's **Reader ID** from Stripe, which starts with `tmr_`.

After you add a new reader or bring back a removed one, Waitron asks which device profiles take
card payments on it. A new reader starts with every profile ticked that can take its payments; one
brought back starts with none. Tick the ones you want and choose **Done**, or **Add another
reader** to save and go back to the list; untick them all to leave it on none. You can tick
profiles with **Takes cards on a connected card reader** switched on.

To choose a reader for one device, open **Devices** in **Hardware**, click the device's row and
set its **Card reader**.

## Pair a new SumUp Solo {#pair-sumup}

A Solo that isn't on your SumUp account yet is paired with a code the reader shows. Pairing
switches off its standalone use.

In **Add a card reader**, choose **Pair a new reader**. On the Solo, log out, then open
**Connections**, then **Cloud API**, then **Connect**, and it shows a code. In **Pair a new SumUp
reader**, type a **Name** and the code in **Pairing code**, then choose **Pair**. Once the Solo
confirms, Waitron asks which device profiles take card payments on it, as in [Add a reader](card-readers.md#add-reader).

## Offline or Unknown {#offline-unknown}

**Status** shows **Online**, with a green dot, when your card provider reports the reader
connected, and **Offline**, with an amber dot, when it reports it isn't. **Unknown**, with a grey
ring, means Waitron couldn't get the reader's status from the provider. Statuses update every
minute.

For an **Offline** reader, check that it is switched on, charged and connected. **Details** in a
reader's menu shows when the provider last saw it, how it connects and who carries it, where known,
and **Check again** there asks the provider again.

A reader marked **Unavailable** or **Unpaired** is switched off and takes no payments; see [Delete](card-readers.md#remove).

## Delete {#remove}

Find the reader and choose **Delete…** in its menu. The confirmation shows what happens at your
provider and which devices and profiles stop using the reader. Choose **Delete**. With SumUp
connected, this also takes the reader off your SumUp account. A Stripe reader, or a SumUp reader
while SumUp isn't connected, stays registered at the provider.

If the reader is taking a payment, it can't be removed yet.

If the provider doesn't confirm the removal, the reader stays listed as **Unavailable** and takes
no payments.

To use a removed reader again, choose **Add a card reader**. A reader still on your provider's
account is listed as **Removed or switched off**: choose **Add**, then tick its profiles again. A
device that had chosen it needs it chosen again in **Devices**. A SumUp reader taken off your SumUp
account needs [pairing again](card-readers.md#pair-sumup).

## Other card machines {#other-card-machines}

Under **Other card machines** on **Card readers**, list each card machine that doesn't connect to
Waitron, so staff can record its payments by hand at the till. Choose **Add a machine**, give it a
name and choose **Where its payments go**: **SumUp account** or **Another bank**. Then choose
**Save**. To take a machine off the list, choose **Remove** beside it, then **Save**. At the till,
staff record these payments as in [Use another card machine](table-service.md#outside-card).
