# Shared UI pieces

[DESIGN.md](../../DESIGN.md)'s Patterns say which piece draws each kind of thing, and it wins where this list disagrees. Use this list to find the shared control for your screen. The workbench shows the examples in
light and dark. Run `pnpm --filter @waitron/ui dev` and open the address it prints. A source
link stands in for a workbench example where there is none. For the component inputs and events,
see [Primitives](design-system.md#primitives).

## Actions and choices

- `wt-button` draws a text action with optional icon, a busy state, and an unavailable state that looks disabled but still answers a tap so the screen can say why. Set `href` for navigation and style either mode through the `button` part. See **Pay**, **Searching…**, the greyed-out **Pay** and **Charge** beside it, and **Dialog examples**.
- `wt-icon-button` draws an icon-only action with an accessible label. See **Add** and **Select basket** beside the button examples. `--wt-icon-tooltip-above: 1` opens its label above it; `--wt-icon-tooltip-end: 1` ends the label where the button ends.
- `wt-icon` draws a registered icon. See the cart beside **Basket** and the two-person icon on the bill menu’s table link and the Guests row.
- `pairedHeadingTick` draws the green check beside a paired device or card reader’s name in Dashboard. [Source](../../packages/ui/src/paired-heading.ts)
- `largeSuccessMark` draws a check on a solid green disc above the device’s pairing confirmation, Paid, the refund’s done screen and the drawer close’s done screen. [Source](../../packages/ui/src/success-mark.ts)
- `wt-choice-row` offers a choice with a heading and explanation. See **Demo**, **Prepare your restaurant** and **Live**.
- `wt-choice-tile` marks a selected option in a group of large buttons or pills. Its button sits in its own shadow root, with no field name or error link, and its pill draws no check. In the default or large size, an enabled immediate tile makes room for the label before filling out the hint at the end. Both can wrap in a narrow tile. With `size="row"` and `check-position="none"` it is an action row: a leading icon, the label and a hint at the end, or under the label when the line has no room for it, as in Find a bill's Full invoice instead, Defer payment and Reopen bill (only Full invoice instead has a hint), and the found receipt's Print again, Make it a full invoice, Change customer and Refund. With `size="large"` it is a 64 px tile with a 20 px label and an 18 px hint, as in the guest's 5%, 10% and 15% on **Leave a tip**. `accessible-name` gives a tile whose label is a sign, such as the Discount sheet's "…", its spoken name. `busy` marks a tile waiting on its own press, as the Discount sheet's chosen tiles are while the sheet is busy: it keeps its focus, is announced as busy and unavailable, and ignores taps and Enter or Space, including a press begun while busy and ended after. Its pill is also Fix my hours' **Rota** button, which fills a shift's clock-in and clock-out and stays pressed while they match. [Source](../../packages/ui/src/components/wt-choice-tile.ts)
- `tablePicker()` and `tablePickerStyles` draw the till's list of tables a person picks one of, each row `tableTarget`'s tile: the table's own name in bold with no word in front ("2", "B1"), its condition as a hint ("Seated" for a party with no name of its own, "Free · Closed" in a closed zone), and a table that cannot be chosen greyed, its state ("Needs clearing", "Needs moving") as its hint. With no tables it shows the caller's sentence through `emptyReadMessage`. Given a counter, it draws The counter first through `counterTarget()`, hinted Closed while its zone is closed. `pickableTables()` keeps every seated table and a free one only where its zone seats guests, sorted by name. The parked-orders list's Move to table, Join a table and Find a bill's Reopen bill use it, the last with The counter; Move this bill draws the same table rows itself, with `counterTarget()` first. [Source](../../apps/till/src/widgets/table-picker.ts)
- `wt-segmented-control` offers a short, visible list of mutually exclusive choices in the shared medium text size. It balances wrapping labels on rows that stay in view. See **Anyone**, **Staff only** and **Nobody**.
- `togglePill()` and `togglePillStyles` draw a wrapping group of pills where several can be on at once. Each button sits in the screen's own root with its field name, error id and focus, and an on pill shows a check. See the allergens and diets in a product's details. [Source](../../packages/ui/src/toggle-pill.ts)
- `wt-row-actions` opens actions attached to a row or a trigger. See **Table 4** and **Team actions**.
- `unsentRowMore()` draws a till dish not yet sent as a ⋮ (`wt-row-actions` with `bottom-sheet`) whose sheet has the sent dish sheet's top without its Sent caption, then the dish's choices; the holder adds `actionChoiceStyles`, then `dishSheetStyles`, and sets its `clear` to the dish's row. See an opened parked dish on the Counter, where it sits in the row's end column on the controls line. [Source](../../apps/till/src/widgets/unsent-row-more.ts)
- `popupSurfaceStyles` supplies the border, background, corners and shadow for anchored panels. [Source](../../packages/ui/src/base-styles.ts)
- `actionChoiceCheck()` and `actionChoiceStyles` mark the checked menu choice with a tick and keep the labels aligned. See the language and theme choosers. [Source](../../packages/ui/src/components/wt-row-actions.ts)
- `choiceGroupStyles` lays out a menu row that names a joined bar: the label muted and small at the start, the bar at the end. `themeChoices()` with `layout: "group"` and `wt-language-chooser`'s `group` layout use it; the host of `themeChoices` adopts it. See **Theme** and **Language** in a handheld's More menu. [Source](../../packages/ui/src/components/choice-group-styles.ts)
- `choiceChip()` draws a rounded trigger for one selected choice. See **Any staff** and **Any kind** in Find a bill, and the guest's language on the guest's bill. [Source](../../packages/ui/src/components/choice-chip.ts)
- `wt-menu-row` lays out a menu action with optional leading content, its value and its trailing indicator. Open **Table 4** and look for **Allergies**. For a person in Find yourself, give the row their name and put `wt-initials` in `slot="leading"`. In **Set someone's PIN**, use `description` for the PIN state under the name. Use the `label` part when the row label needs its own typography, as in the bill menu’s table link.
- `kitchenNoteActionRow()` draws the Kitchen note action in the table menu on Floor and Order. Open either menu on a table with a saved note. [Source](../../apps/till/src/widgets/table-party-actions.ts)
- `accountTimeRows` and `accountSettingsRows` draw the two groups in **You**. Use
  `till-own-account-editor` for Change PIN, Language and Phone on the signed-in till and on
  a You-only visit. [Source](../../apps/till/src/screens/till-own-account-editor.ts)
- `wt-answer-row` offers an answer with optional detail and amount. Set `chevron` for an answer that opens a further step; every answer in the same list then keeps the chevron's room, so amounts line up. Set `opens` for the chevron on a bordered surface. While `busy` it shows a spinner and ignores taps and Enter or Space, including a press begun while busy and ended after. See **Started**, **Kitchen**, **Complaint**, **Full invoice F/3** and **Not made** below **2 Croquettes**.
- `wt-help-switch` toggles help mode for the screen. See the Help switch in **Team**.
- `wt-help-tooltip` adds a short explanation and guide link. Turn on Help in **Team** and open the bubble beside **Selling unit**.
- `wt-language-chooser` offers the available interface languages. See the language selector beside the theme selector near the bottom.
- `wt-theme-chooser` offers the display themes. See the theme selector beside the language selector near the bottom.

## Fields and forms

- `fieldStyles` draws the editing line and keyboard focus ring for underlined field components. In a screen, use those components. [Source](../../packages/ui-core/src/field-styles.ts)
- `wt-input` takes a single line of text. See **Weight (kg)** and **Password** in **Ticket**.
- `wt-date-range-filter` lets you pick a named date range or show its From and To fields. Set `preset-field` to show the presets as a field in a Filters panel. See **Dates** below **Kitchen**.
- `wt-textarea` takes several lines of text. See **Description** and **Kitchen note** below **Kitchen**.
- `wt-price-input` takes money or a decimal with a fixed unit. Set `fixed-unit`, `unit="%"` and the decimal locale for a percentage. The sign follows the entered number. Once you leave the field it uses the shared percentage format and keeps the entered value for submission. See **Price (comma decimal)**, **Price by weight** and **VAT rate**.
- `pinDots` and `pinDotsStyles` show a dot for each digit typed on the till PIN steps. [Source](../../apps/till/src/widgets/pin-dots.ts)
- `todayShiftBox` and `todayShiftStyles` show the current or next shift today above Clock in and on You. Fetch the shifts with `readTodayShifts` so a shift that began yesterday can still show. [Source](../../apps/till/src/screens/till-clock-in-screen.ts)
- `amountEntry` pairs the till’s amount field with its keypad and keeps the device keyboard shut; a screen using it adds `typedAmountEntryStyles` to its styles, and Cash and the guest’s custom amount, which mark the field the keys type into rather than the keypad, also add `keypadAmountEntryStyles(container)`, and `sidewaysAmountEntryStyles(layout, entry)` to put the field beside the keypad on a phone held sideways. Its optional `locale` writes the amount and the keypad’s decimal key in that language, such as the guest’s (default: the staff’s); the keys’ spoken names stay in the staff’s language, marked with it. Guard: "leaves no screen drawing a typed amount without its styles" in `till-amount-entry.test.ts`, weaker than its name: it reads each file's text for the name, not its styles list. [Source](../../apps/till/src/widgets/till-amount-entry.ts)
- `till-numeric-pad` draws the till’s amount and PIN keys using `wt-button`. On devices whose primary pointer cannot hover, tapping a key leaves its border the same colour as the resting keys. With a mouse, hovering accents the key’s border. [Source](../../apps/till/src/widgets/numeric-pad.ts)
- `otherCardPay()` and `otherCardPayStyles` draw the till's **Other card machine** screen: the steps for keying the amount into the venue's own machine, a picker of the machines the venue lists (or the one listed machine's name once it is chosen, and nothing when it lists none), the optional operation number, what a sticker's tap or scan did, and **It went through** and **It was declined**. The caller keeps the choice and what was typed, and sets `refused` to say the chosen machine is no longer available. Table Pay, Counter Pay and a presented bill's Pay use it. [Source](../../apps/till/src/widgets/other-card-pay.ts)
- `wt-number-stepper` takes a whole number with step buttons, optional bounds and a trailing unit. See **Minimum**, **Maximum**, **Quantity** and **Late after**.
- `wt-stepper` adjusts a quantity in place. See **Burger** and **Guests** below the number fields.
- `wt-count-row` lays out an inline count with step buttons. See **How many** below **2 Croquettes**.
- `renderRadioChoices` draws labelled Dashboard radio choices with a hint and an error linked to the selected or first radio. See **What will it be used for?** when pairing a device. [Source](../../apps/dashboard/src/widgets/radio-choice-row.ts)
- `renderTillKitchenChoice` draws a kitchen board selector with `wt-segmented-control`. It shows the selected board’s description and scope below the bar. See **Kitchen screen** on a kitchen profile and **What it can do** on a till profile. [Source](../../apps/dashboard/src/widgets/device-profile-kitchen.ts)
- `wt-combobox` lets someone choose one or more options, with search where needed. See **Favourite tag** and **Dietary tags**.
- `printerDetail` gives the muted text after a printer's name in a printer list (a `wt-combobox` row or the device profile's printer table): its paper and, when known, its state. See **Printer** in an order's **Print / Reprint** dialog. [Source](../../packages/ui/src/printer-detail.ts)
- `wt-switch` changes a setting between on and off. See **Training mode** and **Enabled** in **Ticket**.
- `switchWithHint` draws a Dashboard switch's hint under its label, smaller and muted, and hides it from screen readers, which hear the switch's own `description`. See **Prints its own slip** on a card reader and **Offer tips at the till** in Venue settings. [Source](../../apps/dashboard/src/widgets/switch-hint.ts)
- `wt-slider` adjusts a value along a bounded range. See **Columns** in **Ticket**.
- `dashboard-image-upload` opens the image library. Use its venue-logo variant for Appearance
  and Customer menu. Give a refusal to the picker so it shows under the right logo.
  [Source](../../apps/dashboard/src/widgets/image-upload.ts)
- `wt-file-input` picks one or more files. See **Photo** and **Photos** above the **Team** tab.
- `wt-address-lookup` suggests addresses from a provider while accepting street text. See **Street address** in **Ticket**.
- `wt-colour-chooser` picks a named colour and shows what already uses it. See **Colour** in **Ticket**.
- Use `colourValueField` for the brand and page colours you can set to a hex code. The square opens the colour window. The blank code field names its default. [Source](../../apps/dashboard/src/widgets/color-field.ts)
- `wt-master-key-input` accepts a master key for a restore or recovery. See the master key field below **Unpaired**.
- `wt-master-key-box` shows the saved master key when someone reveals it. See the key box below **Unpaired**.
- `wt-qr-scanner` reads QR codes from a camera. Select **Show the framed camera** in **Ticket**.
- `wt-form-actions` aligns the form's Save and Cancel controls. Select **Open form modal**. Set `stacked` to give each action a full-width row of its own, as on a phone where a pair would not fit on one line (**Find a bill**). On the till its buttons, links apart, are 52 px tall with 16 px labels unless the screen sets its own size; elsewhere they are the usual button size. Its message, and a `wt-dialog` footer's, can be drawn by the app instead of the red line (`setFootMessageDrawing`), floating above the buttons.
- `wt-invoice-email-dialog` collects the customer's email for the till and dashboard. Pass the screen's labels and send callback. Select **Open invoice email**.
- `invoiceIdentifierFields` draws the customer number, identifier type and issuing country. Pass the screen's labels, errors and change handler. See **Invoice identifier**.
- `wt-invoice-recipient-fields` draws a full invoice's company form: the identifier, legal name, country and address, and how the invoice is sent. Pass the screen's labels and locale. [Source](../../packages/ui/src/components/wt-invoice-recipient-fields.ts)
- `wt-form-error-summary` draws a summary of a form’s validation errors. In **Team actions**, choose **Add team member** and select **Save** with the name blank. Use inline errors. Pass the count to `wt-form-actions` on a long form and show a factual request refusal there on either form. [Forms](design-system.md#forms)

## Layout and navigation

- `renderBoxPage` draws the box's standalone card and logo for server-rendered pages. Use `renderBoxMessage` when the heading and browser tab title match. Use `BOX_FORM_STYLE` for the card's form fields and buttons. It uses the same pointer and keyboard handling as the apps. [Source](../../apps/server/src/guide-pages.ts)
- `wt-card` groups related content on one surface. See **Ticket**.
- `wt-disclosure` opens a section from its heading row and can show a summary while closed. See **Kitchen**, **Descriptors** and **SumUp comparison**. **Done** in Till Order uses its leading triangle with the count at the far end. On a touch screen, a tapped heading keeps its resting background, including a colour supplied through `--wt-disclosure-header-bg`.
- `wt-tabs` switches between views without leaving the screen. See **Status**, **Team** and **Menu**. Set `marked` to flag a tab with an invalid setting, as in **Device profiles** and **Department settings**. A Help-mode badge sits after the label and any warning triangle. To link it to the guide, pass `help.guideHref` and `help.guideLabel`. See **Device profiles** → **What it can do**.
- `wt-data-table` arranges records in columns with optional search, sorting and filters. The table card and toolbar share the same side edges. In a flat table with static rows or individual cell controls and no totals, set `pinned: "start"` on the first column to keep its labels visible as you scroll sideways. Give the label `part="pinned-label"` to wrap long names. The divider stays while the table overflows, and the trailing edge fades while more columns are off-screen. See **By department** on **Overview** and **Sales & takings**, and **Device profiles** → **Printers**. Tables with row-opening actions need a row-sized opening control before using this option. Set `loading` for timed placeholders and `readError` for a retryable list failure. The failed-load panel floats over the dimmed rows below their headings or sits in the empty list slot. Search and Filters stay available through either state. Use [the table's shared filter panel and tags](design-system.md#remembered-searchable-filterable-tables) for any fields your screen supplies. The filter panel puts its buttons on separate rows when their labels cannot fit together. `tableFilterSectionStyles` gives slotted fields the same spacing and separators as column filters. Select **Team**, **Menu** or **Invoices**.
- Use the shared `rowLinkColumn` from `packages/ui/src/row-activate.ts` when a row’s only action opens its record. It marks the row link with a › chevron in the pinned end column. In a column that also holds menus, use `rowLinkChevron` for the rows that only open. See **Invoices**, **Orders** and **Fiscal filing**.
- Put a `wt-date-range-filter` that filters one table in `wt-data-table`’s `toolbar-date` slot. The chip appears before Filters, including when the table is empty. The From and To fields open on the next line.
- `titleRowStyles` puts a dashboard page’s title on the left and its main action on the right, in a `.heading` row. See **Devices**, **Card readers** and **Orders**. [Source](../../apps/dashboard/src/widgets/title-row.ts)
- Give `wt-data-table` a `phoneRow` callback to draw a bold title, an optional value at the end and muted details when the table is 48 rem wide or less. The table keeps its existing row controls and reveals focusable headings on keyboard focus. Static headings that repeat under a group stay available to screen readers while hidden on a phone, as in **Periods**. A top-level row starts at the usual text inset when it has no leading expand control. `disclosure` moves the separate expand control beneath the details, as in **Products** and **Floor plans**. The count button can announce the row name as its description. Its 44 px tap target uses the cell’s bottom padding. `phoneRowLabelled` keeps a detail’s label beside its value, as in **Staff roles** and **Prep stations**. `phoneRowJoined` puts the commas or dots between a row’s names or details, as in **Products** and **Devices**. See also **Users**, **Card readers** and **Device profiles**. [Source](../../packages/ui/src/components/wt-data-table-phone-row.ts)
- `wt-full-screen-panel` keeps the header and footer in view while the body scrolls. [Source](../../packages/ui/src/components/wt-full-screen-panel.ts)
- `wt-top-bar` gives a screen its title, back or close action and a trailing action. The order uses Tables as the accessible name of its 24 px home icon. [Source](../../packages/ui/src/components/wt-top-bar.ts)
- `wt-foot-button-bar` lays out the primary actions and secondary link at the foot of a panel. A line in its `message` slot is a row of its own above them, as the Paid screen's refusal line is. In a row, every visible action on a line is as tall as the line. An action's words are balanced across the lines they take (`text-wrap: balance`). [Source](../../packages/ui/src/components/wt-foot-button-bar.ts)
- `renderOrderFoot()` draws Menu, Pay and Send for till orders using `wt-foot-button-bar`. The table order uses the shared 52 px action size at both widths. On an editable order with no dishes, Send stays visible and disabled. When more than one bill owes money and the order has buttons, the dock keeps the table balance above them. The main action becomes Finish table once the table is paid and has no dishes to send. [Footer](../../apps/till/src/widgets/order-foot.ts), [table dock](../../apps/till/src/screens/till-table-order-screen.ts)
- `till-menu-browser` draws the till's dish tiles. On a wide paid table, the first dish tap opens an editable bill, then uses its menu's usual dish picker. [Source](../../apps/till/src/widgets/menu-browser.ts)
- `OrderMenuBrowser` supplies the dish browser, period dropdown and diet filter for Counter and Table Order. Each screen supplies its own order, menu eligibility and last-orders state. [Source](../../apps/till/src/widgets/order-menu-browser.ts)
- `SidewaysFoot` tells a till screen whether the phone is on its side, where the screen draws its foot as a row with the main button last (put the buttons in order with `mainLast` from the same file), and focuses the new copy of a marked foot button that held focus when an update leaves nothing in the screen focused ([the exact rule](design-system.md#full-screen-panels-and-payment-controls)). [Source](../../apps/till/src/widgets/sideways-foot.ts)
- `wt-selecting-header` shows the selected count and Cancel. Its dashboard layout keeps the actions above the table while you scroll and moves secondary actions under More actions on a narrow table. See **3 selected** below the course headings.
- `wt-dialog` opens a modal with a heading, body and footer. Use `form-width` for a short form, as in **Card readers** → **Add reader**. Set `description-subtitle` when the line under the heading is only a day or a board’s name, as in the kitchen’s **Columns** window. Select **Open dialog** to see **Void sale**.
- `wt-modal` sizes a dialog for a form. Select **Open form modal** to see **Add printer**.
- `invoicePreviewPages` draws invoice page images in order. **Invoices** fits the pages inside its window and sizes receipt images by their print area. **Printers** keeps the print scale and lets you pan on a narrow screen. [Source](../../apps/dashboard/src/widgets/invoice-preview-pages.ts)
- `wt-sheet` gives a sheet its heading, handle and content area. See **Tables** below **Table 4** and **Till menu**.
- `wt-step-sheet` gives a till sheet a heading, a back action and a swipe to dismiss; its page
  closes it, and `requestClose(reason)` asks the page to, as Escape does. The copied-bill
  question uses its modal mode. It sits over a frosted page with a grey line along its edges, and
  slides or fades in ([how it looks and moves](design-system.md#menu-sheets)). Beside an order
  column, its wide panel stays below the column's top.
  After you tap an answer, the next step takes focus without drawing a ring. Select **Step sheet** in
  the workbench to see **Why?**.
- `floorMoveTargets` and `floorMoveConfirm` give the till’s delivery and booking moves the same table
  tiles and confirmation layout inside `wt-step-sheet`. Supply the picker’s empty state and table
  renderer. The booking move shows a destination’s next booking in the tile’s hint.
  [Source](../../apps/till/src/widgets/floor-move-steps.ts)
- `wt-floor-plan-canvas` edits the position and shape of tables on a floor plan. Give a table a `shortLabel` for rooms where a full name does not fit. See the upper floor preview with **T1**, **T2** and **B1**.
- `wt-floor-map` shows tables and their service state. See the lower floor preview with **Terrace 6** and **Terrace 7**. Set `tableActionsDisabled` to keep a map readable and navigable while its table actions are unavailable. Set `swipeZones` for a swipe that pages to the room on either side. `slideAway` and `slideIn` keep the slide going when a page replaces the map or changes its room without a swipe, and `slideBack` undoes a `slideAway` still running. A page draws arrow buttons to the rooms either side with `renderPageArrows` and `pageArrowStyles` (`packages/ui/src/components/floor-map-paging.ts`), as the till does at phone width on every floor page at the ends of its dots line. Set `corner` to an element drawn over its top right corner and a fitted map keeps its tables clear of it. [Source](../../packages/ui/src/components/wt-floor-map.ts)
- `till-floor-key` draws the floor map's **Key** button and the sheet it opens: each table colour and border, each swatch painted with the map's own fill and ring styles. The till's room map holds one in its top corner, hidden while a notice is over the map. All zones holds one in a row above its room cards. [Source](../../apps/till/src/widgets/floor-key.ts)
- `floorCounterCards()` draws a card for every counter the device can use in **All zones**, with its Ready, Preparing and Parked counts and a dot for its most urgent preparation alert. The name and count labels start at the same inset, and cards beside each other align their count rows. Tap a card to open that counter's list. The card dot and the jobs list read the same Preparing rows. [Source](../../apps/till/src/screens/floor-counter-cards.ts)
- `floorZoneDot()` draws one alert mark in the zone chooser, on a room or counter card and in the other-zone alert strip. The chooser draws it at 12 px, after the Ready count on a Counter row. Pass the alert words when the dot replaces a visible label. [Source](../../apps/till/src/widgets/floor-zone-dot.ts)
- `wt-table-token` draws one table and its service indicators. [Source](../../packages/ui/src/components/wt-table-token.ts)

## Status, identity and order details

- `wt-banner` shows a message across a page with space for an action. See **Waitron was updated.** with **Reload**, and the Printers attention line with **Show only these**. With `variant="panel"` it draws the till's danger panel, such as **Can't reach the box.** with **Try again**. Use `variant="floating-dismissible"` for a Dashboard list refusal and, on the till, a refusal on a table's order, with a warning icon, a factual sentence and a thin Close mark. Set `holds="parts"` when it also has a button, or a second, separate message under a dividing line. [Source](../../packages/ui/src/components/wt-banner.ts)
- `ListRefusalActions` clears a floating Dashboard refusal on a list action or Close. Use `row-refusal` below table headings, including the first set of repeated headings in Periods. In an editor, render it at the top of the scrolling body. Close moves focus to the list or page heading without scrolling and keeps the editor open. A caller can exclude events caused by restoring a view. [Source](../../packages/ui/src/list-refusal-actions.ts)
- `RefusalBox` draws the till app's refusals above the foot a screen reports through `RefusalFoot`, or as a red band while no foot is reported. It floats over the page and moves nothing. The person's next change to a dish on a table's order ends a refusal, unless it says what became of a payment. Where pressing ✕ left focus on it, focus moves to the foot. See a table's order. [Source](../../apps/till/src/widgets/refusal-box.ts)
- `till-foot-refusal` is the till's drawing of every shared buttons row's and window foot's message, except the foot of a window set `footer-message-as-line`, which keeps the red line: `RefusalBox`'s red box, floating above the foot's line. It hides a form's summary (`form.fix_fields`) while a field's own error lies under it. Its ✕ ("Close message") hides the words without touching the window's state; the window remembers it across its steps until the words go or change, the window is opened again, or its main button, a greyed button that still answers taps or a marked next step (below) is pressed. Where pressing ✕ left focus on it, focus moves to the window, or on a page to the buttons row, without scrolling. Where a window's next step is drawn above its foot, put `data-refusal-steps` on that step or on what holds it: the box then leaves room under it and scrolls the step clear, unless the message is too long for the window to show both. A main button there is always the one scrolled clear. Where there is none and the buttons run longer than the space above the box, it scrolls the one pressed clear, or nothing if none was pressed; choice tiles with none pressed are scrolled to the lowest. Where the window has nothing else to show, put it on an empty `div` above the buttons, which keeps the box off the heading: see a refused **Check the time**. Where a help line stands under the step, put `data-refusal-step` on what holds the two, so the line is scrolled clear too. See an unfinished refund's **Finish**. Leave a line out of the window while it says the same as the box. Importing it sets the drawing. [Source](../../apps/till/src/widgets/foot-refusal.ts)
- `dangerPanelStyles(selector)` and `dangerPanelIcon()` draw the till's danger panel on a screen's own markup: the pink lifted panel with an icon, a bold title and its button at the end of the title's line, or under the words when the line is too narrow. See the till's Counter "could not refresh" notice. [Source](../../packages/ui/src/danger-panel.ts)
- `wt-demo-bar` shows the current mode and navigation in the dashboard's practice environment. [Source](../../packages/ui/src/components/wt-demo-bar.ts)
- `wt-notice` displays a short message near the affected content. See **Unpaired**.
- `wt-toast` announces a short, dismissible message such as a saved result or Undo. Its notice action moves below the message when the two would squeeze the text. An info notice has a thin border all round and no coloured edge. See **2 new alerts**.
- `wt-spinner` shows that work is in progress. See the spinners beside **Searching…**. The Demo card reader uses its still decorative ring while staff choose a result.
- `wt-placeholder` reserves space for content while its first read is pending. See the grey shape beside the spinners.
- `wt-count-badge` shows a count in a small badge with an optional status colour. The shared table puts its notice badge beside the funnel inside the Filters button. See **3**, **12**, **120** and **5** below the spinners.
- `dashboard-status-dot` puts a small coloured dot, a hollow ring or a small spinner before a dashboard status word, which carries the meaning. It carries its own styles, so it works inside a `wt-data-table` cell. See a printed job's status in the print preview and in the Printers jobs table's Status column, and **Unpublished changes** in the Menus list. [Source](../../apps/dashboard/src/widgets/status-dot.ts)
- `wt-lozenge` shows a short status in a soft-tinted badge, grey, blue, green, amber or red by what it says. See [Status badges](design-system.md#status-badges-wt-lozenge). [Source](../../packages/ui/src/components/wt-lozenge.ts)
- `pairingRequestCard` draws each waiting device or print agent in a card with its name, elapsed request time and actions. Use `pairingRequestButtons` for Deny and Pair and add `pairingRequestStyles` to the screen. [Source](../../apps/dashboard/src/widgets/pairing-request-card.ts)
- `wt-relative-time` shows a time relative to now. See **Updated** and **Closes** above **Ticket**.
  Set `recent-label` to the translated first-minute phrase, as in the pairing request card.
  Set `day-only` for a last-seen time: "Now" under a minute, "25 min ago" or "3 h ago" on the same date in its `time-zone` (hours, never days, even on the 25-hour day the clocks go back), then the day alone, "Yesterday" or "3 Nov", from the first moment of the next date. A moment more than a minute ahead of the clock, or one that does not parse, draws nothing: check it first with `isDayOnlyTime(datetime, now)` and show the screen's own mark for an unknown time. Add `mid-sentence` when the words follow others, as in "Seen yesterday": "now" and "yesterday" then start in lower case. In the Dashboard, pass `dayOnly: true` (and `midSentence: true`) to `relativeTime`. [Source](../../packages/ui/src/components/wt-relative-time.ts)
- `inheritedMark` draws the shared inherit arrow and a muted name for a device that takes a setting from its profile, and tells screen readers it comes from the profile. `inheritedNote` draws the muted note under the table explaining it, with the sentence you pass. Both carry their own styles and spacing, so the mark works inside a `wt-data-table` cell. [Source](../../apps/dashboard/src/widgets/inherited-mark.ts)
- `wt-initials` shows a person's initials in place of a photo. See the two initials badges beside the counts.
- `personInitials` gives you the same initials when you draw your own badge, as the Dashboard account button does. [Source](../../packages/ui/src/person-initials.ts)
- `wt-venue-logo` draws a venue logo at the size needed for a banner, bar or sign-in page. See the paired logos near the bottom.
- `wt-waitron-lockup` shows the Waitron mark and wordmark. See the Waitron logo above **Powered by**. A screen that sets its width from the height it wants multiplies that height by `LOCKUP_ASPECT`, as the Dashboard's Appearance preview does.
- `wt-powered-by` shows the platform credit with the Waitron wordmark. See **Powered by** at the bottom.
- `wt-amount-block` shows a formatted amount with a label and optional breakdown. [Source](../../packages/ui/src/components/wt-amount-block.ts)
- `counterFloorRow()` draws the order number, dishes and elapsed time with the amount or action at the right. In Preparing, the minutes turn amber or red at the kitchen deadlines. An expanded row shows the full dish list below the heading. The Counter uses it for sent orders, moved bills and parked orders. The row opens the order, with separate controls for its action and menu. [Source](../../apps/till/src/widgets/counter-floor-row.ts)
- `wt-share-list` shows the payment state and amount of each share of a bill. See **Shares** above **Photo**.
- `wt-course-heading` shows a course name, its service state and an optional action. Till Order gives it an expanded state to let staff fold the dishes from the heading. It uses `wt-lozenge` for the grey Held status. See **Drinks · fired 12 min ago** and **Mains · held**.
  The till’s New order and sent groups share [the heading drag visuals](../../apps/till/src/widgets/course-heading-drag-paint.ts).
- `wt-dish-facts` groups a dish's name, price and other recorded details. It uses `wt-disclosure` for its icon row, with the dish-facts chevron, a clear background under the chips and a rounded keyboard focus outline. See **2 Croquettes**.
- `wt-dish-pick-row` draws a dish row that a person can select. [Source](../../packages/ui/src/components/wt-dish-pick-row.ts)
- `wt-text-preview` shows read-only text exactly as given, such as a report, in a named block that wraps long lines and that a keyboard can reach. See the grey report block below **Report a problem**. The shared UI guard refuses a literal `<pre` opening tag with `role="region"` elsewhere. It can miss a role set by a binding or a script, a tag with `>` in an earlier attribute, a region drawn without `<pre`, and markup built from pieces. It skips tests, the UI demo and the server's string-built pages, which cannot load a Lit component. [Source](../../packages/ui/src/components/wt-text-preview.ts)

## Confirmations and recovery

- `wt-delete-dialog` explains what deleting an item affects, shows any choices and lets the screen keep Delete disabled when a choice or refusal blocks it, or replace the refusal list with its own words and Try again. A failed preview uses the shared panel in the dialog body. Its Try again asks for the preview again while Cancel stays in the footer. Set `nameInHeading` to name the item in the question. It draws its `irreversible` sentence bold, and an optional `note` draws any other closing line plain, just before it. A close-only refusal can name a primary action with `blockedPrimary`, while the safe button gets focus. Use `confirmDescription` to give the native Delete button the same explanation that appears beside an unfinished choice. [Source](../../packages/ui/src/components/wt-delete-dialog.ts)
- `till-supervisor-override-dialog` asks someone allowed to approve for their PIN. Drawn plain, it is
  a window over the page, as a late send uses. With `inOrderColumn`, that window is centred in the
  order column where the order has one, as over the discounts check and the changed-dish question.
  With `sheet` (a heading and a prompt) it is a full-screen sheet of its own, as a Counter custom item and a give-back use. With
  `step` it draws no window: it is one step of a sheet the host owns, with **Who approves**, the PIN
  pad, and **Cancel** and **Authorise** at the bottom. Every form shows one dot for each digit typed
  and none before the first. In every form a refused PIN says **Wrong PIN.** or **Too many wrong
  PINs.**, the latter followed by the seconds left while the box makes that approver wait. Use `step` when a sheet needs an approval to finish what it is doing;
  [`approvalStep`](../../apps/till/src/widgets/approval-step.ts) draws it inside the dish Cancel,
  Discount and extra's Cancel sheets. [Source](../../apps/till/src/widgets/supervisor-override-dialog.ts)
- `wt-unsaved-changes` presents the leave or stay choice for an edited draft through `LeaveController`. [Source](../../packages/ui/src/leave-controller.ts)
- `wt-stop-screen` covers the screen when a condition blocks work. Select **Show disk warning**.
- Use `ProblemReportController` to open **Report a problem**. The app supplies the entry, report details, translated words and Cloud access where available. The controller handles the draft, preview and download through `wt-report-dialog`. The shared UI guard checks literal dialog tags and named imports of the report builders through `@waitron/diagnostics` and its subpaths. It can miss namespace or relative imports, re-exports, dynamic imports, computed names and constructed markup. The UI demo is outside the scan. [Source](../../packages/ui/src/problem-report.ts)

## Helpers

- Use `tickList` and `tickListStyles` to show a searchable checkbox list with bulk selection and a selected count. See **Add products** in a menu section. For a short group with full-size checkboxes and no row dividers, use `tickListRows` inside `class="tick-list tick-list-full-size"`. See the paired reader’s profile step. [Source](../../packages/ui/src/tick-list.ts)

- Use `requestPasskeyAssertion` for the browser's passkey prompt or email-field autofill. Call `supportsPasskeyAutofill` before offering autofill and `cancelPasskeyAuthentication` when leaving an active browser request owned by the screen. The screen owns server requests and how it handles the browser's answer. Use `wrongAddressOr` to turn the browser's refusal of a passkey at this address into `passkey.wrong_address` carrying the address the server names, and `linkAddress` to draw that address in a message as a link. The shared UI guard checks named imports of the assertion, autofill and cancellation APIs from `@simplewebauthn/browser` and its subpaths. It can miss namespace and default imports, dynamic imports, re-exports and direct browser calls. It skips tests and the UI demo. [Source](../../packages/ui/src/passkey-sign-in.ts)

- Use `signInInPlace` when a Dashboard screen offers the in-place sign-in for a permission it was refused. The Dashboard runs the sign-in, and a submitted sign-in can take the screen off the page, so the screen passes nothing that would stop it. To keep what the person typed, pass a `handOver` naming a `key`, the `value` to carry and the draft scope's id as `draft`; the replacing screen reads it once with `takeHandOver(key)`. A screen still on the page when `signInInPlace` returns calls `takeHandOver(key)` itself, so no later screen reopens it. Moving to another page address drops the hand-over. A Google sign-in leaves the page, and the hand-over does not survive it. [Source](../../packages/dashboard-kit/src/contract.ts)
- Use `MediaQueryController` to draw a Lit element differently on either side of a screen width or other media query, rather than reading `matchMedia` yourself: its `matches` follows the query while the element is on the page and redraws it when the answer changes. The till's sideways foot, Floor, Counter and table order use it, and so does Fix my hours, to stack its buttons on a phone. [Source](../../packages/ui/src/media-query-controller.ts)
- Use `guidePageHref` to link a browser screen to a guide page or section in the screen’s locale. The Till, Dashboard, VeriFactu and Venue Service each keep a `guideHref(key)` wrapper to choose the destination from their own typed list. [Source](../../packages/ui/src/guide-page-href.ts)
- Use `saveFile` to download a Blob or `saveFileUrl` for a URL you already have. With `saveFileUrl`, the caller controls when to revoke a Blob URL. ESLint flags direct `.download` assignments on any object in `.ts` files under `apps/` and `packages/`, excluding `*.test.ts` and the helper. The rule misses computed keys, `Object.assign`, attribute calls, markup and scripts inside strings. [Source](../../packages/ui/src/save-file.ts)
- Use `qrSvg` for an inline code, `qrPngDataUrl` for an image or download, and `qrModules` when you need to draw the squares yourself. ESLint's import rule blocks static imports of the encoder packages outside the shared module. [Source](../../packages/shared/src/qr.ts)
- Use `renderBoxLabel`, `boxLabelAddress` and `drawBoxLabelQr` to show the case label for a box's emergency switch page. [Source](../../packages/ui/src/box-label.ts)
- `wt-drag-copy.ts` shares the tilted copy, dashed empty slot and drop line styles. The copy sits under the pointer in lists and below it in trees, zones and shortcut tiles. Shortcut tiles use the whole-tile paint and full-size gap. In the till, a new dish stays within the basket as it follows the pointer vertically, and a sent group’s copy shows its title below the pointer. [Source](../../packages/ui/src/components/wt-drag-copy.ts)
- The table order shares `draftTitle` and its heading band across phone and till. When sent dishes precede the new ones, a full-width divider joins the existing Sent list to that band. [Heading](../../apps/till/src/screens/draft-title.ts), [order styles](../../apps/till/src/screens/table-order-screen-styles.ts)
- The till's new and sent portion rows share the indent, page background, open-row inset, and the quantity, name and price columns from `row-text.ts`: the quantity takes at most 40% of the row and wraps, with a gap before the name. In an order where a quantity has a unit, every row's quantity column takes the width of the widest one, up to the same bound: a list that draws these rows adds `RowQuantities` (`apps/till/src/widgets/row-quantities.ts`) and draws each quantity with `rowQuantity`, saying whether it has a unit, which marks its `.row-qty` with `data-unit`. In such an order `discountQuantity` starts a dish's discount where the dish's name does. A Counter round's basket sets the same bound in `draft-row.ts`, with its own wider gap and no end padding. The newest draft portion keeps its highlight. Table and Counter share `draftFamilyHeader` for the group row. A screen whose order area runs wider than the rows sets `--sent-row-bleed` and `--draft-row-bleed`, and `rowLineBleed` in `row-text.ts` paints each row's bottom line, and a new row's background, out that far without moving the row; the table order sets both, the Counter neither. [Source](../../apps/till/src/widgets/draft-portions.ts)
- Use `formatQuantityName` from `@waitron/shared` to join an already formatted quantity and a name, as in `2 × Croquette`. The station queue, pass, late-send window and **Make now** use `dishLine` for dish names. It calls the shared formatter for counted dishes and writes measured dishes with the localised unit, as in `0.5 kg Pulpo`. The floor job list uses `dishQuantityText`. Dish lists on bill printing, Cancel credit and Give back reach it through `unservedDishText`. [Source](../../packages/shared/src/quantity.ts)
- Use `kitchenExtraLabel` for extras per dish on the station queue, pass, **Make now** and the Counter preview. Give it the measured amount and unit or the count per dish. [Source](../../apps/till/src/widgets/dish-format.ts)
- Use `kitchenExtraLine` to draw a `+` before an extra and `kitchenExtraStyles` to indent and mute the lines below a dish on the station queue, pass, **Make now** and the Counter preview. [Source](../../apps/till/src/widgets/kitchen-extra.ts)
- Use `kitchenCard` and `kitchenCardStyles` for the shared Station, Pass and Pass display card. Pass each bill’s place and numbers, the age and state, the dishes, and any actions. [Source](../../apps/till/src/widgets/kitchen-card.ts)
- Use `kitchenDeviceHeader` for the name and controls on a dedicated Station, Pass or Pass display. It draws the Waitron lockup, board counts, Columns where available and the device’s ⋮ menu. [Source](../../apps/till/src/widgets/kitchen-device-header.ts)
- Use `kitchenDishName` with `dishLineParts` for the aligned quantity and wrapping name on Station, Pass and Pass display. Use `kitchenBoardStyles` for the row, option answers, extras, notes and guest allergy warnings. On narrow cards the name follows the quantity on the same line when its first word fits. On Station, `stationQueueStyles` gives the count and name of a finished dish room to stay together and moves Undo below when needed. A finished row with a guest allergy warning gives its details the full row and puts Undo below. The warning keeps its size and weight. Use `dishNote` for the speech-mark icon and the recorded note, and `kitchenExtraAllergens` for the named allergen icons beside an extra. [Source](../../apps/till/src/widgets/kitchen-board-parts.ts)
- Use `dotParts` and `dotPartStyles` for a till line of short parts joined by " · ". A part is plain words, or words with an icon or other markup. It draws a dish's grey details in **Move dishes**, the payment **Items** picker's set-menu dishes and the order screen's dish rows (through `rowMore` and `rowTextStyles`), the **Last orders** line, and the line under **Your share** on a guest's share of a split bill or of the dishes they pay for. No line starts with a dot, and a part wider than its column wraps inside itself. [Source](../../apps/till/src/widgets/dot-parts.ts)
- Use `Gestures` for pointer gestures such as drag and long press. Try dragging a table on the upper floor preview.
  Its `press` handler runs as a gesture's first pointer goes down and `end` once its last lifts or cancels (never on `disconnect()`), as the floor map uses them to hold a page slide under a finger.
  Use `pageDirection` to ask whether a pan pages and which way (further than `--wt-tap-min`, and further across than down), as the floor map and the till's All zones page do.
  Use `startHoldTimer` and `reachedDragThreshold` for a picker with its own selection rules, as the Calendar does.
  Use `HorizontalSwipe` for stepping between days, as Opening hours and the rota do.
  Use `preventTouchContextMenu` when a touch hold has its own action. The Till dish tile cancels the
  native menu for every input directly.
  Use `TOUCH_DRAG_MS` and `SLOP_PX` rather than copying their numbers when judging a touch yourself, as the till's `cancelled-tap.ts` does.
  [Source](../../packages/ui/src/gestures.ts)
- Use `holdPressesWhileBusy` to keep a control's presses from reaching the page while it is busy, as while a reply is awaited: a click is dropped while `busy()` holds, and so is a pointer click, Space or Enter whose press began while it held. `wt-answer-row`, `wt-choice-tile` and the Discount sheet's segmented control use it. [Source](../../packages/ui/src/busy-press.ts)
- Use `MovedItems` when a list's cards can move up under the finger. Give `reorder` the ids before and after each change: it marks an id that moved up, or a new id in a place a card held. `holdPresses` then drops a press on that card begun within 800 ms (`MOVED_PRESS_GUARD_MS`) of the move, or while `busy()` holds. Check your times uses it for its question cards, and the till's My hours day for its questions. [Source](../../packages/ui/src/moved-press.ts)
- Use `itemEditLink` for Edit and other links slotted directly into `wt-row-actions`, or for an item named in a sentence when the view handles the ordinary click. Pass the destination and an `open` handler. Pass Lit content for a text link without an icon, as Fiscal filing does in its conflict notice and the Alerts bell does for a filing case. Use it in a pop-up panel that closes on a click. A row menu can focus the anchor directly, and the browser handles new-tab gestures. [Source](../../packages/ui/src/item-edit-link.ts), [Fiscal filing](../../packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts), [Alerts bell](../../apps/dashboard/src/widgets/alerts-bell.ts)
- Use a plain `<a>` for a link in a sentence when the destination is enough, as in the Order details dialog’s invoice link and Box status’s filing case. All these examples set the link colour to `--wt-color-primary-text` and use the browser’s underline. [Order details](../../apps/dashboard/src/widgets/order-detail-dialog.ts), [Box status](../../apps/dashboard/src/screens/box-status-alerts.ts)
- Use `parentLink` for the parent page in the Menus, Set menus and Device profiles editors. It gives the parent a named navigation landmark and a link at least 44 px tall. The screen places it beside or above its title. [Source](../../apps/dashboard/src/widgets/parent-link.ts)
- Use `tableTextLinkStyles` for the text colour and keyboard focus ring of links inside Dashboard table cells. See the profile name in **Devices**, the device count in **Device profiles**, the address in **Servers**, the offering in **Set menus**, the period and unpublished changes in **Menus**, and the filing case named in a sentence in **Alerts**. Use it for a link in a sentence when that sentence is in a table cell. [Source](../../apps/dashboard/src/widgets/table-text-link.ts), [Alerts](../../apps/dashboard/src/screens/alerts-screen.ts)
- Use `wt-button` with `href` for a button-shaped link outside a row menu. Add `data-own-click` when the screen handles a plain click itself. [Button](../../packages/ui-core/src/components/wt-button.ts), [Dashboard link handling](../../packages/ui/src/app-links.ts)
- `rowActivate` and `rowActivateStyles` make a row of a plain table open from a click anywhere on it, keeping the row's own controls. An `href` gives the row a native link. Use `pinnedRowLink` to keep that address available in the blank space of a sticky cell. [Source](../../packages/ui/src/row-activate.ts)
- `popupPlacement` calculates where to put an anchored pop-up and how much height it can use. Open **Team actions**.
- Within `@waitron/ui`, `popupIndex` moves to the next or previous item on an arrow key and wraps at the ends. Home and End choose the first and last item. Pass `"horizontal"` for a tab strip. [Source](../../packages/ui/src/popup-helpers.ts)
- `calendarArrowOffset` gives calendars a one-day step for Left and Right and a one-week step for Up and Down. Each grid handles its own focus and bounds. `scripts/shared-tab-keys.test.ts` is weaker than its name. The calendar case reads only objects with the four literal offsets in product TypeScript and misses computed keys, other control flow and tests. [Source](../../packages/venue-service/src/dashboard/calendar-grid.ts)
- `TickingClock` starts a timer when a view connects and stops it when the view disconnects. It
  redraws the view by default. With `onTick`, each tick runs your callback in place of the redraw.
  The clock uses `shouldUpdate` only for redraws. Use `{ startOnConnect: false }` with `start()`
  and `stop()` when the view controls when it needs repeating ticks. For one callback, give it
  its own manual clock and call `schedule(run, delayMs)` while the view is connected. `start()`
  and `schedule()` share the clock's timer. `schedule()` defaults to the clock's interval,
  replaces any pending timer and stops before running the callback. Setup Done, Setup handover
  and the till's document-delivery reread use `schedule()`. Dashboard conflict recovery uses it
  for its next preview after a waiting reply. Dashboard sign-in and Setup handover use it to renew
  passkey autofill.
  For a fixed interval that also follows live events, use `liveGate`. Use `queuedLiveRefresh`
  when live events must queue behind an in-flight read. Use its `requestIfIdle()` from a fallback
  timer that should skip a read already in flight. Set `refreshOnEveryReady` when a replacement
  stream should trigger a read even if the connection stayed up.
  [TickingClock](../../packages/ui/src/ticking-clock.ts), [live refresh](../../apps/till/src/state/live-gate.ts)
- `formatMonthTitle`, `formatMonthInSentence`, `formatDateRange`, `formatAbsoluteDate`,
  `formatDayAndMonth`, `formatRecentDate`, `formatRecentMinute`, `formatClockTime`,
  `formatRelativeDay` and `formatBusinessDate` write the
  date and time forms in [DESIGN.md](../../DESIGN.md#formats). Pass the screen’s locale. A calendar
  day such as `2026-12-07` keeps its day in every zone. For timestamps, pass the zone the screen
  shows. [Source](../../packages/shared/src/date-time.ts)
  Calendar and Rota use `formatWeekday`, `formatDayNumber` and `formatMonthName` for their grid
  labels. Use `formatSpokenDate` for a date read aloud, or `formatCalendarCellParts` where a grid
  already draws the day number. On phone Calendar the whole trading-day heading is a button.
  Use `formatTimeRange` for two clock labels and `TIME_RANGE_SEPARATOR` if each endpoint has
  its own markup. Use `formatMonthName` for a bare month name in a pick list. Use
  `shortAttendanceLabel` for dated shift endpoints such as `02:00 (+1)`. It takes the stored
  clock reading and the work date, or the shift’s start date if the work date is unavailable. [Source](../../packages/workforce/src/hours-ui/time.ts)
- Pass the screen’s locale to `formatElapsedAgo` for ages and `formatDuration` for a span without a
  direction. Use `formatMoney` for euros, `formatPercent` for a percentage including its sign,
  `formatDecimalNumber` for the bare VAT or discount rate, and `formatDecimalInput` on quantity
  text after trimming trailing zeros. The shared date, duration and number formatters supply
  Galician patterns when the browser lacks that locale’s data.
  [Date and time](../../packages/shared/src/date-time.ts),
  [numbers](../../packages/shared/src/number-format.ts),
  [quantity text](../../packages/ui-core/src/decimal-input.ts)
- `subscribeLocalDay` updates relative date labels at local midnight and catches up when a tab becomes visible. [Source](../../packages/shared/src/date-time.ts)
- `watchFirstRead` stages loading feedback and `firstReadNotice` displays it. The failure notice uses the same danger panel styles and icons as `wt-banner variant="panel"`. `readStateCopy` supplies the waiting, retry and connection-failure wording in English and Spanish, with Catalan and Valencian wording staged. On a connection failure, `connectionDetail` supplies the line beneath the bold title. Pass a retry handler for a failure or `{ whileWaiting: retry }` to offer Try again while the read is still pending. [Timer](../../packages/ui/src/first-read.ts), [notice](../../packages/ui/src/first-read-notice.ts), [wording](../../packages/ui/src/i18n/read-state-strings.ts)

- `FirstListRead` wires the Dashboard’s list placeholder and waiting notice to the host’s pending read.
  Venue settings and Email show one waiting notice at a time across their independently loading panels.
  `FirstListRead.insideCardStyles` fits the shapes inside a card the screen already draws.
  Tables use their own `loading` property. For cells waiting in an otherwise usable table, use
  `FirstListRead.view` with `wt-placeholder`. [Source](../../apps/dashboard/src/widgets/first-list-read.ts)

- `dashboardReadNotice` turns a rejected Dashboard read into the shared in-page panel. Pass the original error and the screen’s retry callback, which receives the click event. Use `dashboardReadError` for the same classification and wording in a table’s `readError`. [Source](../../apps/dashboard/src/widgets/dashboard-read-notice.ts)

- Use `emptyReadMessage` and `emptyReadMessageStyles` for the muted empty sentence in an existing list frame. A `wt-data-table` takes the sentence through `emptyMessage`. In a picker window whose choices have their own borderless layout, place an empty answer in a `wt-card`. [Source](../../packages/ui/src/empty-read-message.ts)

The till and dashboard use `workforce-hours-view` for My hours. It renders the period selector,
worked and rota totals, day rows and payroll note from the hours snapshot. Each app supplies
its locale, owns its reads and handles the selected period or day.
The dashboard uses `showPeriodPlaceholder` in My hours. Hours and My hours draw the same
`periodTitlePlaceholder` in the [period stepper](../../packages/ui/src/period-stepper.ts).

Both apps open a chosen day through `workforce-hours-day-dialog`. It shows recorded times, the rota
and requests from the supplied day snapshot. The till uses its full-screen frame. The dashboard
uses the standard dialog. Both offer **Fix my hours** from the chosen day when a manager isn't
already considering a request. The till also passes the open questions as `prompts` and the inbox's
`inboxItems`: the day draws each question in its event's row, or as a row of its own (a till use at its time, a
rota shift at its start, anything else after the rows), with no **Fix my hours** foot while a
question is drawn on that day. The dashboard passes none.

[Check your times](../../packages/workforce/src/hours-ui/attendance-questions.ts) renders the same
question cards in both apps. The till opens it when the person presses **Clock in** with questions
open, and offers **Answer later**, which goes on to the clock-in. The dashboard
opens it from the question strip in **My hours**. Pass a failed inbox read as `readError` with its
message and connection flag. Each app sends answers through its own attendance API. A question's
sentence, history and answers are drawn by
[`attendanceQuestionBody`](../../packages/workforce/src/hours-ui/attendance-question-body.ts),
which the till's My hours day draws too.

Use [the shared attendance correction dialog](../../packages/workforce/src/hours-ui/attendance-correction-dialog.ts)
for a worker's correction. Pass the day as it was when the editor opened. Keep the draft and
block sending if a newer revision arrives. Both apps use the same editor for a manager's proposals,
opened on the whole day. Pass `receiptReadError` when the response-status read fails. Its **Try again**
reads the receipt. The till supplies its dialog tracking.

Both apps draw **To approve** with
[`workforce-hours-approval-queue`](../../packages/workforce/src/hours-ui/hours-approval-queue.ts):
the **Asked to change** and **Disputed** cards with their **Approve**, **Decline**, **Edit** and
take-the-worker's-time buttons, and **Finished days** with each day's worked total and
**Approve all**. It reads nothing and sends events. Pass `readError` and set `readUnreachable` for a
connection failure. The dashboard supplies `finishedDayHref` so eligible Finished days rows
open the worker’s day over **To approve**, with the shared `rowLinkChevron`. The dashboard’s
`row-refusal` slot floats a saved-link refusal below the first list heading. Close returns focus
to **To approve**. Its failed-load panel and command recovery controls send the correction dialog's `retry-attendance` and
`retry-attendance-command`, so one `onApprovalEvents` call answers both. The till's
`till-hours-approval-screen` and the dashboard's `dashboard-hours-approval-screen` own the reads.
The till's screen also owns its commands and day editor; the dashboard's uses
`ManagerDayEditor` and `AttendanceCommands` (`apps/dashboard/src/state/`), which the Hours page
uses too. Both send an answer only when `currentItem` finds the request in a fresh read of its day
still showing what its card showed. An in-place opening from a Finished days row checks
`finishedDayCurrent`. **Open day to propose a change** uses the same address as Finished days
once you choose a worker and a date. A saved dashboard link uses the day picker’s read.

Approvals and both **My schedule** screens use [`formatScheduledShift`](../../packages/workforce/src/hours-ui/time.ts)
for the weekday and clock range of a shift with saved offsets. Each screen keeps the date and range
together as separate groups so a phone can wrap between them.
Both staff schedules use `hasSwapShiftTimes` from the same file before drawing Accept for an offer.
