# A simpler Patch live menu (A2739)

> **2027-01-01:** the owner reversed the answer that the box should not check for things the screen never sends. The
> checks come back in section 6 of the [A2763 design](2027-01-01-a2763-menu-code-tidy-up-design.md).

Status: approved by the owner, 31 December 2026. The strip's drawing was approved the same day: asked "Is this
drawing OK to build?", **"y"**.

"Change a menu that is live" has two ways in: the **Patch live menu** window, and the question after a
product's allergens are saved. On 31 December the box made 166 decisions for it and the window about 325
more. The owner's recorded decision of 27 October (A1151) is that this is an emergency tool and stays plain.

## What the owner decided (31 December 2026, logic map review, owner chat)

- "Let the last correction win" (put each correction on whatever is live, instead of making the person
  reload): **"ok"**. The risk shown was that a price typed for the old menu can replace a new one.
- "Correct allergens in one place" (after saving the product; no longer in the Patch window): **"ok"**.
- "Stop checking for things the window can't send": **"yes"**.
- Names on included menus. Asked "shall I do it that way?", for "let people correct any name they see. What
  they type replaces the name everywhere that section appears on the live menu. Nothing is greyed out":
  **"yes"**.
- A line in the product while a live menu shows old allergens, with an Update now button. Asked "shall I add
  that line?": **"ok"**.

Told to the owner and not objected to: a correction whose item has left the live menu is left out and named,
and the others go live.

## 1. Allergens and diets leave the Patch window

First, because the window's review of allergens is what keeps Reload and the revision check alive.

- The window no longer offers "Use the product's current allergens and diets". Out go its review of
  scheduled versions, the `reviewed` and `queued` parts of the request, the refusal
  `menu_patch.declarations_changed`, and `queuedDeclarationDrift`, `liveDeclarations`, `queuedChanges`,
  `subjects` and `assertPatchReviewed` if nothing else uses them.
- A patch never changes a scheduled version's content. It is still scheduled again under a new number, as
  today, because the highest number that is due is the live one.
- **The question after saving a product stays as it is:** every live menu, a list of scheduled versions to
  tick, and the kitchen told about open orders.
- **New: a strip at the top of Edit product** while any live menu shows allergens or diets of the product or
  one of its variants that differ from what is saved. Drawing, with its rules check and
  stranger's read: `/Users/clintongormley/waitron-campaign-shared/mockups/2026-12-31-old-allergens-line/`.

  - Words: "The live menu [menu] still shows the old allergens and diets."; "The live menus [menu] and [menu]
    still show the old allergens and diets."; from three, "4 live menus still show the old allergens and
    diets." Spanish: «La carta publicada [menu] aún muestra los alérgenos y las dietas anteriores.»; «Las
    cartas publicadas [menu] y [menu] aún muestran los alérgenos y las dietas anteriores.»; «4 cartas
    publicadas aún muestran los alérgenos y las dietas anteriores.»
  - **Update now** opens the same question. Not now leaves the strip. After an update it goes.
  - Not shown on a new product, in a variant's own window, or when only a scheduled version differs.
  - While the window holds unsaved allergens or diets the strip stays, so nothing jumps, and Update now is
    switched off, since Save then asks. `wt-banner` gains a way to switch its button off.
  - The question gains a line, also after a save: "Nothing else on them changes." («No cambia nada más en
    ellas.»), under the line that names the live menus, so not when only scheduled versions differ.
  - When the update fails, opened from the strip: "These menus were not updated: …" («No se han actualizado
    estas cartas: …») and "Waitron could not confirm the update for: …" («Waitron no ha podido
    confirmar la actualización de estas cartas: …»), without "The product is saved, but",
    because other fields may be unsaved.
  - The product's read answers which menus differ, by the rule the save already uses.
  - From the strip there is no "value before the save". A scheduled version starts ticked when it holds the
    same allergens and diets as that menu's live version, and unticked otherwise, also when the live version's
    own copies disagree. This follows the owner's
    answer of 25 November, "ticked only when it still has the old value".
- Preview's advisory says "Publish or patch the menu to put them live." The patch can no longer do that, so
  its words change to name the two ways left: publishing the menu, or updating it from the product.

Allergens can harm someone. Before the window's part is deleted, a test shows that the question and the
strip reach every place it reached: a dish, a variant, an extra, and a set menu's copy.

## 2. The last correction wins

- The request carries the corrections and no version. The box puts them on the version that is live when it
  arrives. `menu_patch.base_changed` goes.
- **A correction whose item is not on the live version is left out and named**, and the rest go live. The
  answer lists what was left out; the page says so after the window closes, as saving a menu does. A price
  for a dish that now has variants counts as such an item. If nothing is left to correct, no version is
  made and the person is told.
- The window keeps the version it opened on. While it is open it neither follows newer versions nor works
  out what still fits. Reload goes, with `rebase`, `follow`, the held and newer reads, and the notes about
  dropped, trimmed and refixed changes. A failed first read still offers Try again.
- Text is sent only for languages the person changed, so a language they left alone keeps what is live.
- If a language is switched off while the window is open, its text is saved and nobody sees it until the
  language is on again. No refusal.

## 3. Checks the window can't trigger

These go, with the tests that exist only for them: the body is not a list; an unknown kind of item, field or
id; the wrong kind of value; the menu is a set menu; the menu has no live version; nothing would change
(answered as done); the product was not found, in the question's request.

These stay: a blank name, a price that is not a proper price, text that is not accepted, a photo no longer
in the library, a deleted menu, and the permission. The window uses the same value checks while the person
types, so those stay in the shared code.

Confirm each one from `menu-patch-dialog.ts` and `menu-patch-draft.ts` before removing it, and keep any that
turns out to be reachable, saying so in the pull request. Reading an id that only an object's prototype has
must still find nothing.

## 4. Names and photos on included menus

- A correction to a section's name or photo is written everywhere the section appears on that live menu,
  whether or not an included menu's folder sets its own. No language is greyed out, and "The included folder
  sets this name." goes.
- Out go `takesChange`, `fixedLanguages`, the per-language reading in `patchFieldValue`, and the draft's
  `settled`.
- The next publish builds the menu again, so it puts the folder's own names back, as it does for every
  patched value. Preview compares a folder's own names separately from the names it shows; test that a
  patched folder name does not make Preview report a change that is not there, or hide one that is.

## Build notes

- Two pull requests: part 1, then parts 2 to 4. Both change a contract between packages and part 1 touches
  allergens, so both take the full review. No migration, no reset, nothing fiscal.
- After A2734 and A2735, which change neighbouring menu code.
- Update the guides (Patch the live menu in an emergency; allergens), the A1151 entry in
  `docs/backlog/menu.md` (its scheduled-version exception goes), and give lane P the strip as a
  `Design rule change:` line.
- State the number of decisions before and after, in the box and in the window. Estimates: about 80 fewer of
  166 in the box, and about 115 of 325 in the window.
