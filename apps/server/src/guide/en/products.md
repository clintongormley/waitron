# Build a product once, then decide where to sell it

A product describes what you sell. A menu decides whether that product is sold in a particular
service, and at what price. Keeping those jobs separate lets you reuse one coffee on several menus
without copying its prep station name, dietary declarations or choices.

You can add products before creating a menu. Open **Products** in the management dashboard and choose
**Add product** at the top of the page. Give the product a name and enter its price.

When you save a price change, the till keeps the published price until you publish the menu.
If **Products** shows one menu with changes, choose **Review and publish** to check them.
If several menus have changes, open **Menus** and review each one.

To compare two products while keeping your place, hold Ctrl (Command on a Mac) as you click
a product or variant row or **Edit** in its row menu. The editor opens in a new tab. When you open an editor in the same tab,
use your browser’s **Back** button to return to the list. If you’ve made changes, choose **Keep editing** or **Discard changes**. When you open a
variant from its product, **Back** returns to the product.

If you return to the tab and the editor cannot load the data, choose **Try again**.
Your edits stay in the form. Save them separately.

The editor holds three cards. The first holds Name with its photo, **Category**, and **Available**.
The third holds the price, **Variants** and **Extras and options**. Between them, **Details** holds the rest:
the prep station, how the product appears on the menu, allergens and diet, VAT, and ordering.
Details is open when you add a product and closed when you edit one. While it is closed, it shows a line for each of its groups that has
something set, so you can see what is set without opening it. Click its heading to open or close it. If
it contains something you need to fix, it opens itself and stays open until you have fixed it.

In **List**, search by product or variant name. To find dishes in a category and its subcategories,
choose a **Category** in **Filters**. Under **Available**, choose **No** to find dishes or variants that are off sale. To remove a filter, choose **✕** on its tag below the toolbar.
A dish with an unavailable variant can appear under **Yes** and **No**. In **List** on a phone,
look under the product name for its category. Tap the variant count to open or close its variants.
In either view on a phone, open the row’s **⋮** menu and choose **Mark available** or
**Mark sold out**. When the table has an **Available** column, use its switch.

To change several products together, turn on **Select**, tick the products and choose
**Mark available** or **Mark sold out**. An action that does not fit in the bar is under **⋮**. Where your region taxes takeaway food differently,
**Change takeaway VAT** gives the selected products one takeaway rate: choose a rate and the day it
starts, and changes already set for later days still happen. The selected count says how many
ticks search or filters hide. In **Tree**, tick a category to include all its products and those in its
subcategories, even when search or filters hide them. After marking a category, a notice
shows how many products the action applied to. In Tree, the heading checkbox ticks the visible matching rows.
To include a category shown because one of its products matches, tick the category itself.

Switch to **Tree** to browse or organise categories. Categories stay in alphabetical order when
you sort products, and matching categories open while you filter. On a phone, tap the count
below a category or product to show or hide what’s inside. To add directly in a category,
choose **Add product** in that category's ⋮ menu. The button beside the page heading starts a product
without a category.

If no products match or your choices hide a product you just saved, choose **Clear search and
filters**. If a new empty category disappears while you filter in Tree, choose **Clear all** in
**Filters**.

If someone deletes a photo or list while you edit, remove it from the product or choose another
before saving. If they delete a variant, choose **Delete** on its row too, then save. Your other
changes are kept.

## How VAT is charged {#vat}

Everything eaten or drunk here is charged at one rate, shown in the product editor
("Eaten here: 10% (all food and drink)"). Waitron updates it when the law changes; there is
nothing to set.

Where your region taxes takeaway food differently, **VAT when taken away** holds the rate this
product is charged when it is taken away. Pick it from the list. Set the rate for new products under **Venue settings → Venue → New products**. Choose **Edit**
and set **VAT when taken away**.
A variant can keep its product's rate. A rate picked from the list applies from today, to orders
already open as well; meals of earlier days keep the rate they had. To change the rate from a later
day, choose **Change from…**; the change shows below the rate until it starts. You do not need to
publish the menu.

If a rate was wrong, choose **Change from…** (or **Change takeaway VAT** in the list), the right
rate and the earlier day it should have started from. Sales from today take the right rate; receipts
already issued stay as they are and nothing is sent to AEAT. A recorded correction cannot be changed
afterwards, so check the rate and the day before you save. If you can export reports, choose **Download the
report** after saving and give it to your accountant; it is also in the corrections workbook on the
[VAT return](invoices.md#vat-return) screen.

## Set how a product is sold {#selling}

**Available**, under Name, says whether the product is on sale. **Standalone ordering by**, under
**Ordering** in **Details**, says who can order it on its own: Anyone, Staff only or Nobody. The
explanation below the selected choice tells you what it allows. A variant has no Ordering, because
it is ordered as its product is. The Products list shows
**Staff only** or **Not sold separately** beside the product name when either applies. Use
**Standalone ordering by** in **Filters** to find products by this setting.

Choose the pencil-marked thumbnail beside Name to open the image and colour pop-up. The square
previews a colour change before you save. Open **Colour** to see the named palette and which products
already use each colour. Choose **Inherit** to follow the category or venue colour. Press Escape to
close the pop-up and return to the thumbnail.

## Choose a selling unit {#selling-unit}

A product is sold one at a time unless you choose a unit. Choose one when you sell it by weight or
by volume, such as grams or litres. The price field shows **Each** until you do: select it to open
the **Pricing unit** window, which lists **Each** first and then the units, sorted in your
dashboard language. **Add unit** there creates a new unit without leaving the product.

Once you choose a unit, the price is for one of that unit, and the field's label says so, such as
**Price per kg**. Enter the price with up to two decimals. If a message appears below it when you
leave the field, correct the price before saving. Choose **Sold by weight or volume** for a unit of your
own that you sell by amount. The till asks for the amount when you tap the product. It also asks for amounts in Waitron's
built-in units, and in units whose **Decimal places** allow a fraction. Type the amount into the product's
field or use the till keypad. Type grams for a price per kilogram, and millilitres for a price per
litre: 1250 for 1.25 kg. The price stays per kilogram.
If the unit has no decimal places, type digits without separators.
The receipt prints the amount and the unit's abbreviation. In Waitron's own units it prints grams or
millilitres below one kilogram or litre, such as 250 ml, and kilograms or litres from one up, such as
1.25 kg. Below a dish sold in one of Waitron's own units it prints
the price per unit, such as €90.00 / kg. A product entered by
amount does not take extras.

For collection and table orders, prepare each cut separately. At €90/kg, a guest types 200
for 200 g and sees €18 before adding it. Two such cuts appear as two lines.

When you rename one of your own units used by an extra, the menu preview shows its old and new names even
when the abbreviation stays the same. If the displayed unit label and decimal places are
unchanged, the preview reports that the unit details changed. Publish the menu to use the new
unit facts on future orders.

## Units {#units}

Open **Units** to manage what you sell by weight, volume or portion. Waitron provides kilograms,
grams, milligrams, litres and millilitres, marked **Built in**. You can't edit or delete them.
Click one to see the products sold in it.

Click one of your own units to edit it. Use **Decimal places** to choose how finely you sell it.
Publish the menus that sell the unit's products to send your changes to the till.

To see what you sell in one of your own units, open **Products** from its row menu. You can open
its **Edit** or **Products** window in a new tab from the same menu. In any unit's list, click a
product row to open its editor. If you opened it in the same tab, **Back** returns to the unit's
Products window.

To move products to another unit, open the unit's list of products. Click **Select**, tick the
products, then click **Move to…**. Choose another unit or **Each (no unit)** and click **Move**.
You can move products out of a built-in unit in the same way.

To delete one of your own units that you still use, move its products first. Then close the list
and choose **Delete** from the unit's row menu.

## Give a product up to three names {#names}

The name you just typed is the **staff** name. It is plain text, in no particular language, and it
is what you and your staff see: the Products list, the till's buttons, the basket, an open table's
line list, a retrieved order and your sales reports. Use whatever the venue actually calls the dish.

Two optional names sit in **Details**:

- A **customer-facing name**, under **On the menu**. This is
  what a diner reads: the receipt and the invoice. A receipt and an invoice show the main
  language's customer-facing name whatever language they print in, or the staff name when you leave
  that name blank. A regional field such as **English (US)** is optional:
  leave it blank to use English, or enter only the wording that differs. Check regional names in
  the menu’s **Preview** tab. Regional names do not replace the main-language name on a receipt.
- A **prep station name**, under **Prep station**. This is what the station ticket prints and what the station
  screens show. It is useful when the short label a cook needs differs from the name you sell under.
  Leave it blank and the station sees the staff name instead.

The two fall back separately. Filling in a customer-facing name does not change what the station
sees, and filling in a prep station name does not change what the diner reads. While either name is
blank, its field shows the name that will be used instead.

Under **On the menu**, write a customer-facing description. You can use more than two lines.
You can also add a photo beside the name.

If you use several languages, enter the name and description in your main language here. You can read
the other languages below each field. Choose **Edit translations** to change them.
**Done** puts your changes back in the form. If you’re editing a variant inside a product,
save the variant first. Choose **Save** on the product to keep your changes.

If a name marked **Out of date** still fits, choose **Keep as it is** beside it.
Save the product to clear the warning for that language.

If your venue has Translate all switched on in Waitron Cloud, choose **Translate** to fill blank
names, even before you save a new product or variant.
Name the product first. For a variant, name both the product and the variant.
You can undo each suggestion separately.
Type descriptions yourself.

## Give the product a main category {#category}

The **Category** field shows the full path, such as **Drinks › Alcoholic drinks › Cocktails**.
Open it to browse or search the category tree. Choose **No category** to leave the product
uncategorised. To create a category while editing, type its name and choose **Add category** at the
top of the list. Choose where it goes in **Inside**, pick a colour if you want one and select
**Add category**. You can cancel the product edit and the new category stays saved.

In **Tree**, open the category’s ⋮ menu and choose **Rename**. To edit the name in a new tab,
Ctrl-click **Rename** (Cmd-click on a Mac).

On the Products screen, turn on **Select** and choose **Move to…** to move products. To drag products
into a category, switch to **Tree** first. The main category also helps choose the prep station a
dish goes to, as described below.

To drop into a subcategory, open its parent categories before you start dragging.
When you drop products or categories, the Move window opens with the destination selected. Open each
station change to see which products and zones it affects. The list shows usual stations only.
Choose **Move** to save. You can also drop onto
**All products** to move items out of their category. Check the station changes when you open
**Move to…** from the toolbar too.

Choose **Delete** and confirm to remove a category, even if it is empty. If it has contents,
choose whether to keep or delete them. Check where the contents will move if you keep them.
Products you ticked yourself are deleted with either choice.

Choose a category's colour square, pick a named colour or **Inherit**, and choose **Save**.
Use the square beside the name when you add or rename a category. Choose the square beside
**All products** to set the venue's default colour. To choose a category's colour in a new tab,
Ctrl-click its square (Cmd-click on a Mac).

Where the dish is made is set in the routing grid, on the **Routes** tab of **Prep
stations**. The product's own row decides first, then its category's row and each parent
category's in turn (the **No category** row for a product with no category), then **All
categories**. Within a row, a cell for the order's service zone comes before the row's **Every
zone** cell. When no cell applies, the dish goes to the venue's default station.

You can create a unit, an extras list or an options list without abandoning a product you are
editing. Open the nested form and save the new item: when you return, the product already uses it.
The unsaved product fields remain in place if the nested save fails or you cancel it.

If an extra is missing, choose **New product…** in the extras list. Save the extra, then the list, then the original product.

## Choose the course {#course}

New venues in Spain start with **Drinks**, **Sharing plates**, **Starters**, **Mains**, **Desserts**
and **Coffee**, in that order. Their names follow the working language. Assign these courses to
your products, or edit the list to suit your service.

Use the **Course** field under **Prep station**, in **Details**, to choose the course for new dishes. It saves
with the product. At a table, new dishes sit under course headings, each saying
whether it **sends now** or is **held · fire later**. Hold a dish to choose it, tap others, and use **Move** to put them
in another course, or **+ New course** to hold them in a new course. You can change an
unsent dish's course before sending it.

On **Courses**, use **When ordered at a table** to set the same timing across the venue.

- **Fire now** sends the course to its station when you tap **Send**.
- **Hold** sends with the order if earlier **Fire now** and **Hold** dishes are served. If those
  dishes are still unserved or the same course is already held, the new dishes wait. Tap **Fire**
  to send a held course.
- **Fire now, any time** sends with the order without delaying held courses or their reminders.
  Use it for drinks and other items you can serve at any time.

Before sending, use **Move** if you want those dishes to go to the kitchen together.
To add a course, choose **Add course** and enter its name. It starts as **Fire now, any time**.
Press Enter in the name field or leave the row to save. Select a course’s row to rename it, or open
its ⋮ menu to rename or delete it. Choose **Customer-facing names** in the same menu to name the
course in each language.
Choose **Edit translations** to change the names in other languages. Open either editor in another tab from its link. **Back** closes
**Customer-facing names**.
To publish changes to course names, review and publish the full menu that offers the set menu.

**Edit courses…** at the end of the **Course** list opens the course list in a window that
saves each change as you make it. When you close it, the last course you added becomes the product's
course; if you removed the product's course instead, the product is left with none. Your other
unsaved product fields stay as they were.

Click a course to rename it here. Open its link in a new tab to rename it on **Courses**
while you keep the product open in the original tab.

In the Products list, open **Customise** to show the **Course** column. If your venue has courses,
use **Course** in **Filters** to choose one or more of them or find products with **No course**.

At a table in the Spanish demo, order sharing plates and mains together. When you tap **Send**,
the sharing plates go to the kitchen and the mains wait for **Fire**. Once you mark the
sharing plates served, tap **Fire** for the held mains. New mains can then go straight to the kitchen.

## Add variants when one product has several sellable forms {#variants}

Use variants for forms of the same product that need distinct names and prices, such as a single and
a double coffee. Each variant has its own availability. Reordering or editing the variants keeps
their stable identities, so a menu's settings for a variant keep pointing at it.

Variants sit below the price, in their own group, **Variants**. Choose **Add variant** to add
one. A small window opens where you give the variant its three names (staff, customer-facing and
station), its price, image and availability; the customer-facing and prep station names fall back to the
variant's staff name exactly as the product's do. Save the window to add that one variant, or cancel
it to add nothing. On the till's order lines, a receipt and a station ticket, a variant is shown
after its product's name, in brackets, such as Coffee (Large), and the sales report lists each
variant under its product. So name a variant by what sets it apart: Large, not Large coffee.

To edit a saved variant in another tab, Ctrl-click or Cmd-click its row or **Edit** in the
product editor. This opens the small variant form over the same editor in **Products** or
**Menu Structure**. Save the variant form, then save the product to keep your changes.

The product keeps its own price field. Once the product has an Active variant, the field's label
starts **Base price**, because a variant you leave without a price of its own sells at it. That
variant's empty price shows the base price with an arrow in its window and in muted text in the
table. Type a price to fix it. On the variant's page, choose **Inherit** for Course or VAT when
taken away to follow its product, or choose a value to fix it. The unit link in the variants'
Price heading opens the same unit dialog
as the unit link in the price field.

Drag a row by the handle at its start to reorder it, or focus the handle and use the up and down
arrow keys. Each row's **Available** switch marks the variant sold out or back on sale. The row menu
offers **Open**, **Edit** and **Delete** (**Remove** for a variant not yet saved). **Edit**, or a click on the variant's row, reopens the small window. Changes you make
in the table, including the Available switch, are saved when you save the product.

**Open** takes you to the variant's own page, where it can have its own VAT when taken away, allergens and the other
product details. Ctrl-click or Cmd-click **Open** to see that page in another tab. If you opened the
product from the list or from a saved menu item in **Structure**, closing the variant in the same tab
returns you to the product. You can also use the browser’s Back button.
Its main category and its unit are always its product's: the page shows both
as plain text. The unit sits beside the price, such as "per kg", or "Each" when the product has none. If one form of a product
needs a different unit, make it a product of its own. Apart from the names, each detail you leave
blank there shows the product's value greyed out as a hint or, where the product has none, what will
be used, such as "Not yet reviewed" for allergens nobody has reviewed, and the variant uses the
product's value. The description works as one value across all languages: to use the product's
description, leave every language of the description blank. Once you write the description in one
language, the variant uses only its own description, and the languages you left blank stay blank.
The page has no **Variants** or **Extras and options** group, because a variant always uses its product's extras
and options lists. **Open** appears once the variant has been saved, and it waits while the product
has unsaved changes, because leaving the product would lose them: save the product first.

If someone adds a variant while you have the product open, saving keeps that variant and its menu prices.

Choose **Delete** on a saved variant to mark it **Deleted when saved**. Choose **Keep** to
undo the choice before saving. **Remove** drops a variant you have yet to save.
Check any extras lists named before you save. Saving removes the variant from those lists.

If a live or scheduled menu includes the variant, the save is refused and names the menus.
Take the variant out of those menus and publish before deleting it. You cannot add an Active
variant to a product that an extras list offers, because a product with Active variants cannot
be an extra. That refusal names the extras lists to take the product off first.

The products list keeps each product's variants folded away under it. A product with Active variants
says how many under its name, such as **2 variants**, and the small arrow before its name opens
them. In **Filters**, choose **Has variants** or **No variants** under **Variants**.
The list shows a product's variants in the product's own order, the order of the variant list
in the product editor, whichever column the list is sorted by; drag them in the editor to change it.
Each variant's row shows its photo, its own name, the price it sells at, its availability and its
row menu. A variant with no photo of its own shows its product's or, when neither has one, the same
square as its product's row. Choose the photo or square to open the variant's own page at its photo.
If a variant's VAT when taken away differs from its product's, the list notes it
under the variant's price. Choose **Delete** in a product or variant's row menu and confirm to remove it permanently from
Products. Its past sales stay on record.

A variant follows its product onto every menu the product is on, including a variant you add later.
A menu prices a product with variants only through its variants, so adding a product's first
variant removes the price each menu set for the product. A set menu keeps its supplement.
On the menu you can give a variant a price of its own, or let it follow the menus it comes from. A
price you set for this menu wins. Otherwise, prices set for that variant on included menus and on
the variant itself contribute to its price. If none is set, it sells at its product's price.

Leave a menu price empty to let those contributions decide it. For example, if Drinks prices beer at
€3.00 and Evening includes only Drinks' beer, Evening charges €3.00. If Evening also puts that beer
in its own section at the product's €2.80, the prices disagree. Set Evening's beer price to resolve
that disagreement before publishing. In **Structure**, the clash shows which prices disagree.
Expand a dish with variants to set a price on the affected variant's row.

To charge more on Terrace, include Lunch in Terrace. In **Structure**, open the actions on the
Terrace row and choose **Raise all prices**. Enter an amount or percentage and choose **Apply**.
To reverse the increase, choose **Undo** before your next edit or save. You can also adjust individual prices.
Lunch, set menus and paid extras keep their prices.
If you add a dish to Lunch later, set its Terrace price separately.
Changing a Lunch price leaves the price you set on Terrace intact. Publish Terrace again to put the
new dish on sale there.

## Declare allergens and dietary suitability directly {#allergens}

Choose them under **Allergens and diet**, in **Details**. Until someone has reviewed a product's
allergens, Details' closed line shows "Allergens: Not yet reviewed" in the warning colour.

Under **Allergens**, choose each of the 14 allergens the dish contains, or
**Contains none of the 14** once you have checked that it has none. Choosing
**Cereals containing gluten** or **Nuts** opens a row of kinds beneath it, such as **Wheat** or
**Almonds**: choose at least one. Choosing an allergen means the dish contains it; there is no
separate “may contain” choice. Removing the last allergen returns a product to not reviewed, and a
variant to its product's allergens.

Under **Dietary**, choose any of **Vegan**, **Vegetarian**, **Halal**, **Kosher**, **No meat** and
**No fish**. Vegan also ticks Vegetarian, No meat and No fish, and Vegetarian ticks No meat and No
fish; a tick that follows from another of your choices cannot be changed by itself.

Each product states its own allergens and diet labels. A variant uses its product's until you choose
its own on the variant's page. Choose **Inherit** to use the product's allergens, and removing the variant's last diet label goes back to the product's labels. An extra
you can add to a dish is itself a product, so it brings its own declarations with it. A choice on an
options list does not: an option such as _rare_ or _well done_ carries no allergens and no dietary
suitability of its own, because it is a way of asking for the same dish rather than something extra
to eat. The till and station show each item's own list.

When you save a change to a product's allergens or diet labels, Waitron asks about any live or
scheduled menus that still show earlier values. Choose **Update now** to correct the live menus and
the scheduled versions you tick.
If you wait, open the product again. For a variant, open its main product.
While a live menu still shows the old values, choose **Update now** at the top to review the menus again.
**Update now** is unavailable while you have unsaved changes to allergens or diets.

In the Products list, **Not reviewed**, **None** and **Declared** distinguish a dish you have not
checked from one you have checked. A variant shows the status of the allergens it uses.
Grey means it follows its parent. The Allergens filter uses the same status. The **Allergens** and
**Dietary info** columns start hidden. To show them, select the columns button at the right-hand
end of the list's search box. In **Customise**, select the eye beside each column, then **Done**.
To move a column, drag its handle and release it where the dashed box appears. Filters work while
the columns are hidden.

Before you publish now or schedule a menu, the confirmation lists offered dishes, active
variants and extras whose allergens are unreviewed. An extra lists the dishes that offer it.
Select a name to open that product's own page. You can still publish or schedule after reading
the warning. Cancelling the scheduled confirmation keeps the date and time you entered.

While someone at the till uses **Filter** to hide an allergen, unreviewed dishes and sizes are
hidden too; in a set menu such a dish is greyed instead, and such a size is left out. Review the
declarations for each size you sell, or choose **Contains none of the 14**, save, then publish the
menu.

With a diet chosen in the till's **Filter**, only dishes with that tick under **Dietary** are shown,
and a set menu's choices without it are greyed, so tick **No meat** or **No fish** on the dishes that
qualify, including those offered in set menus.

Existing purchasing data and recorded order facts remain available, but you maintain product
allergens and dietary suitability in **Products**.

## Put a new product on your menus {#menus}

Select a row in **Menus** or **Set menus** to open its editor. To keep your place, Ctrl-click
the row or **Open** in its row menu (Cmd-click on a Mac). You can also right-click either link to open the editor in a new tab or
copy its address from the browser’s menu.
In **Menus**, Ctrl-click **Rename…** (Cmd-click on a Mac) to edit the saved menu’s details above the list in a new tab.

If the menu list and the open tab both lose the box connection, choose **Try again** to reload both.

In **Structure**, you can open a saved section's **Edit…** link or its swatch in another tab the
same way. In the current tab, Back closes the section editor and keeps your Structure changes.

For an included menu you’ve already saved in **Structure**, use its row menu’s **Edit…** link to
change how it appears here. You can open that link in another tab too. Save the editor, then save
**Structure** in that same tab to apply the change. For an included Drinks menu, choose
**Open Drinks** to open its own **Structure**.

To remove a menu permanently, find it under **Menus** or **Set menus**. Choose **Delete…** from
its row menu, check the product count and choose any replacements the window asks for. Under
**What changes**, check which menus will stop including it when you next publish them.

Under **Filters**, **Status** starts on **All**. Choose **Published** or **Requiring attention** to narrow the list.

Use **Search menus** on the Menus list to find a menu by name.

Check **Main menu** to see which periods open on a menu and **Staff menus** to see where staff can select it. Choose a period name to open its settings if you can edit periods.

**Unpublished changes** on a menu's row means the tills do not have your latest edits yet:
choose it to review them and publish. **Price clashes** there must be fixed before the menu can be
published: choose the link to open **Structure** filtered to those clashes.

When you save a new product, the editor closes and a window such as **Add Flat white to menus** asks where it goes. It
lists each menu's **Top level** and the sections inside it: tick the places you want and choose
**Add to menus**, or choose **Skip** and place it later. The product is already saved by then, so a
place that refuses it does not undo the save. If the menus don’t load, choose **Try again** to reload just the menus.
The window names the places that failed and keeps
them ticked so you can try again. A menu's sections themselves are built under **Products and menus →
Menus**.

In **Structure**, open a product’s row menu and choose **Edit product**. Choose its photo where
shown to go straight to the image control. Once you save the product’s place in **Structure**,
open either link in a new tab to see the editor over the same menu. In the current tab, Back
closes the editor. **Save** updates the product and returns you to its row in the menu.

In **Structure**, open the menu or section’s row actions to add dishes or sections. Drag a row
by its handle to move it. To move or remove several at once, choose **Select** and tick their
rows. For a saved section, choose **Delete** in the confirmation, then **Save** to apply the
removal. To bring back a draft removal, choose **Undo** on the bar before your next edit or Save.

Choose a section row and copy the address if you need to link back to that section.
When naming a menu or section, leave a customer-facing name blank to use the name beside the
arrow. Choose **Edit translations** to change the names in other languages.

When editing a menu or section, open **Colour** to see the named palette and which of the menu's
sections already use each colour. Pick **No colour** for a plain swatch. On an included menu shown
as a folder, pick **Use included menu colour** to follow it, or choose a colour to fix it for
this folder.

Enter a price beside a dish to set its price on this menu. Expand a dish with variants to price
each one. Clear an entered price to use the usual price. A price you change applies everywhere
the dish or variant appears on this menu. Choose the clash link on the Menus list or the menu heading,
or choose **Choose a price** in Preview, to open Structure filtered to clashes.

Choose **Save** at the bottom of Structure to keep the arrangement and prices together. Choose
**Cancel** and confirm to go back to the saved menu.

## Set menus {#set-menus}

To sell several courses for one price, open **Set menus** under **Products and menus** and
choose **Add set menu**. Give it a name and price, add customer names in the languages you use,
then save.

If a set menu or the list of menus to copy from fails to load, choose **Try again** in the panel.

In **Dishes**, choose **Add products** to pick dishes or **Copy dishes from another set menu…**
to start from another menu’s list. Select a dish row to open its product and
[set its course](products.md#course). Keep dishes sold by weight on the full menu, where staff
can sell them separately. Open a dish’s ⋮ menu and choose **Variants…** to pick which versions to include.
Ctrl-click **Variants…** (Cmd-click on a Mac) to open them in a new tab.
Enter a surcharge beside each dish that costs extra, then choose **Save** under **Dishes**.
Leave the amount blank for a dish that is included in the set-menu price. In **Variants**,
leave the surcharge blank to follow the dish's surcharge shown beside the arrow. Enter an
amount to fix it for that variant.

Under **What one set menu includes**, use − or + or type how many dishes you offer from each course. For example,
use one line for one starter and another for one main. Put two courses on the same line to let
guests choose from either.

Check **Offered on** to see which menus sell a set menu. Choose a menu name to open it.

Open the full menu that will offer the set menu. In **Structure**, open the actions for the
menu or section where it belongs, choose **Set menu…** and pick it.
Choose its row to open the editor. Ctrl-click (Cmd-click on a Mac) to open it in a new tab.
Use **Preview** to see the placement, later edits and anything you need to fix. Publish the full
menu to send the current set menu to the tills. Each later edit reaches the tills when you publish
the full menu again.

## Set up the device home page {#menu-home}

Open **Device home page** on the menu you want to change. Choose **Add shortcuts** and pick the
products and sections staff need close at hand. Move a shortcut by dragging the grip in its
top left corner, or remove it using the bin in its top right corner. Under **Shown first**, choose **Shortcuts** or **Full menu**.

Try the layout in the preview by opening a section or searching for a product. Use the house icon
to return to the home page.

Choose **Save** to keep all your changes. Then publish the menu to send them to every till and
handheld that uses it.

## Copy a menu {#copy-menu}

When your next menu is similar to one you already have, start with a copy. In **Products and
menus**, open **Menus** or **Set menus**. Open the menu's ⋮ and choose **Copy…**. Enter a new name, then choose **Copy**.
Use a name no active menu holds. Upper and lower case count as the same name. **Cancel**
discards the name without asking and creates nothing. Escape still asks whether to keep editing
or discard a name you have typed.

The same rule applies when you create or rename a menu. Names ignore surrounding spaces. If an
active menu already holds the name, the message appears under Name.
Menus that already share a name keep it until you rename one.

The copy starts unpublished, with the source menu's working sections, prices and device home page
settings. Published versions and scheduled publications stay with the source. Editing the copy's
own sections leaves the source as it was; included menus still point to the same shared menus.

## Review unpublished menu changes {#preview-undo}

Choose **Review and publish** in the menu heading. If you have unsaved changes in Structure,
choose **Save and review**. In **Fix before publishing**, choose a price or open the set menu
you need to fix. Then open any warning you need to check. Select an item's name in
the change list to find it in the proposed menu. On a phone, switch between **Changes** and **Menu**.
Use the language picker above the menu to check translations or see **Internal names**.
Check **Details** for changes to the menu’s customer names and to course names on set menus.

Use **Publish now** or **Publish later** in the heading when you are ready. To check or change
a waiting publication, find it under **Scheduled versions** below the menu preview. After you
publish, check the version and publication time in the menu heading.

## Check the published customer menu {#customer-menu}

In **Customer menu**, choose **Online** to set the address and photo size. Publish the menu from the
menu's **Preview** tab before switching it on. Choose **None**, **Small** or **Large** to see how
photos will look, then choose **Save**. On a phone, switch between **Settings** and **Preview**
within **Customer menu**.

Choose **Change…** in **Style** to try a style in the preview. Choose **Use style**, then
**Save** on the tab to apply it. Choose **Use venue default** to follow the venue’s default style.
Choose **Paper** in the style window to check how it looks with your current Print settings.

Under **Logo**, choose **Add a logo** to show a library image in place of the menu name.
Use **Dish names** and **Lines** to try capitals or lines between dishes.
Choose a built-in font, or use **Upload a heading font** or **Upload a text font** to choose a
WOFF2 file up to 262 kB for each.
Check that its licence allows online use, PDF embedding and configuration export.
Try it on **Phone**, **Computer** and **Paper**. To remove the uploaded font from the style, choose a
built-in font.
Before choosing **Save style**, check which other menus share the style. If you picked a
different style, save the tab to apply your choice. Choose **Save as new style…** to name a
separate style and apply it to this menu straight away. You can change styles without publishing
the menu again.

Use **Rename…** to change the selected style’s name. Before confirming **Make default**, check
which menus will start using it. To delete a style that a menu uses, first save another style on
that menu. To delete the venue default, first make another style the default.

Ctrl-click **Change…** or **Rename…** (Cmd-click on a Mac) to open the style in a new tab.

In the customer menu preview, choose **Computer** for a wider view or **Phone** to review the list.
On a phone, scroll the **Computer** preview sideways to see the full menu width.
Use **Language** to check the words for each language you offer. **Search dishes** finds dishes
and set menus by the words in their names, in any order. Accents and capitals make no difference,
so **cafe** finds **Café con leche**. You can match part of a word while you type it. Once you type
a space after a word, it matches only that whole word. Choose a section to jump to it. Open **Allergies and diets**
to select allergens to exclude or choose a diet. Open a dish or set menu to see which choices are
marked. Open **Allergen and diet key** below the dishes to see what each icon means.
Check that the allergy warning appears below the choices on both dishes and set menus.
Open a dish to check its variants, options and extras. Check the dish's **Allergens** and
**Dietary declarations**. Check an extra's allergen icons beside its name and look for that
extra in **Allergens**. Look below each variant for its declarations.
Check the amounts for measured extras and the full unit name for extras with multiple servings.
Open a set menu to see the courses, choices and any supplements. Check **Allergens** for the
allergens listed beside each choice’s name. When a choice declares
allergens or diets, check the icons beside its name and the dietary declarations below it.
Choose **Menu** to pick up where you left off.
To review or publish your changes, switch to **Preview**.

When **Online** in **Menus** shows a public address, open it there.
In **Customer menu**, the link and QR code appear below **Address** when the address is ready. On a phone, open **Settings**.
Use **Copy link** to share the full address. Choose **Download** to save the QR code as an image,
or **Print** to put the code on a sign. To show the menu on your website, open **Embed code**, choose
**Copy code** and paste it where you want the menu to appear. If a message in **Online** names a Cloud setting
and links to **Cloud services**, follow the link to check the setting.

Use the QR code for printed menus. It leaves out the language code, so guests see your default
language. To share the menu in English, for example, open it in English and copy the address
from your browser, such as `/en/menu/lunch`.

To share one dish, open it in the public menu and copy the address from your browser.
To share the same dish in another language, switch languages while it is open and copy the new address.

Each public menu ends with **Report illegal content**. Reports go to Waitron, not to you.

After you go live, scan a QR code you printed during preparation.
If it opens the menu at the same address with current prices, keep your printed codes.

When you switch a live menu off or change its address, replace the links and printed QR codes that
used the old address.

## Print a published menu {#customer-menu-print}

Open **Customer menu**, then **Print**. For a drinks list beside the dishes, choose **Side panel**
under **Layout** and tick **Side panel** on the drinks row under **Sections**. Choose **Card** for
a short menu or a set menu. Choose **Price list** to show variants like Glass and Bottle in their
own columns. Single prices come before the variant headings in each section. Choose and order your
sections to control which variant columns appear and in what order.

Choose the paper, orientation, photos, allergen display and page colour.
Under **Sections**, drag the rows into print order or focus a handle and press
Up or Down. Untick the sections you want to leave out. Tick **New page** on an included section
where you want a page break. Use **Outside sections** to move or leave out loose dishes and set menus.
Choose **Save** to keep those settings with the menu.

Choose **Language** above the preview and use the page arrows to check each sheet. On a phone,
switch between **Settings** and **Preview**, and scroll to see the sheets in order. Choose **Print
or save as PDF** and pick your printer or PDF destination in the browser’s print window.

To print a set menu on its own, open it in **Set menus** and choose **Customer menu**.
Choose **Card**, **One column** or **Two columns**, then set the paper and style.
The preview uses the set menu from the latest published menu that offers it.
To print changes to the dishes or price, publish a menu that offers the set.
If you see **No published menu sells this set menu**, add the set to a menu and publish it.

## Patch the live menu in an emergency {#patch-live-menu}

Use a patch when you find a mistake in the menu that is live now, such as a wrong price, while the
products already hold work for the next menu that you do not want on the till yet. Publishing would
put that work live as well. A patch changes only the values you correct, in one menu’s live version.

Find the live menu in **Products and menus → Menus**. Open its row menu and choose
**Patch live menu…**. The window lists the items in the live menu, with a search box,
and its extras and options lists under **Extras and options**. Pick an item to see what you can
change:

- A dish: its name, customer-facing name, prep station name, description, image and price.
- A variant or an extra: the same, without a description.
- An options list's choice, and the name of an extras list or an options list: its three names.
- A section: its internal name, customer-facing name and image.

Ctrl-click **Patch live menu…** or an item in the window (Cmd-click on a Mac) to open it in a new
tab.

Enter customer-facing names and descriptions in the main language. If you use several languages,
choose **Edit translations** to change the others. Choose **Done** to return to the patch
with your changes. Leave a field
blank to use the text beside the arrow or type the text you want to fix in the live menu. Choose
or remove an image as you would in the product editor. A dish with variants is charged at each variant's own
price, so correct the price on its variants, which its form lists with their price; correcting the dish
never changes them. A change to an extra, an options list's choice
or a list's name is made everywhere that list appears in this menu. A product sold both as a dish and as an extra, or in two
extras lists, is corrected in each place separately.

If a section appears more than once, the window shows the first copy’s name and image. Leave a
field alone to keep each copy’s value. Change it to replace that value everywhere on this menu,
even inside an included folder. The next normal publish uses the folder settings again.

[Correct allergens and diets on the product](products.md#allergens), including for dishes sold only in set menus.

A patch cannot change anything else: not the unit, availability, course or category, the order of
items, colours, or which items and sections the menu holds.

Each item you change is marked with a dot. A value the patch cannot take is pointed out when you
choose **Review**: its field says what to correct, its item is marked with **!**, and **Review** stays
unavailable until you correct it. If **Put live now** is refused because of one value, the
window goes back to that value's field and says why there; your change stays in the window.
An image deleted from the image library after you chose it is refused this way: choose another, or
remove it.
**Review 1 change**, or **Review** followed by the number of changes, lists each one as the old
value → the new one. Choose **Keep editing** to go back, or **Put live now**. What putting a patch live does:

- A change goes live at once as a new version of this menu, under the next number. Lines added to orders
  from then on use the corrected values. Lines already on open orders keep their old price.
- On a parked counter order, renaming an options list or one of its choices does what it does after
  a publish, as [What the till does with a list](modifiers.md#till) describes: with a new staff name
  the order keeps the answer it holds, and a new customer-facing or prep station name
  is saved onto lines not yet sent at the next change to the order. Those lines keep their prices.
- It changes nothing else: not the products, not the menu's own items and sections, not your other
  menus. A product on two menus is patched on each one.
- A version scheduled to go live later keeps its date and its content, and goes live then without
  the patch. It is given a new number
  after the patch's, under **Scheduled versions** on the **Preview** tab.
- The next publish puts the old values back unless you also correct the menu or the products.

The window keeps the version you opened. When you choose **Put live now**, your corrections
apply to whatever is live then. Check prices before you confirm. Your price replaces even one
someone just changed. Only the languages you edit change. Waitron names any items it leaves out
because they’ve gone, or because a dish now has separate prices for its variants. If nothing
changes, the version number stays the same.

## Keep choices reusable {#reusable-choices}

Create reusable lists on the **Extras** and **Options** pages, then attach them in the product's
**Extras and options** group in the order you want. Click an attached list to edit it over the
product. Ctrl-click or Cmd-click its row or **Edit** to open the list in Extras or Options in a
new tab. See [Reuse choices across your products](modifiers.md) for what each kind holds, its defaults and
limits, and extra prices.

When you park or complete an order, Waitron saves the chosen product and variant names, prep
station name, prices, and the chosen extras and options. Later menu edits apply to new selections.
The parked order, station ticket, receipt and reprint continue to show the facts saved with that
order. A line not yet sent takes the new customer-facing or prep station name of an options list
or option at the next change to the order.

When you set up a Madrid demo in English, its staff and prep station names are in English.
At a table for four at lunch, open **Lunch menus**. Add four portions of **Gazpacho**, two of
**Sirloin**, one of **Cod** and one of **Hake in batter**. The bill comes to €81 for those dishes.
It includes three orders of the **Menu of the day** at €14 each, one **Special menu** at €23
and two €8 Sirloin supplements.
**Salad** uses the prep station name
**SALAD · LUNCH** and a custom **Portion** unit, abbreviated **ptn**. **House coffee** has two
variants and the prep station name **COFFEE · DOWNSTAIRS BAR**. Customer names keep the venue's
languages, so changing staff wording does not replace the words on a receipt.

A demo in Catalonia or the Balearic Islands starts as **Can Delgado**, with regional
dishes and cava. In the Valencian Community, it starts as **Casa Delgado de l'Horta**,
with all i pebre, paella and Requena wine. In Galicia, it starts as **A Casa Delgado**,
with empanada, lacón con grelos, filloas and Albariño.

Staff and prep station names, menus, departments and stations follow the
English or Spanish language used to prepare the demo. Changing your screen language
later does not rename them. Customer wording keeps the region's Catalan, Valencian
or Galician text alongside Spanish and English. Catalonia uses Catalan receipts;
the Balearic, Valencian and Galician demos default to Spanish receipts.

During setup, the suggested venue name follows the postcode or province until you edit it.
Once you type a name, Waitron keeps it when you change the region, including after Review and Back.

Casa Delgado and Lunch menus include a **Drinks** menu as a folder. Drinks prices **Beer** at
3.00 instead of its product price of 2.80; both including menus inherit that price. Lunch menus
sets its own **House Negroni** price of 9.00. The coffee variants keep their own prices. The
**Sirloin** carries the **Doneness** options list. On **Roast chicken**, you can choose up to
three optional **Sides**: peppers (2.00), salad (1.50) and bread (0.50). These prices apply to
one portion added to the chicken, so you can try an extra priced differently from the same
product sold on its own.

## Read a dish’s nutrition at the till {#nutrition-at-the-till}

Type a dish’s name in **Search the menu**. Select **✕** or press Escape to clear your search.

Tap the **Filter** icon beside **Search the menu** to narrow the dishes by diet or allergen. The number
shows how many filters are active.

Hold a product button down to open its information window. Tap the row of icons to
read the allergen and diet names, including the kinds of cereals or nuts. An unreviewed dish says
so in the window. Choose **Add to order** to select the dish, or **Close** to return without adding it.

Order lines show nutrition icons after the dish’s name. An unreviewed dish shows no icons; check its
information window rather than treating the absence of icons as a declaration. On an order line,
extras keep their own nutrition separate from the dish. When you choose a dish’s extras, each extra shows its own
allergens before you add it. An unreviewed extra shows none, which does not
establish that it is suitable. There is no separate Allergens screen or printed allergen sheet in
the till.

Tap a sent dish, press **More** (⋮) at the end of its row and tap its row of allergen
and diet icons. These declarations describe the dish when you sent it, even if a correction is
published later. Dishes on hold show what is published now
until you release them. Use the station's current information when preparing food.
To review an earlier bill, open its details in **Orders**. The saved declarations appear beneath
each dish and extra.

When you add a dish with an allergen exclusion active, you can choose only compatible sizes and
extras whose declarations have been reviewed. Optional toppings do not hide the dish. If a
preselected extra conflicts or is unreviewed, check the named extras and choose **Remove extras
and continue**, or **Don't add** and the dish's name to close without adding it. Choose replacements when the extras group requires them. The same
filter applies when adding a weighed dish or adding from its information window; it does not
change dishes already in your order. Option answers, such as doneness, carry no allergen
declarations and remain unfiltered: check them yourself.

Shift+F10 or the context-menu key opens the same information window for a focused product. Enter
selects an available dish; tap or press Enter on a sold-out dish to open its information.

## Keep a table's allergy answer with its dishes {#table-allergies}

Before you first send a table's dishes, answer **Any allergies at this table?** Choose **No
allergies**, or choose **Allergies** and enter who has an allergy. Under **Allergic to**, tap each
allergen. For cereals containing gluten or nuts, also choose the kinds. You can add a station
note and enter several guests. The answer belongs to the people at the table and is shared by
their bills.

If payment sends dishes to the kitchen and the table has no allergy answer yet, the till asks you
before taking payment. Answer to continue with the same payment. Cancel returns you to the payment
screen without taking any money.
After you choose the dishes, the last button is **Continue**, or **Continue anyway** after an allergy alert.

On each guest’s page, choose their dishes. A choice covers the whole order line, even when it
has two portions. A dish left unchosen is for the table. The till checks it against every guest
you entered. It checks a chosen dish against its guest’s allergies.

**Allergy alert** lists each dish whose ingredients or extras match those allergies. Choose **Back**
to review your choices or **Send anyway** to confirm the order. Check ingredients yourself when the
till marks a dish or extra **Not reviewed**.

On a shared dish, the kitchen sees each affected guest’s name and only the allergens that match.
If you confirm a clash for May’s dish, the kitchen sees **Sent anyway** when the same
allergens still match. Editing May’s dishes alone never confirms a clash.

Later sends show the new dishes. Use **Back** beside the first guest’s heading to review the saved
allergies. To edit the answer from the table, tap **Change** beside it or tap the table name and
choose **Allergies**. Choose a guest to edit their details and dishes, including dishes already
sent. You can also remove a guest. When you remove the last guest, the **Allergies** answer stays
until you change it.

At the counter, when **Pay** asks about allergies, choose **None** or **Add allergies**.
Enter the guest's allergies and choose their dishes. **Continue** takes you back to **Pay**.
Check the name and allergies there. Choose **Change** to review the dishes before you pay.

Moving a counter bill to a table also checks that table's answer and offers the arriving dishes.
Cancel leaves the bill where it is. If the table changes while you answer, review the refreshed
information and confirm again before the move proceeds.

If the move highlights a guest detail, correct it and continue to the dish assignments. Your
correction stays in place through background refreshes; a new refusal can highlight it again.

The station keeps its first allergy copy with each dish. A later change reaches it as a separate
notice to acknowledge. Read how [station allergy copies and corrections](kitchen-service.md#allergy-copies)
stay with the work.

## Mark a dish sold out during service {#sold-out}

In the dashboard, open **Products** and turn off **Available** on the dish or size. On a phone,
open its **⋮** menu and choose **Mark sold out**. Its row shows **Sold out** and the
change takes effect on every menu that sells it. Turn the switch on or choose **Mark available**
when it is ready again.

Follow the same steps on an extra’s own product row. To put an option choice on or off sale,
edit the choice in [its option list](modifiers.md#kinds).
