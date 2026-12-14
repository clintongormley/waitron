# The till's allergy window: table Send and Counter Pay

Status: approved by the owner, 2026-12-14, board by board. Frames:
`~/waitron-campaign-shared/mockups/2026-12-14-allergy-window/` (`a1`–`a5`, English and Spanish,
light and dark; source `allergy.html`, rendered by `render.mjs`). They are not committed.

This replaces the window that PR #5978 (A1988-1) and the table Send use today
(`apps/till/src/widgets/party-allergy-dialog.ts`). It keeps the window's job and changes its form
and its words. The owner on #5978's screenshots: "The sentence "May eats" and "which May avoids" is
just confusing. Why is there a checkbox there?" and "I don't like the layout at all. It is
confusing."

## Decisions

1. **Whose dish it is.** The waiter says which dishes belong to each allergic guest, on one page per
   guest titled "Which dishes are May's?". This replaces the per-dish "May eats…" tick boxes.
2. **Two kinds of dish** at a table with allergies (owner: "There must be a distinction between a
   dish being served specifically to somebody with allergies, and a dish being served to a table
   where somebody has allergies").
   - **For May:** a dish chosen on May's page. It is checked against May's allergies only, even
     when another guest at the table is allergic to something in it.
   - **For the table:** every dish chosen for nobody, whether shared or a non-allergic guest's.
     It is checked against every allergic guest at the table.
3. **When the alert shows:** at Send (Counter: at Pay's Continue), as its own step, only when a dish
   contains something its guest, or for a table dish anyone at the table, is allergic to.
4. **Words.** "Allergic to", never "avoids": "avoids" reads as a preference. Labelled lists, never
   sentences (owner: "Fewer but more relevant words"; "Let's use the lists rather than the
   sentences").
5. **The guest page is redesigned too:** large allergen buttons with their icons in place of 14
   tick boxes.

## The window

One till sheet (`wt-step-sheet` look; DESIGN.md "Pop-ups, sheets and dialogs") rising from the order
screen's bottom bar, with its grab bar and the frosted screen behind it. On a tablet or till it opens
inside the order column and leaves the menu clear (frames 14–16). Each step after the first draws a
back arrow before its title (DESIGN.md "A window's further step"). Cancel closes the sheet with
nothing sent. It replaces the centred `wt-dialog`.

### Step 1: the question (frame 2)

Title "Any allergies at this table?". Two side-by-side `wt-choice-tile`s, **No allergies** and
**Allergies**, nothing chosen (DESIGN.md's exception for a sheet's two full-width answers). Under
them a Cancel link. No allergies sends at once; Allergies goes to step 2. Later Sends at the same
table skip steps 1 and 2.

### Step 2: a guest (frames 3, 4)

Title "Allergies", back arrow to step 1.

- **Who**, a filled text field, required.
- **Allergic to**, a group label (small, bold, uppercase, muted), required. Under it the 14 EU
  allergens as round toggle buttons, two to a row, each at least 44 px tall: the allergen's icon
  (the till's own allergen icons, as `wt-dish-facts` shows them) and its full name, wrapping to a
  second line when long. Off: pale grey. On: filled in the text colour, white text, ✓ at the end
  (the `togglePill` look). Order as `ALLERGEN_CODES`.
- Turning on **Cereals containing gluten** or **Nuts** opens that allergen's kinds right under its
  row, as smaller round buttons (wheat, rye, barley, oats, spelt, Khorasan wheat; almonds,
  hazelnuts, walnuts, cashews, pecans, Brazil nuts, pistachios, macadamia), same on/off look. At
  least one kind is required, as today.
- **Note for the station**, a filled text field, optional.
- **+ Another guest with allergies**, a text button in the link colour. Guests already entered show
  at the top as one muted line each: "May: milk".
- Buttons: **Cancel** and **Next**, side by side.

### Step 3: which dishes are whose (frames 5, 6, 8, 11)

One page per allergic guest, in the order entered. Title "Which dishes are May's?", back arrow to
the step before.

- The dishes being sent, one large row each (at least 64 px), with a 1 px border and 8 px corners:
  `2 × Croquettes` in semibold, and under it the dish's allergen icons, muted. A round empty circle
  at the end.
- Tapping a row chooses it: pale blue fill, 2 px teal border, the circle filled teal with a ✓.
  Tapping again unchooses it.
- A dish already chosen on another guest's page is muted, cannot be tapped, and reads "May's" at
  the end in place of the circle.
- Choosing no dish is allowed.
- Buttons: **Cancel** and **Next** while another guest's page follows; on the last page **Send**
  (table) or **Continue** (Counter).
- A later Send opens straight on these pages, showing only the new dishes (frame 8).

A chosen dish covers its whole order line, and a dish belongs to one guest at most, as today.

### Step 4: Allergy alert (frames 7, 16)

Only when at least one dish clashes; otherwise the last page's button sends (or continues) at once.

- Title "Allergy alert" in the danger colour, with a warning triangle; no back arrow.
- One entry per clashing dish, separated by hairlines, each a short list:
  - `1 × Steak`, bold, and at the right `For May` or `For the table`, bold.
  - `Contains: milk` in the danger colour, bold. It names only the allergens that cause the clash.
  - For a guest's dish: `Allergies: milk`, all that guest's allergies.
  - For a table dish: `Allergies:` then one indented line per guest it clashes with, naming only
    the allergens it contains: `May: milk` / `Tom: eggs`.
- Allergen names are lower case after a label.
- Buttons: **Back** (to the dish pages, choices kept) and **Send anyway** (table) or **Continue
  anyway** (Counter).

### Counter Pay (frames 9–12)

The Pay sheet's **Allergies?** keeps its two tiles, **None** and **Add allergies**, nothing chosen
(owner, 2026-12-14 morning). **Pay stays in its disabled colour until one is chosen.** Add
allergies turns the Pay sheet into steps 2 to 4; the guest step's back arrow returns to Pay, and
the last step's **Continue** returns to Pay. Back at Pay, Add allergies is chosen and one muted line
under the tiles says what was recorded, the name in the text colour: `Marc: milk · Change`; Change
reopens the steps.

## What reaches the kitchen (frame 13)

On the Station and Pass card and the printed ticket, under each dish, after its existing details:

- **Contains** stays as today: every allergen the dish declares, as icons.
- A guest's dish, whether or not it clashes, in the guest-warning style (red, extra bold):
  `For May` / `Allergies: milk` (all May's allergies), then her note with the speech-bubble icon,
  then `Sent anyway` (smaller, red) when it passed the alert.
- A table dish that contains something anyone at the table is allergic to: `For the table` /
  `Allergies:` / `May: milk` / `Tom: eggs`, naming only the guests and allergens it contains.
- A table dish that contains nothing anyone is allergic to carries nothing.
- The card's ALLERGY label stays. The Allergy changed and Allergy removed notices keep their
  behaviour and take the same lists.

## Unchanged

The answer belongs to the table and is shared by its bills. Editing goes through **Change** or the
table name → Allergies, which uses steps 2 and 3, with dishes already sent shown as "Sent 12:40".
Moving a Counter bill to a table runs the same check. The station keeps its first allergy copy.

## Wording

New or changed staff text. Valencian is the Catalan unless shown. `{who}` is the guest's name as
typed; `{allergens}` and `{list}` are allergen names in lower case, joined with ", ".

| Key (suggested) | English | Spanish | Catalan | Valencian | Galician |
| --- | --- | --- | --- | --- | --- |
| `allergy.allergic_to` (replaces `allergy.avoid`) | Allergic to | Alergia a | Al·lèrgia a | | Alerxia a |
| `allergy.whose` | Which dishes are {who}'s? | ¿Qué platos son de {who}? | Quins plats són de {who}? | | Que pratos son de {who}? |
| `allergy.taken` | {who}'s | De {who} | De {who} | | De {who} |
| `allergy.alert` | Allergy alert | Alerta de alergia | Alerta d’al·lèrgia | | Alerta de alerxia |
| `allergy.for_guest` | For {who} | Para {who} | Per a {who} | | Para {who} |
| `allergy.for_table` | For the table | Para la mesa | Per a la taula | | Para a mesa |
| `allergy.contains_list` (replaces `allergy.contains`) | Contains: {allergens} | Contiene: {allergens} | Conté: {allergens} | | Contén: {allergens} |
| `allergy.allergies_list` | Allergies: {allergens} | Alergias: {allergens} | Al·lèrgies: {allergens} | | Alerxias: {allergens} |
| `allergy.allergies_label` | Allergies: | Alergias: | Al·lèrgies: | | Alerxias: |
| `allergy.guest_line` | {who}: {list} | {who}: {list} | {who}: {list} | | {who}: {list} |
| `allergy.sent_anyway` (kitchen) | Sent anyway | Enviado de todos modos | Enviat igualment | | Enviado igualmente |

Retired: `allergy.eats` ("{who} eats…") and the sentence form of `allergy.contains`. Kept as they
are: the question, No allergies, Allergies, Who, Note for the station, Another guest with
allergies, Next, Back, Send, Send anyway, Continue, Continue anyway, Change, None, Add allergies.
The Catalan, Valencian and Galician words above are proposals for the translation review; the
English and Spanish were shown to the owner in the frames.

## Open for the build

- Whether #5978 builds this, or lands as it is and this follows as its own item: the watcher's
  call.
- The guide pages `apps/server/src/guide/*/products.md#table-allergies` and
  `kitchen-service.md#allergy-copies` describe ticking "the dishes they will eat" and "the
  allergens they avoid"; they change with the build.
