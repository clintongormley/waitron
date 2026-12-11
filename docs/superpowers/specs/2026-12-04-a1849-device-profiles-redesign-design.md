# Device profiles redesign (A1849) and no sign-in on kitchen screens (A1848)

Status: design approved by the owner on 2026-12-04 over mock-ups; build queued. Not fiscal: lanes
land their own PRs.

Source: an Impeccable critique of the dashboard's **Device profiles** page (session
"impeccable critique of Device profiles", 2026-12-04), scored 23/40. Snapshot:
`apps/dashboard/.impeccable/critique/2026-12-04T13-06-44Z__src-screens-device-profiles-screen-ts.md`
in the main checkout (not committed). Finding numbers F1–F32 below are that critique's. F8 (Cancel
discards without asking) was withdrawn: an explicit Cancel discards without asking by house rule
(`docs/developers/conventions-ui.md`, "Unsaved changes").

Pictures (never committed): `~/waitron-campaign-shared/mockups/2026-12-04-a1849-device-profiles/`.
`caps.png`, `add.png`, `equip.png`, `list.png` and `kitchen.png` are the approved frames, drawn with
the real colour and spacing tokens at 1440 wide (`index.html` is their source); `phone.png` shows
the phone list (described to the owner, not put to the vote); `today/` holds screenshots of the page
as it was.

## The owner's decisions

Each question as the owner saw it, then the answer label picked, verbatim.

1. "On the Device profiles page, which problem should be fixed first: the broken 'What it can do'
   tab with the kitchen screen spread over six controls (F1, F2), the device-type change that
   quietly wipes printers and actions (F3), or the setup effort (blank new profile and the printers
   tab repeating one printer four times, F19, F20)?" — **"What it can do tab"**.
2. "How much of the 31 Device profiles findings should the fix cover?" — **"Everything on this
   page"**. That option's description, as shown: "All 31, including wording, phone-width tabs and
   table, and small buttons. The shared items (error tab colour, field focus ring, switch colour)
   would change every screen."
3. Sign-in on kitchen screens. First asked: "The kitchen screen's hint says 'A prep station display
   has nobody signed in', but its next tab lets job roles sign in and General offers Auto-logout
   (F4). PRODUCT.md repeats 'nobody signs in'. Which one is right?" — **"Nobody signs in"**. Because
   that reverses A436, it was asked again with the history: "Cooks can sign in on kitchen station
   screens today. You decided that on 8 October (A436: "kitchen displays can have a login, but i
   would not expect them to log off automatically, or at least only after an extended logout time
   (eg 30 minutes)"), and #4101 built it on 22 November, so a moved dish shows the cook's name. Your
   answer just now was "Nobody signs in". Which should the Device profiles page follow?" —
   **"Remove cook sign-in"** (offered beside "Keep cook sign-in (Recommended)"; the option read
   "Undo A436: kitchen screens never offer Log in, and moved dishes stop showing who moved them.
   This is a behaviour change to the till and server, not just this page.").
4. The mock-ups: "Do these five Device profiles mock-ups look right: (1) the till's 'What it can do'
   with one 'Which kitchen screen can this till open?' choice, (2) Add starting from 'What is it
   for?' with the kind fixed after, (3) printers as one row per printer with ticks, (4) the list
   with a 'Used by' column and an 'in use' delete answer, (5) the kitchen profile with no sign-in?"
   — **"1 What it can do, 2 Add a profile, 3 Printers tab, 4 List and delete, also kitchen
   screen"**, so all five.
5. Then the owner wrote **"go"** to the recommended actions.

## A1848 — kitchen screens: nobody signs in

Undo A436 (#4101, "Let cooks sign in on kitchen station screens", and its later optional idle wait).
After it:

- A kitchen screen (form factor `kds`) never offers **Log in**; the till's compact sign-in panel on
  the station screen goes. Every kitchen action runs under the device's identity, as before #4101.
- A dish moved to another station no longer shows a cook's name; the receiving card shows the
  device that moved it.
- A kitchen profile has no job roles and no auto-logout. The server refuses or ignores them for a
  `kds` profile (the plan decides which, following how other fields a form factor does not use are
  treated). Existing rows in development databases need no migration (no backwards compatibility
  before go-live, CLAUDE.md §3).
- The guide loses the kitchen sign-in and auto-logout paragraphs
  (`apps/server/src/guide/en/staff.md` "Who can sign in on a device", the kitchen-service pages, and
  their Spanish copies). PRODUCT.md and `packages/layouts/src/device-profile.ts:13` already say
  nobody signs in, and become true again.
- `docs/backlog/till.md`'s A436 section records the reversal.

Files #4101 changed, outside tests, as a map: `apps/server/src/device-api.ts`, `device.ts`,
`till-api.ts`, `till-session.ts`, `order-groups.ts`; `apps/till/src/till-app.ts`,
`screens/till-lock-screen.ts`, `api/client.ts`, `i18n/strings.ts`; the dashboard screen; the guide
pages; `docs/developers/conventions-ui.md`. Later changes have moved on since; the plan traces the
current code rather than reverting the commit.

This touches sign-in and permissions, so it takes the full review path (CLAUDE.md global rules,
"risk trigger"). It lands before, or in the same branch as, A1849's kitchen-profile part.

## A1849 — the Device profiles page

Order: the owner put the "What it can do" tab first. Everything below is in scope.

### 1. The till's "What it can do" tab (F1, F2, F14, F12, F22; frame `caps.png`)

Today the kitchen widget returns three loose pieces into the auto-fill grid
(`apps/dashboard/src/widgets/device-profile-kitchen.ts:158-190` into
`device-profiles-screen.ts:613`), so the hint floats in a third column and the "Screen" dropdown
drops under the first. And a till's kitchen screen is set in two unconnected places: the "Stations
button" / "Pass button" / "Runs the pass" switches, and the single "Screen" choice whose station or
pass entry the till's screens read (`till-station-screen.ts` `#readStationChoice`,
`till-pass-screen.ts` `#loadChoice`), so a till can show a Pass button with no pass to open.

> **8 December 2026:** The owner chose the [shared kitchen selector](../plans/2026-12-08-d-a1849-kitchen-pick-one.md) for both profile editors, superseding the radio rows and indented settings described here and in §5.

How it looks, at 1440 wide: the tab opens with **Opens on** (moved here from General; at most the
standard form width), then two columns, each at most 420 px with 48 px between:

- Left. Group label **ORDERS AND PAYMENT** (the small bold uppercase muted label), then switches:
  Takes orders · Takes cash · Takes cards on a connected card reader · Takes cards on a separate card
  terminal · Can leave a bill to be paid later · Prints receipts and payment slips · Opens the cash
  drawer. Then group label **STAFF**: Lets staff clock in · Shows staff their schedule.
- Right. Group label **KITCHEN**, the question "Which kitchen screen can this till open?" in muted
  text, then four radio choices, each with a one-line muted description:
  None · Station screen ("Shows the dishes for its stations; cooks mark them ready.") · Pass ("Shows
  every station's dishes for its zones, to fire and send out.") · Pass display (view only) ("Shows
  the pass without Fire or Ready."). The chosen one opens beneath it, indented behind a thin left
  rule: its station list (Every station, or one switch per station), for a pass its zone list
  (Every zone, or one per zone), **Can fire and mark orders ready** (pass only; today's `run-the-pass`)
  and **Shows dishes from stations not on the pass** (pass and pass display). Then group label
  **ON EVERY SCREEN**: Marks dishes ready · Hands orders over · Shows the kitchen board on the till.

Behaviour: the kitchen choice sets `show-station` / `show-expo` / `run-the-pass` and the profile's
kitchen screen together, so they can no longer disagree. Choosing None clears all three. Switch
labels all take one form (a statement of what the device does). The plan confirms each label's
meaning against the code before wording it (above all `prepare-orders`, `hand-over-orders` and
`act-as-kds` on a till), and keeps "Opens on" offering only screens the tab switches on.

### 2. Adding a profile (F3, F19, F23; frame `add.png`)

**Add profile** opens its own address (for example `/device-profiles/new`), titled "Add a profile",
with the lead "What will devices with this profile be used for? We'll switch on what that kind of
device usually does; you can change any of it next." Four cards, two by two, each 300 px wide with a
bold title and a muted description; the chosen card has a 2 px teal border:

- Counter till — "A fixed till at the bar or counter. Takes orders, cash and cards, prints receipts,
  opens the drawer."
- Waiter's phone or tablet — "Carried around the floor. Takes orders at the table and payment by
  card."
- Kitchen station screen — "A screen at a cooking station. Shows that station's dishes to mark
  ready."
- Pass screen — "A screen at the pass. Shows every station's dishes to fire and send out."

Under them, muted: "You can't change this later. To make a kitchen version of a till profile, add a
new one." Cancel bottom-left, **Next** bottom-right. Next opens the usual tabs filled in from the
choice: Counter and Waiter from the existing starter capabilities
(`packages/layouts/src/device-profile.ts`), the two kitchen choices from the kitchen defaults with
the matching kitchen screen.

The device type is shown on an existing profile but cannot be changed (it is the card chosen at
Add). This removes F3's silent loss. Duplicate keeps the type.

### 3. Printers and card readers (F20, F26; frame `equip.png`)

Group label **PRINTERS**, the lead "Tick what each printer does for this till. Where two printers do
the same job, the till uses the one marked Default and offers the other." Then one table: a row per
printer, columns Printer · Receipts · Payment slips · Cash drawer · Invoices, a tick box in each.
Where two or more printers are ticked in a column, the default one shows "Default" beside its tick
and the others a "Make default" link; with one printer ticked, nothing. Order within a job follows
from the default, so Move up / Move down go. Then group label **CARD READERS**; with none set up:
"No card readers are set up yet. Add one in Card readers." with the link.

The plan checks how the till uses a list's order beyond its default before dropping reordering; if
order matters past the first, the owner is asked with a picture before it is removed.

### 4. The list and deleting (F10, F16, F17, F18, F9, F13, F30; frames `list.png`, `phone.png`)

Columns: Name · Kind of device · Where it serves · What it can do · Used by · ⋮.

- Kind of device reads "Till, phone or tablet" or "Kitchen screen" (F9; also in the editor).
- Where it serves names real places: "Every zone", "Terrace, Dining room", "Station: Grill, Fryer",
  "Pass: every station, every zone" (F13).
- What it can do is a short summary in the editor's order: "Orders · Cash · Cards · Receipts ·
  Pass", "Mark ready · Hand over" (F16). A search that matches a hidden word shows what matched (F17).
- Used by: "2 devices" as a link to the Devices page filtered to them, or "Not used" muted (F18).
- Delete on a profile in use answers before deleting, as a dialog: title "Deli till is still in
  use", text "Bar iPad and Counter 1 use this profile. Give them another profile first; then you can
  delete it.", buttons **Keep it** and **Open these devices** (primary). An unused profile keeps
  today's confirmation.
- At phone width the table becomes cards: bold name, then muted "Till, phone or tablet · 2 devices"
  and the summary line, so no column hides off-screen (F30).

### 5. A kitchen profile (with A1848; frame `kitchen.png`)

Tabs: **General** and **Kitchen screen** only. General has no Auto-logout. Kitchen screen opens with
the muted lead "Nobody signs in on a kitchen screen. Anyone in front of it can use what it shows.",
then group label **WHICH SCREEN IT SHOWS** and the same three radio choices as the till (Station
screen, Pass, Pass display (view only)) with the chosen one's lists indented beneath, then group
label **WHAT IT CAN DO** with the kitchen actions ("Marks dishes ready", "Moves dishes to another
station" on a station screen; the pass's wording settled by the plan). "Act as prep station display"
is no longer a switch: it follows from the kind of device (F5). The old "nobody signed in" hint goes
(F4).

### 6. Wording (F11, F12, F15, F21, F25)

- "Opens on" names screens ("Tables"), never "The layout's first tab".
- "Takes orders" on a kitchen screen gets its own label (see §5).
- Tabs do not repeat their own name as the first heading ("Where it serves", "Who can sign in",
  "What it can do"); "Job roles that can sign in" becomes "Job roles".
- Help: a help bubble on the "What it can do" and "Kitchen screen" tabs, linking the guide's device
  profiles section. The guide's "Use **Counter** … or **Waiter**" sentence is rewritten to the four
  Add choices.
- Spanish strings move with every English change.

### 7. Smaller fixes on this page (F24, F27, F28, F31)

- Editor fields at most the standard form width (F24).
- At phone width the editor's tabs all reachable without a hidden fade, by shorter names or the
  shared component's narrow form (F27).
- The breadcrumb loses its trailing "›" (F28) and its link is a 44 px tap target (F31).

### 8. Shared components: every screen changes (F6, F29, F32)

The owner's scope answer covers these, knowing they change every screen.

- `packages/ui/src/components/wt-tabs.ts`: a tab with an error is marked in the danger colour with a
  count or an error icon, not teal with "*" (F6).
- Text fields and dropdowns: a visible focus ring like other controls', beside the underline (F32).
- `wt-switch`, dark theme (F29). After seeing the comparison on 11 December 2026, the owner said
  “keep today's teal. i assume this is global, not just the device profiles page?” This decision
  applies to the shared switch everywhere.

## Checks the build must show

Screenshots in each PR at 1440 and 390 wide, light and dark, of every changed view, compared with
the frames above. A test for each behaviour: the kitchen choice keeps the three flags and the
kitchen screen in step; the type cannot change on an existing profile; Auto-logout (on a till) offers
only its listed choices (F7); the in-use delete answer names the devices; Add's address
survives a reload.

F7 (letters in Auto-logout read as "never", `device-profiles-screen.ts:1557`) is fixed with A1849:
Auto-logout on a till profile becomes a choice of Never, 2, 5, 15 or 30 minutes.
