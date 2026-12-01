# The till floor's ☰ menu in two layers, and the zone's layout options in the zone sheet (design)

Status: approved by the owner in conversation on 1 December 2026 ("yes much better", then "y"), after
seeing the mock-ups listed below. Decisions marked **owner** are the owner's, on 1 December 2026.
Decisions marked **my call** are the writer's (Claude, the owner's design session) for the owner to
check in the built pictures. Statements about today's code cite `file:line` on `main` at
`af6419a6f7` and come from reading the code, not from running it.

The floor plan itself is out of scope: the owner is sending its changes separately ("floor plan is to
follow"). Where both touch the zone sheet, whichever lands second rebases.

## Why

The owner, looking at the narrow floor's ☰ sheet on a demo venue: "the menu is very long. the items
looks more important than their headers. i wonder if we shouldn't make it a two layer menu. also, a
number of options go nowhere at the moment, eg "To approve" but there is nothing to approve
currently. Should we grey out options that aren't currently useful?" And: "it opens full width at the
moment on a wide screen".

What the code does today:

- The sheet is `#floorMenu` in `apps/till/src/widgets/till-shell.ts:1394`, drawn by
  `floorMoreSheet` (`apps/till/src/widgets/floor-bar.ts:379`). It lists, in one scroll: the person
  and their clock buttons, the waiter's float, **To approve**, the zone's three layout rows, **Bills
  and cash**, **Your time** and **This phone** (Language, Help, a Settings disclosure, Report a
  problem, About Waitron, Log out).
- **To approve** shows whenever the person may approve, with or without anything waiting
  (`apps/till/src/widgets/till-hours-approval-menu-item.ts:6` hides it only for `undefined`).
- **Add a spare table · 0** opens a window saying "No spare tables"
  (`apps/till/src/widgets/floor-zone-menu.ts:101`); **Taken off · 0** opens one saying none are
  taken off (`:122`); **Transfers** with nothing waiting opens "No pending incoming transfers."
  (`apps/till/src/i18n/strings.ts:608`).
- The zone's rows are the only zone-specific rows in the sheet. On wider floors they already sit on
  the floor plan, in the zone toolbar's ⋮ (`floor-zone-menu.ts:208`); they moved into ☰ on the
  narrow floor when its controls went to the bottom bar (#4443).
- Menu rows are already 52 px tall (`--wt-menu-row-height`,
  `packages/ui-core/src/tokens/structure.css:44`); the floor menu draws their labels at about 17 px
  against 12 px headings with no space above a heading. The zone sheet's rows are 60 px with bold
  labels (`floor-bar.ts:258`).
- A bottom sheet spans the whole window on a wide screen (`packages/ui/src/components/wt-row-actions.ts:127`).
  Lane P raised this on 28 November for the dish ⋮ sheet as an owner's choice; no answer was recorded.

## Decisions

### 1. Two layers (owner)

The owner: "almost all of these items are seldom used, so having to make two clicks isn't a huge
problem." The first layer holds only what is used often or needs doing now; everything else is one
tap down.

**First layer**, in this order:

1. The person: name, "Working since …", **Start break** / **Clock out** (today's clock controls,
   unchanged), then the waiter's float card when the person has one (unchanged).
2. **Waiting for you**: a heading and a group, drawn only while at least one row in it has something
   waiting:
   - **Hours to approve** with its count, only when the person may approve AND the count is above 0.
   - **Incoming transfers** with its count, only when the count is above 0.
   Counts use the amber count badge (`wt-count-badge tone="warning"`), as ☰'s own badge does.
3. One group of rows, each opening its second layer, with a small muted second line naming what is
   inside (my call):
   - **Bills and cash** — "Find a bill, transfers" (the second line names only rows this person has).
   - **Your time** — "My hours, my schedule". A group with one row shows that row instead of the
     group (my call): with no schedule, the first layer shows **My hours** itself.
   - **This phone** — "Language, settings, report a problem".
   - **Help**, with today's help switch, stays on the first layer (my call: it is how a new person
     finds their way, and nobody would look for it under This phone).
4. **Log out**, in its own group; then Powered by while a venue logo is in use (unchanged).

The zone's layout rows are not in ☰ at all (decision 3).

**Second layers.** Tapping a group row replaces the sheet's contents with that group: a back arrow
and the group's name at the top, its rows below. Back returns to the first layer. The sheet keeps
its place and does not close and reopen.

- **Bills and cash**: Find a bill, Cash in or out, Close the drawer, Incoming transfers (each under
  today's conditions).
- **Your time**: My hours, My schedule.
- **This phone**: Language, Theme (and the press-buzz switch where offered), Equipment, Profile,
  Report a problem, About Waitron. Today's Settings disclosure goes; its rows sit directly in this
  layer.

### 2. Hide on the first layer, grey out inside a group (owner)

- On the first layer a row appears only when it has something to do (Waiting for you).
- Inside a second layer every row the person is allowed to use shows. A row with nothing to act on
  is drawn disabled, with "None" where its count would be, and does nothing when tapped: "Add a
  spare table — None", "Incoming transfers — None". People who open a group came looking for the
  option, so they see it exists and why it is not available.

### 3. The zone's layout options move to the zone sheet (owner)

The owner: "makes me wonder if those buttons should be on the floor plan instead of on this menu",
then, on the zone sheet: "it is missing the zones for this device, and … that dialog is quite full
already". Agreed answer: **one row**, not three.

- The zone sheet (`floorZoneControls`, `floor-bar.ts:611`) keeps its zone list, status badges,
  counters and kitchen screens as today.
- Its bottom group holds two ordinary rows with chevrons: **{zone} layout** ("Terraza layout"), with
  the muted second line "Spare tables, taken off, {set} plan", then **Choose zones for this phone**
  (today's centred link becomes a row; the action is unchanged).
- **{zone} layout** opens a second layer inside the zone sheet, headed "{zone} layout" with a back
  arrow, holding today's three rows under the heading "Until the next service": **Add a spare
  table** (count), **Taken off** (count), **Back to the {set} plan**. Each opens today's window.
  Decision 2 applies: a 0 count is drawn disabled with "None".
- The layout row shows only when one zone is chosen and the person may change today's floor
  (today's `canChangeToday`); never under All zones.
- **Back to the {set} plan** always shows (owner: tables "are likely [to] move frequently", so
  showing it only after a change would show it almost always, "although we may need it never or once
  in a period"). Tucking it one layer down is the answer.
- The zone sheet's rows become 52 px with regular-weight labels, like the menu's, so the sheet stays
  about today's height with the extra row (mock-up `#zones2`).

Every floor uses the bottom bar and this zone sheet, at every width; the wider floors' zone
toolbar and its ⋮ go ([floor plan spec](2026-12-01-till-floor-plan-fit-swipe-design.md), decision 1).

### 4. Look: grouped rows (owner)

Both sheets draw their rows in rounded white groups on a light ground, with space above each group
heading; headings stay small, bold, uppercase and muted (the design system's Label Versus Section
rule). Row labels 16 px. Values and second lines muted.

This look is the shared menu sheet's (`wt-row-actions` `sheet-variant="menu"` and `wt-menu-row`),
not these two sheets' alone (my call, from the house rule that a look problem is fixed in the shared
component). Every other menu sheet changes with it: the lane posts a picture of each (the dish ⋮
sheet, Find a bill's chip sheets, the order's menu sheets) before landing.

### 5. Wide screens (owner)

When the window is wider than about 480 px, a menu bottom sheet becomes a panel about 420 px wide,
anchored above the button that opened it, with rounded corners and the scrim; below that width it
stays a full-width bottom sheet. This is the shared sheet's, so it answers lane P's 28 November
question for the dish ⋮ sheet too.

### 6. Words (owner)

- "To approve" becomes **Hours to approve** on this sheet (English); Spanish "Horas por aprobar".
- "Transfers" becomes **Incoming transfers** on this sheet; Spanish "Traspasos entrantes".
- "Choose zones for this phone…" loses its ellipsis as a chevron row: **Choose zones for this
  phone**.
- New: **{zone} layout** / "Distribución de {zone}"; the second lines above; **None**, in Spanish
  "Ninguna" or "Ninguno" to agree with each row (my call on the Spanish).

The till's other menus (`#tillMenu`, the handheld `#menu`) are out of scope.

## Guides

Update the English and Spanish guide sentences that name these routes, among them
`apps/server/src/guide/en/table-service.md` (the ☰ paragraph near line 1117, Equipment near 1170,
zones near 1198) and `apps/server/src/guide/en/staff.md:265` ("open **More** and choose **To
approve**"), and their Spanish twins.

## Mock-ups

Never committed. `~/waitron-campaign-shared/mockups/2026-12-01-floor-menu/`:

- `floor-menu-two-layers.html` — the approved set: `#top-busy` and `#top-quiet` (first layer),
  `#bills`, `#phone`, `#zone` (second layers), `#zones2` (zone sheet, the approved one), `#wide`.
  `#zones` is the first zone-sheet drawing, superseded by `#zones2`. In these mock-ups, the Comedor
  layout row on the ☰ first layer is superseded by decision 3, and the zone sheet's list was drawn
  from the owner's phone screenshot without its counters and kitchen-screen rows.
- `floor-menu.html` — the first, one-layer proposal the owner turned down; `#today` reproduces
  today's sheet roughly (its row heights are wrong; see Why).

## Tests the build needs

- First layer: Waiting for you absent with both counts at 0, present with either above 0; Hours to
  approve absent without permission.
- Each group row opens its layer and Back returns, with focus on the group row it came from.
- A group of one shows its row directly.
- A disabled "None" row does not open its window.
- Zone sheet: the layout row absent under All zones and without `canChangeToday`; its layer's rows
  open today's windows; Choose zones for this phone still opens the zones window.
- Wide window: the sheet is a narrow panel; narrow window: full width. Pictures of every menu sheet
  in both themes, phone and wide.
