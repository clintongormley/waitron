# Printers page: what is wrong, what it prints, and calibration

> 27 December 2026 · [A2514](../plans/2026-12-27-a2514-phone-pay.md) changes “Last printed” to “Last sent” in the table and printer details. The waiting count itself opens the print queue.

On 1 December 2026 the owner asked for an Impeccable critique of the dashboard's Printers page
(**Hardware → Printers**). It scored 24 out of 40. The worst points were these:

- The printer list does not say whether each printer is working.
- A failed ticket shows the print agent's raw error text and does not say which ticket it was.
- "Print Agents" words such as "Last seen by: No recent observation" leak across the page.
- The Add window lists found printers by network address alone.

The critique is saved at
`.impeccable/critique/2026-12-01T17-24-14Z__apps-dashboard-src-screens-printers-screen-ts.md` in the
main checkout. The owner chose "everything" in scope and then reviewed calibration as well. Every
decision below was made in that session against the frames listed next. Section 2 describes each
element's look in words, and the build follows those words where a picture is unclear.

**Frames:** `~/waitron-campaign-shared/mockups/2026-12-01-printers/` (never committed). `index.html`
draws them all from `base.css` and `printers.css`, and `shoot.mjs` renders one PNG per frame.

- **The page:**
  - `p1.png`: the Printers tab, desktop, light.
  - `p2.png`: the same, dark.
  - `p3.png`: the same, phone.
  - `p4.png`: Print queue during a kitchen-printer failure.
  - `p5.png`: Print agents.
  - `p9.png`: the first visit, with no printers.
- **Adding a printer:**
  - `p6.png`: Add a printer, the found list.
  - `p7.png`: Add a printer, "What will it print?"
  - `p8.png`: a printer's window.
- **Calibration:**
  - `c1.png`: step 1.
  - `c2.png`: step 1 with "Not sure? Measure it" open.
  - `c5.png`: step 1 on a phone.
  - `c3.png`: step 2.
  - `c7.png`: step 3 as it opens.
  - `c4.png`: step 3 with a drawer.
  - `c8.png`: step 3 when the drawer stayed closed.
  - `c6.png`: step 3 for a portable printer.

The printers, tickets and agents in the frames are invented to show every state. Their names
(Kitchen, Deli counter, Box, Spare box) are examples only.

**Code:**

- **Dashboard:**
  - `apps/dashboard/src/screens/printers-screen.ts`: the page, the tabs, the lists, the printer's window and calibration.
  - `printer-edit-form.ts`, `discovered-printers.ts`, `discovered-printer-agent-details.ts`.
  - `apps/dashboard/src/widgets/printer-job-status.ts`, `print-job-preview.ts`, `page-printer-add.ts`, `equipment-profile-picker.ts`.
  - `apps/dashboard/src/api/printing-api.ts`.
  - `apps/dashboard/src/i18n/strings.ts` and `alert-messages.ts`.
- **Server:**
  - `apps/server/src/print-printers-routes.ts`, `print-jobs-routes.ts`, `print-api.ts` and `printer-job-summaries.ts`.
  - `packages/print-agent/src/agent.ts`, `apps/server/src/print-agent-routes.ts` and `packages/printing/src/runtime.ts`: where a failed send is reported.
  - `packages/db/src/schema/printers.ts` and `print-jobs.ts`.
- **Guides:** `apps/server/src/guide/en/printers.md` and `apps/server/src/guide/es/printers.md`.

## 1. Decisions

### The page and its tabs

1. **The page is called "Printers"**, the name it has in the menu. Today it is "Printer configuration"
   (`printers.title`).
2. **The tabs are Printers, Print queue and Print agents, in that order, in sentence case.**
3. **The page opens on Printers.**
   - Today it opens on Print agents when no agent is active, on Printers when no printer is active,
     and otherwise on Print queue (`#defaultView`, `printers-screen.ts:900`).
   - The new rule keeps the first case (no active agent opens Print agents) and otherwise always
     opens Printers.
   - An address that names a tab still opens that tab.
4. **"Add a printer" sits beside the page title, on every tab.**
   - It is the page's one primary (teal) button.
   - Today it sits in the tab strip and only on the Printers tab (`#renderAddPrinter`), where on a
     phone it covers part of the "Print Agents" tab.
   - "Add an agent" moves into the Print agents tab itself (decision 19).
5. **A short line under the title:** "The printers your tills and prep stations print on, and whether
   each one is working."

### The printer list (`p1`, `p2`, `p3`)

6. **The default columns are Name, Status, Prints, Reached through and Last printed**, plus the row menu.
   Paper, Last seen by and Pending jobs stay available in the column chooser. Where an observation
   is missing, its cell shows a dash (owner decision relayed by the watcher on 5 December at 12:27).
7. **Status is a word with a coloured dot, and a short second line when there is something to say.**
   - The dot uses the job list's shape. The printer list takes its amber (`#c98a00`) and green
     (`#2d934b`) from frame `p1` in light mode. In dark mode amber is `#f2b24c` and green is `#4ac08d`.
     Red uses the danger token and grey uses the muted text token.
   - The states, from worst to best:
     - **Can't be reached** (red): the printer can't be reached now; see decision 8.
     - **Out of paper**, **Paper jam**, **Cover open** and the other hold reasons (amber): a waiting
       job holds this printer for that reason (`printHoldCodes`). The second line is the action, for
       example "Add paper and it will print", plus the waiting count.
     - **Check the printer** (amber): the latest print failed for a reason other than the connection
       failures in decision 8. The second line gives the time, for example "Last print failed at
       18:11". In Spanish, the two lines are "Revisa la impresora" and "La última impresión
       falló a las 18:11". The watcher relayed the owner's wording and amber choice in Lane E’s
       `questions.md` on 4 December at 12:11 and 12:14.
     - **Turned off** (grey): the printer is disabled. A receipt printer's second line says
       “Add this printer again to use it.”
       _2026-12-06, [A1879](../plans/2026-12-05-a1879-refusal-copy.md): the second line now says
       “This printer is disabled in Waitron.”_
     - **Not used yet** (grey): it has never printed and nothing has failed.
     - **Working** (green): its latest attempt printed. The second line, when present, gives the
       waiting count ("2 waiting") or, for a portable printer, who carries it ("Carried by Lucía",
       the existing holder).
   - Red printers come first, followed by amber printers and then the rest. The default order
     within each group is by name.
8. **"Can't be reached" has two sources, and the wording is the same for both.**
   - **A USB or Bluetooth printer:** no agent reports seeing it now. This is the server's existing
     `seen` (`print-api.ts:108`). The second line reads "No print agent can see it".
   - **A network printer:** `seen` is always true for these today. So it counts as unreachable when
     its most recent delivery attempt failed with a connection failure (decision 13) and nothing has
     printed on it since. The second line reads "Last try failed at 21:04".
   - The live check that agents can reach network printers is planned in
     `docs/backlog/printers.md` ("An agent takes a network printer's jobs only if it reached that
     printer recently"), not built. When it lands, it replaces the job-based rule for network
     printers. The owner accepted the job-based rule until then.
   - _2026-12-23, A2306: a third source. When no active print agent that a printer can use has been
     heard from in the last five minutes, the printer can't be reached, whether or not jobs wait. The
     second line reads "The print agent isn't answering", or "No print agent can see it" when none of
     its agents is active. An office printer counts only its own agent; the others count every agent.
     A USB or Bluetooth printer that no agent sees follows this too, even if it is held or its last
     try failed. Any other printer that is held, or whose last try failed, keeps that status and line.
     Printers that are turned off, printers that fetch their own jobs and the demo printer are left
     out._
9. **"N printers need attention. Shown first."** sits above the table, with a **Show only these**
   link.
   - It appears only when at least one printer is red or amber.
   - The link sets the table's Status filter to the red and amber states. The banner shows the count
     alone while Status is filtered to printers that need attention.
   - The table gains a Status filter in its Filters panel.
10. **Prints** lists what the printer is for, one line per kind of printout:
    - "Receipts: Counter, Handheld".
    - "Kitchen tickets: Kitchen, Deli prep".
    - "Full invoices (A4): Counter".
    - "Receipts, payment slips: Terrace handheld" when the same profiles take both.
    - "Full invoices: Counter" or "Cash drawer: Counter" when the receipt printer has those assignments.

    It is the same information as the printer window's "Used by" section (`#renderUsedBy`,
    `printers-screen.ts:3965`), in words. A printer used by nothing reads "Nothing yet", muted.
11. **Reached through** names the agent:
    - For a USB or Bluetooth printer, an agent currently reporting it, with "(USB)" or "(Bluetooth)" added.
    - For a network printer, the agent that last delivered to it.
    - An office (A4) printer is tied to its agent (`printers.agent_id`).
    - When no agent applies, the cell shows "—".
12. **On a phone**, Name and Status are the first two columns, so they show without scrolling the
    table sideways (`p3`).
    When the desktop Filters panel is open, Name and Status keep room for their text and the
    remaining columns can scroll sideways.

### The print queue (`p4`)

13. **A failed job says why in plain words, never the agent's raw message.**
    - Today a failed send is reported with its error message as it is:
      - by the print agent: `packages/print-agent/src/agent.ts:275`, stored by
        `apps/server/src/print-agent-routes.ts:326`;
      - by the demo printer's delivery: `packages/printing/src/runtime.ts:226-231`.
    - The dashboard shows that message unless it is one of five known codes
      (`printer-job-status.ts:35-36`), in the queue row (`printers-screen.ts:4475`) and the printout
      preview (`print-job-preview.ts:196`).
    - Instead, both paths report one of a small set of error codes. The plan names them in the error
      registry, and the server stores anything else as the catch-all code.
      - Could not connect: "Couldn't reach the printer".
      - Connection refused: "The printer refused the connection".
      - Stopped answering mid-print: "The printer stopped answering".
      - Anything else: "Printing failed".
    - The second line names the printer and the tries: "Waitron couldn't connect to Kitchen. Tried 3
      times."
    - The raw message goes to the server log, never to a screen. A waiting job's reason already has
      plain wording and keeps it ("Kitchen is out of paper. Add paper and it will print.").
14. **Each row names its printout:** "Kitchen ticket · Table 12", "Receipt · Table 3", "Full invoice ·
    F2026-000412", "Payment slip", "Cash drawer", "Width test", "Sample receipt".
    - Kitchen tickets already link to their order and station (`kitchen_print_jobs`).
    - Receipts link to their sale (`saleId` in the queue's read).
    - A4 pages carry `page_document`.
    - Where no existing link names a printout, the job records what it is when it is queued: a
      `print_jobs` column, added to core's starting migration (pre-live rule).
    - The backlog entry "Reprint kitchen tickets and other printouts laid out again" also needs a
      `print_jobs` column. The plan checks whether one column serves both.
15. **A stuck or failed job offers "Print on another printer" on its row**, as a secondary button.
    - It is the existing reprint move. A reprint of a stuck job ends it on its own printer
      (`stuck`, `reprintPrinterIds`, `printing-api.ts:279-300`).
    - It shows only when `reprintPrinterIds` is not empty.
16. **When a printer has stuck jobs, a line above the queue offers to move them all:** "3 kitchen
    tickets are stuck on Kitchen. Print them on another printer while you check it." with a
    **Print all 3 on…** button (owner chose it).
    - On 6 December the owner kept the first sentence and the button and cut the second sentence
      (Lane E `questions.md`, 09:24).
    - The button opens a choice of the printers that can take every one of them.
    - Jobs that print only on their own printer (`reprintRule: "own"`) are left out, and the count
      says so.
    - This is a new server action: reprint several stuck jobs on one printer in one request, each
      under today's reprint rules.
17. **The queue's lead sentence** becomes "Tickets and receipts waiting to print, and recent ones."

### Print agents (`p5`)

18. **One short sentence above the table says what print agents do.** A Help bubble explains
    that the main and spare boxes already have agents, when you would add one and which printers
    an agent can reach. The owner asked for the shorter explanation and bubble on 7 December
    2026 at 08:57 CET, as relayed by the watcher in the Lane E `questions.md`.

    The tab stays. Agents in an Android app will be paired with the server later, and USB and
    Bluetooth printers reach only their own agent (owner).
19. **The columns are Name, Runs on, Printers it reaches, Bluetooth and Last heard from.**
    - **Runs on:**
      - "This box" with a "Main" tag.
      - "The spare box · its address".
      - Otherwise the agent's host.
      - The raw `<a>` host link at `printers-screen.ts:2820` goes. The address shows as text.
    - **Printers it reaches:** the USB and Bluetooth printers it reports, labelled “(USB)” or
      “(Bluetooth)”, plus the network printers it last delivered to.
    - **Bluetooth:** "On", or "Off" with the reported reason, such as "Bluetooth not enabled."
      or "No Bluetooth adapter found." On 6 December at 23:11 CET, the owner chose
      “Say why only (Recommended)” for the Off line. This updates the instruction in p5.
    - **Last heard from** uses the shared check-in display: “Now”, minutes or hours today, then
      “Yesterday” or a date. Tap or click for the exact date and time.
      The owner chose “Switch all, then land (Recommended)” on 7 December 2026 at 08:55 CET,
      as relayed by the watcher in the Lane E `questions.md`. The printer and queue timestamps
      that used the dashboard's recent-minute formatter use the same display.
    - "Add an agent" is a secondary button beside the search field.

### Adding a printer (`p6`, `p7`)

20. **Each found printer carries its kind as a tag:** "Receipt printer", or "Office printer (A4)"
    when the device offers an office or IPP queue (`device.office` / `device.ippOnly`).
    - The detail line says how it connects ("Network · 192.168.10.81", "Bluetooth · pairs with Box ·
      portable").
    - **Add** is a secondary button. There is no teal button in the found list.
    - "Check a known address" becomes **Add one by its network address**, drawn as the house
      disclosure, not the browser's triangle.
    - The owner declined a "print a test before adding" button: calibration prints a test page
      straight after.
21. **After Add, one step asks "What will it print?"** (`p7`, owner chose it).
    - It replaces today's separate profile step ("Save profiles" / "Leave unassigned", the
      `profileAssignment` state).
    - It has the name field, and for a receipt printer two choices you can tick:
      - **Receipts and payment slips:** "On the tills you choose". Ticking it shows a Device
        profiles field. It fills the profiles' receipt and payment-slip lists.
      - **Kitchen tickets:** "For the prep stations you choose". Ticking it shows a Prep stations
        field. It fills those stations' printer lists (`kitchen_stations`, written through
        `apps/server/src/station-printers.ts`).
    - An office printer offers one choice, **Full invoices**, with Device profiles.
    - The button is **Add printer**. A receipt printer then goes straight to calibration, and the
      line above the buttons says so: "Next: calibrate it, which prints a test page."
    - Leaving both unticked is allowed. The printer then reads "Nothing yet" under Prints.

### A printer's window (`p8`)

22. **The status reads as a sentence at the top**, in a box tinted by its state:
    - The status word as the heading, for example "Can't be reached".
    - Then what happened, what to check and the waiting count, with a **See them** link that opens
      Print queue filtered to this printer.
    - A working printer's box is untinted: "Working. Last printed at 21:06 through Box."
23. **Sections: Prints, Connection, Paper and drawer.**
    - Each value starts on the same line as its label. Today the "Used by" links sit about 14 px
      lower, because each link is a 44 px box.
    - Prints links each profile and station, as "Used by" does today.
24. **The footer:**
    - **Close** and **Delete** (danger) on the left.
    - **Calibrate printer** and **Edit** on the right, with **Edit** primary.
    - Delete stays here; the owner declined moving it into the Edit window.

### Calibration (`c1`–`c8`)

25. **Calibration replaces the printer's window rather than opening on top of it.** On a phone the
    window underneath, with its Delete button, shows through today. Closing calibration from the
    printer's window returns to that window.
26. **Step 1, "Paper and print size", starts with what you may already know** (owner: "there isn't an
    easy way to say 'I know this is 58mm with 203 dpi'").
    - **Paper width** (58 mm roll / 80 mm roll) and **Resolution** (180 dpi / 203 dpi) are ordinary
      required fields, filled with the printer's current values.
    - The hint: "Both are usually on the printer's label or in its manual."
    - Under them, **Not sure? Measure it with a test print** opens today's measurement as three
      numbered steps:
      1. **Print width test**, a secondary button.
      2. The last number on the ruler.
      3. The QR code's black square.
    - The answers fill in the two fields, and a line confirms it: "That is a **58 mm roll at 203
      dpi**. We have filled these in above." The ruler's numbers come from `SETTING_WIDTHS`
      (`packages/printing/src/layout.ts:30`).
    - Today's disagreement message stays for a ruler number that does not match the chosen fields.
27. **Step 2, "Test a receipt":**
    - **Print sample receipt** is a secondary button.
    - Then "Does it look right?" with "Yes: the text fits and is easy to read" or "No: go back and
      measure the paper".
    - No returns to step 1 with the measurement open.
28. **Step 3, "Portable or cash drawer", asks one question at a time** (owner's order and wording):
    - **Is it portable?** Yes / No, starting on No. There is no line under the question (owner).
      - **Yes:** only **When someone picks it up, use it for** appears (today's pickup-roles field,
        renamed from "When picked up"). There is no drawer question.
      - **No:** **Is a cash drawer plugged into it?** Yes / No.
    - **A drawer, Yes:** a shaded panel holds "Check the drawer opens." with **Test open drawer**,
      then "Did the drawer open?" with "Yes, it opened" or "No, it stayed closed". "The opening
      command was queued" goes.
    - **"No, it stayed closed"** adds, in the same panel:
      - "Check these, then choose **Test open drawer** again:"
      - "The drawer's cable is in the printer's drawer socket: the small phone-style socket, not the
        network one."
      - "The drawer is unlocked. Turn its key to the open position."
      - A muted note: "You can still save. Waitron sends the open command after every cash sale, so
        the drawer will work once its cable and lock are right. If it has no drawer, set this to No."
      - **Save stays available** (owner chose this over blocking it).
29. **A printer is never both portable and fitted with a cash drawer** (owner).
    - Today only office printers are barred from both (`printers.ts:102`).
    - A receipt printer gains the same rule: a CHECK on `printers` in core's starting migration
      (pre-live), and a refusal with its own error code at the server.
    - The Edit window asks the same two questions in the same order.
30. **Only one teal button per step:** Continue, or Save on step 3. Print buttons are secondary.

### Everything else the critique found

31. **The first visit with no printers** (`p9`) shows the table's empty state:
    - A printer icon.
    - "No printers yet".
    - "Waitron looks for receipt, kitchen and office printers on your network, and for USB and
      Bluetooth printers on the box."
    - **Add a printer**.
32. **Help bubbles on Print queue and Print agents**, with `mode="help-mode"`, written from the code.
33. **The guide**, English and Spanish:
    - It follows the new flow ("What will it print?", calibration's known values, "Is it portable?").
    - It loses the terminal commands for the Bluetooth adapter's firmware (`printers.md:16-17`): the
      owner has no terminal. That instruction moves to the box installation documentation.
34. **Small fixes:**
    - The alert "{count} print job(s) are stuck at {printer}" (`alert-messages.ts:595`) gets
      singular and plural wording.
    - Delete reads "Delete…" wherever it opens a confirmation.
    - Dates and times use one format across the page and its alerts: the dashboard's shared
      formatter.
    - "Bluetooth not enabled" in the Add window gets a next step.

## 2. How it looks

Colours, spacing and type come from the `--wt-*` tokens. Light and dark follow `p1` and `p2`.

- **Page head:**
  - The title (the dashboard's page-title size) sits on the left, with **Add a printer**
    (`wt-button` primary) on the right of the same row.
  - The lead line below is muted text, one line on desktop.
  - The tabs follow, with the house underline on the active tab.
  - On a phone the button stays beside the title, and the tabs sit alone on their own row (`p3`).
- **Attention line:**
  - A full-width row with the surface background and a 1 px border, radius as the table's.
  - A danger-coloured alert icon (circle with an exclamation mark) at the start, then the count
    in semibold and "Shown first." muted.
  - **Show only these** is a link at the row's end. On a phone it wraps under the text.
- **Status cell:**
  - An 8 px dot before the word, from the job list's `job-status` parts.
  - Red and amber words are semibold; green and grey are regular.
  - The second line is muted, the size of `.sub` text (13 px in the frames).
- **Prints cell:** one line per kind of printout, in "Kind: names" form, plain text. No links in the
  list; the links are in the printer's window.
- **Queue rows:**
  - The Printout cell is plain text: "Kitchen ticket · Table 12".
  - Status as in the printer list.
  - **Print on another printer** is a small secondary `wt-button` in its own column before the row
    menu.
  - The stuck line above the table looks like the attention line, with a small secondary
    **Print all N on…** button at its end.
- **Agents explanation:**
  - A bordered surface box above the search.
  - One sentence has a Help bubble beside it.
- **Agents table:**
  - "Main" is a small rounded tag using the shared current tone, semibold 12 px.
  - Bluetooth "Off" has a muted second line with the reported reason.
- **Found printers (Add window):**
  - Each row has the device name (semibold) and the kind tag (same pill as "Main") on the first
    line, and the muted connection line below.
  - **Add** is a secondary button at the row's end.
  - "Still looking…" sits above the list, small and muted, with a spinner.
- **"What will it print?"** (`p7`):
  - Each choice is a bordered box with a checkbox, a semibold title and a muted line.
  - A ticked box takes the primary border, and its field (a `wt-combobox`) appears inside it.
- **Printer window status box:**
  - A 1 px border with an alert icon and the status word in semibold, then muted text.
  - A red state tints the box lightly with the danger colour, and amber with the warning colour.
    Working has no tint.
- **Calibration:**
  - The modal heading is "Calibrate {printer}", with "Step N of 3 · {step name}" muted below it.
  - Step 1's measurement is a bordered disclosure. Opened, it shows a numbered list, with each
    step's control under its sentence. The confirmation is a lightly success-tinted box.
  - Step 3's Yes/No answers are two-segment toggle buttons, each segment at least 44 px tall
    (`c4`, `c7`). The chosen segment is filled with the primary colour.
  - What a question reveals sits in a fill-coloured panel under it.
  - The footer has Cancel and Back on the left and the step's one primary button on the right.

## 3. For the builder

- **One plan, several pull requests.** A sensible split, for the planner to confirm:
  1. Error codes for failed sends, plus printout names in the queue. This needs server and agent
     work, and the `print_jobs` column if needed.
  2. The printer list's Status, Prints and Reached through, the attention line and the filter, and
     the page and tab changes.
  3. The queue: rows, "Print on another printer" and the move-all action (new server route).
  4. Print agents.
  5. Add a printer and "What will it print?"
  6. Calibration, and the portable-or-drawer rule in the database.
  7. The printer's window, the guide (English and Spanish), help bubbles and the small fixes.
- **The pre-live rules apply:**
  - Schema changes rebuild core's starting migration (`migration-baseline rebuild --set core`).
  - Error codes go in the registry with English and Spanish wording.
  - No compatibility code for stored raw error messages.
- **Spanish:** every new string has a Spanish twin in `strings.ts` that follows the existing
  vocabulary: the Waitron machine is "servidor", never "equipo"; and "Agentes de impresión" is
  already the agents title.
- **Each screen pull request shows the built screen beside its frame** (390 px and desktop, light and
  dark). An Impeccable finish review against these frames runs before landing.
- **Tests that will change:** the screen's tests pin today's tab order, default tab, column keys,
  strings and calibration steps. Keep their behaviour checks and update what they pin to the new
  design.
