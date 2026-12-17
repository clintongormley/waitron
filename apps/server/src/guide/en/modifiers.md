# Reuse choices across your products

When several dishes offer the same additions, or the same preparation choice, build the list once in
**Extras** or **Options** under **Products and menus** and attach it to each product.

Select a saved list's row to edit it. To keep your place in the library, Ctrl-click the row,
**Edit…** in its menu or **Edit list** after opening the count under **Used by** (Cmd-click on a Mac).
You can also right-click the row to open the editor in a new tab or copy its address from the browser’s menu.

## Choose between extras and options {#kinds}

Open **Extras** and choose **Add extras list** for products you want to charge for separately.
Open **Options** and choose **Add options list** for choices the kitchen needs to see.

Use **Extras** for things a diner adds to a dish. **Add a product** lets you pick an existing product
or choose **New product…** to create one while you work on the list. Save the product to add it to
your draft, then save the list. The product starts on no menu. If it has active variants, pick the
one you want to add, for example **Wine (Glass)**.

Each entry takes its names, tax treatment, allergens, dietary labels and picture from the product.
What you set on the entry is the terms of the
offer: **Maximum quantity**, how many of it one dish may take (1 means "one or none");
**Preselected**, whether it starts chosen; and **Price**, what one pick costs.
Press − from 2 to 1 and then to an empty box to remove the item's limit. The ∞ placeholder marks
that empty value. The list's **Maximum choices** still limits the total picks when you set one.
For a product sold in any unit except Each, also enter the **Portion** that one pick adds, in the
product's own unit. A product counted as Each always adds one. Type a price to set it for this
portion, or leave it blank to use the amount shown from the product's price. If a number is
highlighted when you leave it, correct it before you save. In **Number of choices**,
leave **Minimum choices** blank to make the list optional. Leave **Maximum choices** blank for
**No limit**. Use − and + or type a number. Press − on 1 to clear a choice limit.
To move an extra, drag the handle to the left of its name and release it at the dashed box.
You can also focus the handle and use the up and down arrow keys.

Use **Options** when the diner picks exactly one option, such as a cup or a glass. An option carries
names and nothing else: no price, no tax treatment and no allergens. Each option has its own
**Available** switch, and while any option is available, one of them is always the **Default** once the list is saved (the editor picks the first available
option when you open a list that has none).

To add an option, type its name in **New option** and press Enter or select **Add**. To change its
names or availability, select its row or choose **Edit** from its menu. Select **Done** to apply
the change to your draft, then **Save** on the list to store it. Use the handle to move an option,
or select **Delete** in its menu to remove it.

Hold Ctrl (Cmd on a Mac) as you click a saved option’s row or **Edit** to open the saved
option in another tab, over its list in **Options**. The new tab shows the saved names and
availability.

## Name a list and decide whether it is active {#names}

Give the list a staff name in plain text — what you and your staff call it. A **Prep station name**,
directly under it, and a **Customer-facing name**, with one field per language, are both
optional and fall back to the staff name when you leave them blank. On a receipt, an options
list's and an option's new answers keep the main language's text, falling back independently
to their staff names when it is blank. Text in another language alone does not fill it.
Previously recorded answers keep their saved names, except as
[the till section](modifiers.md#till) describes; an extras list's own customer-facing name is not
printed anywhere today. While a name is blank, its field shows, in place of the blank, the name it
falls back to.

In an options list and each option's own window, you see **Name**, then **Prep station name**, then a
plain **Customer-facing names** heading with every language's field already shown. You can compare
and edit the names without opening a section. An extras list keeps its customer-facing names in a
folded section. Open **Customer-facing names** to see the value a blank field follows, marked with
an arrow, or to enter a name. The closed line shows only the names you entered. See
[languages](content-and-images.md).

Each list has an **Active** switch, and the list reads **Active** or **Disabled** on
its page. An active list needs something to answer it with, so the form refuses to save an
active extras list with no products on it, or an active options list with no available option. It
tells you to add one (or, for options, add or enable one), or to disable this list.

A **Default** seeds a new selection once. Changing it does not change an order you already started.
While your preferred option is sold out, the first available option is preselected instead.
Put the preferred option back on sale to use it again. Deleting it leaves the first available
option preselected. An extras entry is either preselected or not; there is no starting quantity to set.

To make the replacement choice your preferred option while the old preference is sold out, first
put the old preference back on sale and save. Then choose the new default and save again.
Finally, mark the old preference sold out again and save.

## Attach a list to a product {#attach}

Open the product in **Products** and use its **Extras and options** group, below the variants. One control
adds either kind, and the group holds both kinds in a single ordered list; each row shows the list's staff name and which kind it is. Drag a row by the handle at its start to move it,
or focus the handle and use the up and down arrow keys. That same control lists extras lists under
an **Extras** heading and options lists under **Options**, and each group starts with its own choice
to make a new one, **Add extras list…** or **Add options list…**, so you can build a list without
abandoning the product you are editing.

If the dish's unit prevents extras, this group tells you before you attach a list.

Every menu offer carries the product's extras and options lists in the order you set here.
An extra uses its list entry's price per portion when you set one. With the price blank, its
portion multiplied by the product's unit price sets the price per pick, rounded once to a cent.
For every unit except Each, enter the amount one pick adds to a dish. An Each extra adds one.
Publish each menu to make these changes available on the till.

## See what uses a list {#used-by}

**Used by** counts the products carrying the list. Select the count to see and search those
products. In that window, choose **Edit list** to change the list. To open **Used by** in a
new tab, Ctrl-click the count (Cmd-click on a Mac). An unused list reads **Not used**.

If you have access to **Products**, select a product to open its editor. Back returns you to **Used by**. To keep the list open, Ctrl-click the product (Cmd-click on a Mac).

## Deleting a list detaches it, and nothing refuses the delete {#deleting}

Deleting a list removes it from every product carrying it. The confirmation dialog lists those
products before you confirm. Deleting cannot be undone.

**You can delete a list while orders are open.** The delete
changes nothing on an open order by itself: an extras pick is its own order line, and an options
answer is stored as the wording that was chosen. An extra picked from a deleted list stays on a
parked counter order with its charge. To remove it, open the dish and save a change. If the dish
is off the menu and asks for a new choice, answer it and save first. Reopen the dish and save a
change to remove the extra.

To change a dish already sent at a table, tap it among the sent dishes at the top of the
order, press **More** (⋮) at the end of its row and choose **Change…**. A held dish goes back to
**New order**: change it as you would a new dish and send it again. It is charged at its price when
it is sent again. For a fired dish the station has not started, the till asks **Has the kitchen started
it?**, and **Not started yet** takes it back to **New order** the same way. **Started**, or a dish
the station already shows as started, says the kitchen has started it. Check with the kitchen, then
choose **The kitchen can change it** to open **Change dish**, where the dish keeps the price it was
sold at: change it and press **Change dish**, and the station gets the change. Or choose **Cancel it
instead…** to open the [**Cancel** sheet](table-service.md#cancel-sent-dish). A row of identical
dishes changes together. To take one or more sent dishes off the bill, use **Cancel…**, which opens
the same sheet.

Choose **Disable** in the confirmation window to switch off the list and keep its product links.
To use the list again, turn **Active** on in its editor and save. Fix any errors the editor shows
and save again. Publish the affected menus after either change so the till uses the new setting.
To take the list off one product, remove it from that product's **Extras and options** group.

## Allergens and dietary information {#allergens}

An extras entry declares its allergens and its dietary suitability through the product it names, so
you maintain those on that product under **Products**, not here. Allergens and diet labels are part
of the published menu: publish the menu to put a change live, or
[patch the live menu](products.md#patch-live-menu). Options are text and carry no declarations.

## What the till does with a list {#till}

Tapping a dish that carries a list, while you add it, opens a screen of its own with the dish's
name and menu price at the top. Its lists follow one under another, in the order you arranged them.
If you sell the dish by weight or in a unit that allows decimal places or has **Measures a quantity
(ml, g…) — no extras** on, the till asks how much first. Then it shows only the options lists.

Beside each list's name the till says what the list asks for, from
the fewest and most picks you set: **Choose one**, **Optional**, **Choose up to one**, **Choose up to 2**, **Choose 2**,
**Choose at least 2** or **Choose 1 to 3**. A paid extra shows its price per portion, such as
**+€1.50**. Under each extra's name are the amount one pick adds, such as **200 g**, and its own
allergens. An extra you allowed more than
once is a row with − and + instead of a button. An options list starts with your default already
chosen. While the default is switched off, the first available option is chosen instead. If no
option is available, the screen says the dish cannot be added.

Under the lists is a **Note for the kitchen** field. At the foot, **Add** shows what the dish
comes to with its choices, such as **Add · €23.50**. If you tap **Add** or **Done** with a required
choice missing, the first incomplete group takes focus. Each incomplete group shows what you
still need to choose in red. The button stays grey until you finish choosing.

The − and + beside **Add** set how many portions to add and update the amount. Weighed
dishes and dishes in a set menu skip the portion count. The Back arrow asks before discarding
your changes.

To change an unsent dish at a table or at the Counter, tap its row and choose **Options**. Choose
**Note** to start at its note. When there’s a count beside the dish name, use − and + to change it.
Choose **Done** to return to the order with your changes. **Remove** takes the dish out of the
order. Use **Undo** on the order to put it back. **Contains** lists the dish’s allergens together
with those of the extras you choose. If **Options** takes a sent dish back to **New order**, edit
it there the same way.
**Change dish** shows the choices for a dish the kitchen has started.

The operator reads the staff name throughout. The till is a staff screen: the diner's wording is
what the receipt prints, and the station's is what the ticket prints.

Each extra picked becomes its own indented line under the dish in the basket, with its own price
and its own allergens and dietary labels — never folded into the dish's. On a new dish, you see
**2 × Olives** when each serving has two picks, and **Olives** when it has one. Matching portions can fold into one row. Read their extras, options and note
under the dish, as in **2 × Olives · Medium · No salt**. A portion with different choices has its
own row. An options answer costs nothing and appears as wording on the dish’s line.

An order stores the answers it was given. An extra keeps the product and the list it was picked
from, so another list offering the same product cannot silently take its place.

Renaming a list or an option leaves a dish already sent to its station as it was sent, on its
ticket, bill and receipt.

A parked counter order keeps what was asked for when you change the staff name of a list or an
option, turn an option off, or delete the list. A line not yet sent takes a new customer-facing or
prep station name of its list or option at the next change to the order. If the till asks you to
choose an option for a recalled dish, open the dish, choose from the new list and save the order.
The dish keeps answers from removed lists unless you answer a new list with the same staff name.
Renaming an extras list or its product also leaves a parked order alone.
