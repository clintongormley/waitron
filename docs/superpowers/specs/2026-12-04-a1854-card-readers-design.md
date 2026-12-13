# Card readers page (A1854)

Status: design approved by the owner on 2026-12-04 over mock-ups; build queued for lane D. Not
fiscal: the lane lands its own PRs. No risk trigger (no money path, sign-in, migration or
cross-package contract changes), so the light review path, unless the plan finds otherwise.

Source: an Impeccable critique of the dashboard's **Card readers** page (session "impeccable
critique of the card reader screen", 2026-12-04), scored 22/40, with the owner's instruction "align
with devices": the Devices page as approved in A1851
([spec](2026-12-04-a1851-devices-and-pairing-design.md)). Snapshot, not committed:
`apps/dashboard/.impeccable/critique/2026-12-04T14-44-38Z__src-screens-payments-screen-ts.md` in
the main checkout. Finding numbers F1–F34 below are that critique's.

Pictures (never committed): `~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`,
drawn with the real colour and spacing tokens (`index.html` is their source; `decisions.md` holds
the questions and answers below). Dashboard frames are 1280 wide, the phone frame 390. `today/`
holds screenshots of the page as it was, filled with made-up readers.

| Frame                   | What it shows                                                      |
| ----------------------- | ------------------------------------------------------------------ |
| `r1.png`, `r1-dark.png` | The list, desktop                                                  |
| `r2.png`                | The list on a phone                                                |
| `r3.png`                | The list couldn't load; and while it loads                         |
| `r4.png`                | Details of a reader Waitron can't reach                            |
| `r5.png`                | The row menu of an unpaired reader, and of a paired one            |
| `r6.png`                | Delete, and the message after it                                   |
| `r7.png`                | Delete refused during a payment                                    |
| `r8.png`                | Unpair                                                             |
| `r9.png`                | First visit with no card provider; then a provider and no readers  |
| `r10.png`               | Add a card reader                                                  |
| `r11.png`               | Pair a new SumUp reader, waiting for the Solo                      |
| `r12.png`, `r12-dark`   | Paired: which profiles take payments on it                         |
| `r13.png`               | Edit a reader                                                      |
| `r14.png`               | Tips, now on Venue settings → Venue                                |

## The owner's decisions

Each question as the owner saw it, then the answer, verbatim.

After the critique:

- "The Card readers critique scored 22/40 and found three groups of problems. Which should be fixed
  first?" — **"Fix what's broken first"**.
- "The tips settings ('Settings') and 'Other card machines' sit on the Card readers page with their
  own sticky Save bars, which cover the reader table. Where should they live?" — **"Move tips
  elsewhere"**.
- "How many of the 34 findings should we take on now?" — **"All 34, as a spec"**. The owner then
  wrote **"go"** to the recommended actions.

Over the frames, one at a time:

1. Over `r3`: "1 of 10, when the list can't load (picture r3 just above, with today's page under
   it). A failed load shows a red notice in the table's place: "Couldn't load your card readers. The
   box didn't answer. Check this computer's connection, then try again." with a Try again button
   that reloads everything. While loading, the same place shows a spinner and "Checking card
   readers…". The Refresh button goes, since statuses already update every minute. Is this right?"
   — **"Yes, as drawn (Recommended)"**.
2. Over `r4`: "2 of 10, Details of a reader Waitron can't reach (picture r4 just above, today's
   dialog under it). The title is the reader's name with its status under it. One sentence says
   what's wrong and what to do: "Waitron couldn't reach this reader through SumUp. Check it's
   switched on, charged and within Wi-Fi or Bluetooth range, then press Check again." The details
   are in plain words ("Yesterday at 23:14", "SumUp Solo"), "Activity: IDLE" goes, and a line SumUp
   never reported is left out. A Check again button re-asks SumUp. Is this right?" — **"Yes, as
   drawn (Recommended)"**.
3. Over `r5` and `r8`: "3 of 10, pairing again and unpairing (pictures just above: the new menus
   r5, the new Unpair dialog r8, then today's Unpair). An unpaired reader's menu starts with a bold
   "Pair again…" that opens pairing with the name filled in. A paired reader's menu shows "Unpair
   from SumUp…" in ordinary text; only Delete is red, below a divider. The Unpair dialog says the
   reader stays in the list but can't take payments until paired again, lists the tills that stop
   taking cards on it (chosen on the device or from its profile), says how to get a new code, and
   has a red-outline Unpair button. Is this right?" — **"Yes, as drawn (Recommended)"**.
4. Over `r6` and `r7`: "4 of 10, deleting a reader (pictures just above: new Delete r6, new refusal
   r7, then today's two). Title "Delete Bar Solo?"; sections "At SumUp" and "Where it's used now";
   the closing line in normal weight: "Its payment history is kept. To use it again, add it with
   Add a card reader and choose it on its devices again." After deleting, "Bar Solo deleted" shows
   for a few seconds. Refused during a payment: "Bar Solo is taking a payment. It's in the middle
   of a payment on Waiter 1, so it can't be deleted yet. Finish or cancel that payment on Waiter 1,
   then press Try again." with a Try again button. Is this right?" — **"Yes, as drawn
   (Recommended)"**.
5. Over `r1` and `r2`: "5 of 10, the list matched to Devices (pictures just above: new desktop r1,
   new phone r2, then today). "Add a card reader" on the right of the title; search, filter and
   columns only past about 8 readers; no Provider column while one provider is connected; a status
   dot (green Online, amber Offline, grey ring Unknown/Unpaired) and an amber dot on a battery under
   20%; "Used by" with muted "↳ Deli till" for a device taking it from its profile, every name
   shown, muted "None" and "—"; a new Last seen column; one row per reader on a phone; Other card
   machines underneath with its own Save inside its box. Is this right?" — **"Yes, as drawn
   (Recommended)"**.
6. Over `r9`: "6 of 10, first visit with no card provider connected (picture r9 just above, today's
   empty page under it). In the table's place: "Connect your card provider first. Card readers take
   card payments at the till. Connect your SumUp or Stripe account, then come back here to add your
   readers." with a teal Connect a card provider button to the providers page. No Add a card reader
   until a provider is connected. Once one is, with no readers: "No card readers yet. Press Add a
   card reader to pair your first one." Other card machines still shows underneath. Is this
   right?" — **"Yes, as drawn (Recommended)"**.
7. Over `r10` and `r11`: "7 of 10, adding and pairing (pictures just above: today's add and pairing
   dialogs, the new pairing r11, then the new add r10). Add: heading "On your SumUp account"; a new
   reader keeps its Name field with "SumUp Solo · serial … · not in Waitron yet" under it; a
   deleted one says "Deleted earlier. Adding it brings back its name and slip setting."; one
   already added is greyed "Already in Waitron"; only one teal Add; "Not listed? A reader that has
   never been paired needs its code: press Pair a new reader." Pairing: title "Pair a new SumUp
   reader", shorter instructions, "Name" field, the countdown kept, and Cancel renamed Back. Is this
   right?" — **"Yes, as drawn (Recommended)"**.
8. Over `r12`: "8 of 10, after pairing or adding (picture r12 just above, today's step under it). A
   green tick and "Terrace Solo is paired", then "Which device profiles take card payments on it?"
   with full-size checkboxes pre-ticked as today, a greyed profile showing why ("Card payments are
   off in this profile"), and "You can change this later in Device profiles." Done saves the ticks
   (untick all to leave it unassigned, replacing "Leave unassigned"); Add another reader goes back
   to the add list. Is this right?" — **"Yes, as drawn (Recommended)"**.
9. Over `r13`: "9 of 10, editing a reader (picture r13 just above, today's dialog under it). Title
   "Edit Bar Solo"; the switch "Prints its own slip" with the hint "The reader prints the card slip
   itself, so the till doesn't print one."; a read-only "Used by" section ("Waiter 1 · chosen on
   the device", "Waiter and Deli till · device profiles") with a Change in Device profiles link. Is
   this right?" — **"Yes, as drawn (Recommended)"**.
10. Over `r14`: "10 of 10, where tips go (picture r14 just above, today's Card readers page under
    it). "Offer tips at the till" moves to Venue settings → Venue, in a new Payments box between
    Defaults and Privacy with its own Save, hint "Staff can add a tip when taking a card payment."
    The Prepare-box-only "Use card providers' test accounts" switch stays on Card readers, under the
    "Card payments are simulated" banner. Is this right?" — **"Yes, as drawn (Recommended)"**.

## The words

One verb per act, as Devices (A1851 "The words"), in every string on the page, its dialogs and the
SumUp and Stripe provider panels, in every locale the dashboard ships (F6):

- **Add a card reader** is the page's button and the add dialog's title (today "Add reader", "Add a
  card reader", "Add a SumUp reader"). **Add** stays on a reader already on the provider account.
- **Pair** is only entering the Solo's code: "Pair a new reader", "Pair a new SumUp reader", the
  Pair button, "{name} is paired", "Pair again…".
- **Unpair from SumUp…** stays the menu item; the dialog title is "Unpair {name} from SumUp?".
- Spanish moves to the "Emparejar" family the SumUp dialog and Devices already use: "Vincular un
  lector nuevo" becomes "Emparejar un lector nuevo", "Sin vincular" "Sin emparejar", and
  "Desvincular" the matching unpair word of that family (the plan checks it against the Spanish
  translation guide). Other locales follow the same verb.
- "Already added" becomes "Already in Waitron"; "Saved name and print settings" becomes "Deleted
  earlier. Adding it brings back its name and slip setting." (F21); raw model values print as the
  product name ("SumUp Solo", F22, F11).

## Part 1 — what's broken (frames r3, r4, r5, r6, r7, r8)

2026-12-13 (A2036, owner's 14:09 answer and the watcher's queue decision): the red menu entry is
**Delete…**, matching Printers and Devices. The confirmation asks **Delete {name}?** and its
button says **Delete**. The provider section explains what will happen at that provider.

2026-12-05: the owner chose one action, **Remove**, in place of Unpair and Delete
([Part 1b plan](../plans/2026-12-05-a1854-part1b-remove-and-details.md)). It is today's Delete
under that name: red "Remove…" is the row menu's only removal item, and it also takes a paired
reader out of the provider account where the provider can do that and is connected. Frame r8
(Unpair) and r5's "Pair again…" and "Unpair from SumUp…" items are not built; the "Pair again…",
"Unpair from SumUp…" and "Desvincular" words in The words above, and the Row menus, Unpair and Delete bullets below,
record the design as it stood before that choice.

- **Loading and a failed load (r3; F2, F3, F30).** While the reader list loads, the table's place
  shows a bordered box with a spinner and "Checking card readers…" in muted text, so Other card
  machines no longer jumps. A failed load shows, in the same place, a box in the danger tint with a
  danger border: bold "Couldn't load your card readers.", under it "The box didn't answer. Check this
  computer's connection, then try again.", and a secondary **Try again** button at the box's right
  that re-runs the whole load (list, then statuses). The **Refresh** button goes: statuses already
  refresh every 60 seconds (`apps/dashboard/src/screens/payments-screen.ts:767`). Today Refresh
  only re-reads the statuses of readers already on screen, so after a failed load it does nothing.
  2026-12-05, as built in PR 1a: the list uses the shared table's grey loading shapes and its read
  notice (the owner's 2026-12-02 decision for every dashboard page,
  [one-of-each spec](2026-12-02-one-of-each-ui-design.md), Round 2), and the cause drops its
  next-step sentence under the owner's 5 December refusal rule; see the
  [Part 1 plan](../plans/2026-12-05-a1854-part1-card-readers-fixes.md).
- **Details (r4; F10, F11, F12).** Title: the reader's name alone. Under it the status dot and word
  (Part 2's dots). For Unknown or Offline, one sentence: "Waitron couldn't reach this reader through
  SumUp. Check it's switched on, charged and within Wi-Fi or Bluetooth range, then press Check
  again." Then a two-column list, muted labels on the left: Last seen ("Yesterday at 23:14", in the
  venue's time, never ISO), Carried by ("Nobody" muted when nobody), Connection ("Wi-Fi",
  "Bluetooth" for `btle`), Model ("SumUp Solo"), Serial number, Software (today "Firmware").
  Activity goes. A line SumUp never reported is left out, not drawn empty. Footer: **Close** on the
  left, teal **Check again** on the right, which re-asks the provider for this reader and redraws
  the dialog.
  2026-12-05, as built in PR 1c: the Unknown or Offline sentence ends after "through SumUp." under
  the owner's 5 December refusal rule; the box not answering reads "The box didn't answer."; Last
  seen uses the dashboard's recent-time wording ("Yesterday 23:14") in the browser's time zone, as
  Devices does; Carried by uses the shared "Nobody has it"; a status read that fails says what
  failed, or "Request unsuccessful, please try again." when nothing says why, instead of the
  provider sentence; the dot is one shared piece (`apps/dashboard/src/widgets/status-dot.ts`),
  which the print job preview and the Printers jobs table also use, and it is 8 px, the print
  preview's size, not r4's 10 px.
- **Row menus (r5; F13, F25).** An unpaired reader's menu: bold **Pair again…** first, then Edit…,
  Details, QR label…, a divider, red Delete…. Pair again opens r11 with the Name filled in. A paired
  reader's menu: Edit…, Details, QR label…, a divider, **Unpair from SumUp…** in ordinary text, red
  Delete…. Only Delete is red. Each item is a 44 px row.
- **Unpair (r8; F25).** Title "Unpair {name} from SumUp?". Body: "{name} stays in this list, but
  can't take payments from Waitron until you pair it again. On its own it works as a standalone
  SumUp reader." A bold section label "These stop taking cards on it" over a bullet list, one line
  per device: "Waiter 1 (chosen on the device)", "Deli till (from its profile)" (the same impact
  read as Delete). A muted line: "To pair it again you'll need a new code from the reader: open
  Settings, then Pairing, on the Solo." Footer: Cancel left, **Unpair** right in the danger outline
  (red text and border on the surface, not filled).
- **Delete (r6; F15, F16).** Title "Delete {name}?" (today "Delete reader?" with the name as a
  separate bold line). Sections, bold labels over bullet lists: "At SumUp" (today "At the card
  provider"; "It's unpaired from your SumUp account"), "Where it's used now" (today "Settings that
  are removed"; the chosen/default lines unchanged). The closing line in **normal weight**: "Its
  payment history is kept. To use it again, add it with Add a card reader and choose it on its
  devices again." The bold comes from the shared delete dialog (`wt-delete-dialog`), so its
  kept-history line becomes normal weight for every caller (A1851 Part 4 asks the same for Devices).
  Footer: Cancel, solid red Delete. After a successful delete a toast "{name} deleted" shows for a
  few seconds.
  _2026-12-07 (A1930): the dialog draws its irreversible sentence bold for every caller again; the
  kept-history line is now the plain `note`, key `payments.delete_kept`._
- **Delete refused during a payment (r7; F14).** Title "{name} is taking a payment". Body: "It's in
  the middle of a payment on {device}, so it can't be deleted yet." then "Finish or cancel that
  payment on {device}, then press Try again." Footer: Cancel left, teal **Try again** right, which
  re-runs the delete check. With no device named (`payments.delete_paying_unnamed`): "It's in the
  middle of a payment, so it can't be deleted yet. Finish or cancel that payment, then press Try
  again." The disabled Delete button goes from this state.

## Part 2 — the list, matched to Devices (frames r1, r2)

- **Title row (F4).** "Card readers" on the left, teal **Add a card reader** on the right, as
  Devices' m1. The simulator banner ("Card payments are simulated. No real card is charged.") sits
  under the title row on demo and Prepare boxes, and the Prepare-box-only "Use card providers' test
  accounts" switch sits directly under that banner (decision 10). No other buttons above the table.
- **Toolbar (F5).** Search, filter and the column chooser show only past the same row count Devices
  uses (A1851 says about 8; use Devices' number, one constant if both pages can share it).
- **Columns (F7–F10, F28).** Name · Status · Battery · Used by · Last seen · ⋮. The Provider column
  shows only while more than one card provider is connected.
  - **Status (F9):** a 10 px round dot before the word, 8 px gap: success fill for Online; warning
    fill for Offline; a hollow ring in the muted text colour for Unknown and Unpaired; Pairing… keeps
    a small spinner in the dot's place. Words unchanged. The status word never wraps under its dot.
  - **Battery:** "82%"; at 20% or below (2026-12-06, watcher: the box's low-battery alert's
    threshold; was "under 20%"), the same warning dot before the number; a muted "—" when there is
    no reading (F8).
  - **Used by (F7, F28):** a device that chose the reader in ordinary text; a device that takes it
    from its profile's default as a muted "↳ {device}". Every name shown, comma-separated, wrapping
    if it must; no "+1" and no hover-only names. A muted "None" when nothing uses it. Under the
    table, muted: "↳ the device takes it from its profile." (only when a ↳ is shown). Today's "In
    use by" (`payments-readers-routes.ts:80-87`) counts both kinds together; the plan splits them.
  - **Last seen (F10):** "Now", "25 min ago", "Yesterday", "3 Nov", as Devices words it; a muted
    "—" when never seen. The plan decides its source (the provider's last activity, which Details
    already shows).
- **Phone (F1, F32).** Below the dashboard's narrow-screen width, one row per reader instead of the
  sideways table, as Devices' m7: a white row with a bottom border, 12 px × 16 px padding; the name
  in bold on the left; on the right the status dot and word, then " · 82%" when there is a battery
  reading; under it, muted 13 px: "Seen {last seen} · {used by}" ("not used" when nothing uses it;
  "↳" kept for profile use). Tapping a row opens it as today. The note "↳ the device takes it from
  its profile." follows the rows. Each row keeps its ⋮ menu (owner, 2026-12-06).
- **Other card machines (F26).** Stays under the list: heading "Other card machines", the muted
  intro, then its rows and buttons inside one bordered surface box, with **Add a machine** at the
  box's bottom left and **Save** at its bottom right, inside the box and not sticky. The sticky
  Save bar (`wt-form-actions`) no longer floats over the reader table. Its intro reads "Card
  machines that don't connect to Waitron. Staff record their payments by hand at the till." (before
  A1854 2b: "The card machines you take payments on that Waitron is not connected to.").
- **Tips leave this page (decision 10, Part 5).** The "Settings" heading and its Save go.

## Part 3 — first visit (frame r9; F27, F31)

- **No card provider connected:** the title row has no Add a card reader. In the table's place, a
  bordered surface box (max width as the frame, about 720 px), 28 px padding: an 18 px bold heading
  "Connect your card provider first", then "Card readers take card payments at the till. Connect
  your SumUp or Stripe account, then come back here to add your readers.", then a teal **Connect a
  card provider** button that opens the card providers page today's "Configure card providers" link
  opens (with today's return to Card readers). That link and Refresh go.
- **A provider connected, no readers:** Add a card reader in the title row; in the table's place a
  bordered box: bold "No card readers yet." then "Press Add a card reader to pair your first one."
- Other card machines shows underneath in both states.
- The "Choose a card provider" dialog (more than one provider connected) loses its "Configure card
  providers" link, which left the dialog without warning (F31); connecting lives on the empty state
  and the Modules page.

## Part 4 — adding and pairing (frames r10, r11, r12; F17–F23)

- **Add a card reader (r10).** Title "Add a card reader". A bold 15 px group label "On your SumUp
  account" (today "Already connected to your SumUp account:", F20). One row per reader on the
  account, divided by borders:
  - Not in Waitron yet: the Name field (shared field primitive, pre-filled as today) with a
    secondary 40 px **Add** at its right; under the field, muted 13 px: "SumUp Solo · serial
    110055550042 · not in Waitron yet".
  - Deleted earlier: bold name · "serial …"; under it muted "Deleted earlier. Adding it brings back
    its name and slip setting."; **Add** at the right.
  - Already in Waitron: the whole row muted, "Already in Waitron" under it, no button.
  - **Only one teal Add (F19):** the first addable row's Add is teal; the others secondary. One
    addable row: its Add is teal.
  - Empty: "No readers on your SumUp account yet." (today "No readers are connected to this
    provider account."). Failed: today's message, with "already connected" read as "on your SumUp
    account".
  - Under the rows, muted: "Not listed? A reader that has never been paired needs its code: press
    Pair a new reader." (today "A reader that isn't listed above needs pairing:").
  - Footer: Cancel left, secondary **Pair a new reader** right.
- **Pair a new SumUp reader (r11).** Title "Pair a new SumUp reader" (today "Add a SumUp reader").
  Body: "On the Solo, open Settings, then Pairing, and type the code it shows. Pairing switches off
  standalone use: afterwards it only takes payments sent from Waitron." Fields **Name** (today
  "Reader name") and **Pairing code**. The waiting line keeps today's spinner and countdown
  ("Waiting for the reader to confirm… 1:42 left"); expired and failed keep today's messages and
  Try again. Footer: **Back** on the left (today "Cancel", which already returns to the add list,
  F23), teal **Pair** on the right, disabled while waiting.
- **Paired (r12; F17, F18).** Replaces today's "Which device profiles can use it?" step, after
  pairing or after Add. Heading: a 24 px success tick beside "{name} is paired". Then "Which device
  profiles take card payments on it?". One shared checkbox row per profile, 44 px tall, pre-ticked
  as today's picker ticks them; a profile that can't take card payments greyed, with its reason on a
  muted 13 px line under its name ("Card payments are off in this profile"), not on a divider. A
  muted 14 px line: "You can change this later in Device profiles." Footer: secondary **Add another
  reader** left (back to r10), teal **Done** right, which saves the ticks; unticking everything
  leaves the reader on no profile, replacing "Leave unassigned".

## Part 5 — edit, and tips (frames r13, r14; F24)

- **Edit (r13).** Title "Edit {name}" (today "Edit card reader: {name}"). Name field. The switch
  **Prints its own slip** (today "Prints its own slip automatically") with the hint "The reader
  prints the card slip itself, so the till doesn't print one." (receipt:
  `apps/server/src/payment-slip-print.ts:52` and `:272` skip the slip for such a reader). A bold
  "Used by" label, then read-only lines: "{device} · chosen on the device" and "{profiles} · device
  profiles" (muted after the dot), then a **Change in Device profiles** link. Footer: Cancel, Save
  (disabled until a change).
- **Tips (r14).** "Offer tips at the till" leaves Card readers for **Venue settings → Venue**, as a
  new panel titled **Payments** between Defaults and Privacy: the switch with the hint "Staff can
  add a tip when taking a card payment." and a Save at the panel's bottom right. The setting itself
  does not change. Today tips and the "Use card providers' test accounts" switch are one form with
  one Save (`apps/dashboard/src/screens/payments-settings-panel.ts`, one read and save through
  `apps/server/src/payments-provider-settings-routes.ts`); the plan splits them so each saves alone.
  Venue settings opens with `venue.view` and the Payments box shows with `hardware.manage`, so no
  default role loses the switch, and an edited or custom role holding `hardware.manage` without
  `venue.view` does (watcher, 2026-12-06 10:45, Q2 (a); confirmed 15:18). The test-accounts
  switch does not move (Part 2).

## Part 6 — help (F29)

A **Card readers** page in the guide (`apps/server/src/guide/en/` and `es/`, like `printers.md`),
taking over `printers.md`'s "Card readers" section (`{#card-readers}`, which becomes a link to the
new page), with sections "Connect your card provider", "Add a reader", "Pair a new SumUp Solo",
"Offline or Unknown", "Remove" (2026-12-05; was "Unpair or delete") and "Other card machines"; and help bubbles in the
dashboard's help mode on Add a card reader and on the pairing-code step, linked as Printers' are in
`apps/dashboard/src/help-guide.ts`.

As built (2026-12-06): the page's opening paragraphs, before the six sections, hold the list, Edit,
Used by, the battery line and the labels; the SumUp pairing bubble's link and words live in
`packages/payments-sumup` (`src/dashboard/help-guide.ts`), as the watcher decided.

## Part 7 — shared and small (F33, F34)

- **F33:** at phone width the dashboard shell's content padding is 8 px
  (`apps/dashboard/src/dashboard-app.ts`, the `@media (max-width: 48rem)` rule's
  `padding-inline: var(--wt-space-2)`), so paragraphs touch the screen edge; Printers shows the
  same. Raise it to `--wt-space-3` (12 px) in the shell, for every page, and check Devices,
  Printers and Card readers at 390 wide.
- **F34:** the simulator banner wraps with `text-wrap: pretty` so "charged." is not alone on a line.

As built (2026-12-06): only the page content moves to 12 px; the banner row and the toast stack keep
8 px (watcher, 2026-12-06 22:53, Q1). The Image library's own phone padding drops to 4 px so it stays
16 px from the edge (Q2), and on a phone the Menus Home preview's frame padding drops from 8 to 4 px
so it still fits three columns at 360 px wide (found in review). At phone width a data table's rows
box reaches 4 px past its container (`--wt-table-bleed-inline`, set by the shell, read by
`wt-data-table`, reset to 0 in `wt-dialog`) while its toolbar keeps the container's edge, so the rows of a table
straight in the content column keep their old width (watcher, 2026-12-07 00:42).

On 8 December 2026, [#5528](https://github.com/clintongormley/waitron/pull/5528) removed the 4 px
bleed on phones so the table card and toolbar align.

## Where Card readers deliberately differs from Devices

No Deny/Pair request rows (a reader never asks to join); no three-number matching step (the Solo's
code is the proof); SumUp's countdown stays (its code really expires, unlike Devices' renewed
window); the "On your SumUp account" list stays (no Devices counterpart, and the quicker path);
Battery stays.

## Findings map

F1 Part 2 · F2 Part 1 · F3 Part 1 · F4 Part 2 · F5 Part 2 · F6 The words · F7 Part 2 · F8 Part 2 ·
F9 Part 2 · F10 Parts 1 and 2 · F11 Part 1 · F12 Part 1 · F13 Part 1 · F14 Part 1 · F15 Part 1 ·
F16 Part 1 · F17 Part 4 · F18 Part 4 · F19 Part 4 · F20 Part 4 · F21 The words, Part 4 · F22 The
words, Part 4 · F23 Part 4 · F24 Part 5 · F25 Part 1 · F26 Part 2 · F27 Part 3 · F28 Part 2 · F29
Part 6 · F30 Part 1 · F31 Part 3 · F32 Part 2 (the phone rows replace the narrow table header) ·
F33 Part 7 · F34 Part 7.

## Order and dependencies

- Parts 1 and 2 first (the owner chose "Fix what's broken first"); Parts 3–5 can share a PR; Part 6
  last; Part 7's shell padding is its own small change, because it touches every page.
- Part 2's row-count threshold, "↳" note and Last seen wording follow A1851's build where it has
  landed; share the constant or helper rather than copying it.
- The shared delete dialog's normal-weight line (Part 1) is the same change A1851 Part 4 asks for;
  whichever lands second keeps it.
- Every PR shows screenshots of the changed frames, light and dark, at the frame's width, set
  beside the approved frame with the differences listed.
