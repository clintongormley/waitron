# Till redesign, order screen PR 11: a dish's options on a full screen

**Status: cleared by the watcher on 2026-11-29 (03:27) as cut, with the defaults for all eight questions below.** Lane C, item TILL-REDESIGN-ORDER-MENU. PR 11 of the
[split](2026-11-26-till-handheld-redesign-pass-1.md): “Pick options in a full-screen panel with
defaults, priced extras, note, quantity and Add.” Design:
[§5 “Dish options”](../specs/2026-11-26-till-handheld-redesign-design.md#5-the-menu-and-dish-options),
§12, §14.2 “Choice tile” and “Stepper”, §14.4 “Options”. It needs PR 10b (#4631, `219388ae96`).
It is too big for one three-hour slice, so it lands as **11-0**, **11a** and **11b**, in that order,
each on its own. Line numbers are main at `ca1217c538` unless a PR is named.

**When it lands.** 11-0: nothing changes on the till. The shared top bar can show a close ×, a choice
tile can carry a second line, and a field can be dashed. 11a: tapping a dish with choices opens a
full screen with the dish's name and price at the top. Below, its groups of large buttons run one
under another, under headings such as “Doneness · Choose one”, “Side · Choose up to 2” and
“Sauce · Optional”. Paid extras show “+€1.50”, and a dashed field reads “Note for the kitchen”. At
the foot are − 1 + and a teal **Add · €21.50**. The venue's default is already picked, so Sirloin,
Add is two taps. This applies to a menu tile, a search result, the information window's Add, a
set-menu dish and a weighed dish after weighing, at a table and at Counter. 11b: an unsent row's
**Options** and **Note** open the same screen with the row's choices and **Save**, and the last
radio buttons and the old window go.

## Frames (`~/waitron-campaign-shared/mockups/2026-11-26-till-handheld-redesign/html/f-light.html`)

Built from `f` 1 only. **Never built from:** `e` 1 (turned down, §12: nothing pre-picked, a warning
“Choose one”, the hint “Choose a doneness to add it”), or `f` 2 and 3's opened rows (§14.1).

- **Top bar**, `.appbar`: `wt-top-bar` (`packages/ui/src/components/wt-top-bar.ts:85–115`) with the
  dish's staff name as `heading`. Its `subtitle` is the price its menu tile shows (`productTilePrice`,
  `apps/till/src/widgets/product-name.ts:75`), or on a set-menu dish the folder's “Included” or
  “+€2.00” (`setMenuPrice`, `widgets/set-menu-presentation.ts:5`). A 44 square `close` sits at the
  start, which 11-0 adds.
- **Group heading**, `.opt-h`: the name `lg` bold at the start; the rule `sm` muted at the end;
  padding `--wt-space-4` / `--wt-space-2`.
- **Choices**, `.opts` and `.opt`: `wt-choice-tile` (`packages/ui/src/components/wt-choice-tile.ts:7`)
  two across, gap `--wt-space-2`, side padding `--wt-space-3`, 56 tall (its own
  `calc(var(--wt-tap-min) + var(--wt-space-3))`, `:25`). The check is at the end, and the hint shows
  a non-zero price as “+€1.50” (`.opt small`).
- **Note**, `.note-btn`: `wt-input variant="outlined" dashed` (11-0), 52 tall, `pencil` in its
  `start` slot, placeholder “Note for the kitchen”, `--wt-space-3` margins.
- **Foot**, `.dock` (drawn with `border-top:0`): `wt-foot-button-bar layout="row"` with its `footer`
  part's line removed (`docs/developers/design-system.md:984`). It holds 7a's `wt-stepper`
  (`packages/ui/src/components/wt-stepper.ts:157–172`), then a primary **Add · €21.50** in the free
  width.
- **Window**: `wt-dialog .fullScreen` holding `wt-full-screen-panel`, as
  `apps/till/src/widgets/attendance-day-dialog.ts:292–382` does. It keeps the keyboard band
  (`packages/ui/src/components/wt-dialog.ts:107–112`), so the foot stays above a phone's keyboard.

## The change

**11-0 (shared pieces, lane C, as 10-0 was).** (1) `wt-top-bar` gains `close-label`. When it is set,
the back area draws an icon-only 44 square ghost button with `close`, named by the label, and it
sends the same single `wt-back`. (2) `close` moves into `packages/ui/src/components/wt-icon.ts:119`
from the till's registration (`apps/till/src/till-app.ts:743`, path `widgets/station-queue.ts:60`).
A new `pencil` (Material Symbols “edit”) is added beside it, because §14 keeps the `menu-*` icons off
these screens. The dashboard registers its own `close` (`apps/dashboard/src/icons.ts:42`, through
`apps/dashboard/src/main.ts:29`), and a later registration replaces an earlier one
(`packages/ui-core/src/components/wt-icon.ts:12–16`), so the dashboard keeps its own drawing, as it
does for `search` and `undo` (`docs/developers/design-system.md:2604–2606`, which 11-0 extends). (3)
`wt-choice-tile` gains a `detail` slot under its label, inside the button. It carries an extra's
allergen marks, which the picker shows today because the owner asked for them
(`modifier-picker.ts:1213–1220`). (4) The outlined `wt-input`
(`packages/ui-core/src/components/wt-input.ts`; `@waitron/ui`'s copy is a re-export) gains a
reflected `dashed` attribute: a dashed `--wt-color-border` while it is empty and not focused, and
solid otherwise. That puts the change under `ui-core`'s mutation floor of 90 (where it bites:
`docs/developers/ci-and-gates.md`).

**11a. Adding a dish**

1. **One panel, in new files.** New `apps/till/src/widgets/dish-options-panel.ts` exports a template
   and styles, as `widgets/line-extras-editor.ts` does. This keeps the fields in the picker's own
   shadow root, where its tests find them. New `widgets/dish-choice-groups.ts` draws one group's
   heading and tiles. Today each group is a `fieldset` named by its `legend` (`:1179`, `:1280`),
   and a tile is one pressed button (`wt-choice-tile.ts:106–111`), so each group is a
   `role="group"` element whose name is its heading and rule (“Doneness, Choose one”). New
   `state/choice-rule.ts` words a list's rule: an options list or the variants give “Choose one”.
   An extras list gives “Optional” (minimum 0, no maximum), “Choose up to {n}”, “Choose {n}”,
   “Choose at least {n}” or “Choose {min} to {max}”.
2. **The picker draws it while adding.** When `till-modifier-picker`
   (`widgets/modifier-picker.ts:99`) has no `initialSelections` and is neither `inline` nor
   `lineDetails`, it draws the panel instead of `wt-modal` (`:1103–1137`). It keeps the same
   `beforeClose` leave check, `wt-modifier-confirm` and `wt-modifier-cancel`. × and Escape ask before
   dropping changes, as Cancel does today (`:860–870`).
3. **What goes on this path**, because the frame drops it: the radio buttons and tick boxes
   (`:1007–1029`, `:1222–1241`, `:1277–1307`), the “Selected: 1 / 2” count (`:1180–1183`), the “*”
   marks and the separate **Total** row (`:698–730`), whose amount moves into Add, and **Cancel**.
   **Kept, with the reason:** the allergen filter's “Remove these extras?” question (`:1035–1062`).
   It keeps Add shut until it is answered (`:633`), so the diet filter is never silently overridden.
   Also kept are “no compatible size” (`:1001–1004`) and “no available choices” (`:1303`), which
   refuse a dish that cannot be sold. **Also dropped:** the line under an unmet group, “Choose at
   least {n}.” (`:1184`, `strings.ts:842`). It repeats the heading's rule, it is like the
   hint above the foot in the turned-down `e` 1, and §5 and `f` 1's caption say only that Add
   greys out. The forms rule does not settle it: whether it covers a choice picker is open (`docs/backlog/till.md:344`). The
   group's description points at its heading's rule instead, so a screen reader still hears it.
4. **Choosing.** Defaults are seeded as today: an options list's default, and pre-picked extras
   (`:484–517`). In a “Choose one” group a tap picks a tile, and tapping the picked tile keeps it, as
   a radio does. In an extras list whose maximum is 1, tapping another tile moves the pick to it
   (question 3). In larger lists a tap toggles, and the unpicked tiles disable at the maximum, as
   the tick boxes do today (`:1231`). An extra that may be taken more than once (`maxQuantity` other
   than 1; the default is 1, `packages/db/src/schema/menu/extras.ts:43`) is a full-width row in the
   tile's look with `wt-stepper` at its end (question 4). The handlers re-check each rule. A click
   on a disabled host still reaches its handler, as the comment at `:745–750` says of `wt-button`.
   `#satisfied` (`:627–649`) and the `#step` limit (`:751–766`) stay the one place that decides.
5. **Quantity and Add.** The stepper sets the existing `editedQuantity`, from 1 to `PORTIONS_AT_ONCE`
   (`packages/shared/src/quantity.ts:2`), the server's limit for one write
   (`apps/server/src/order-portions.ts:22–25`). **Change:** `#editsQuantity` (`:1140–1141`), today
   true only for `lineDetails`, also becomes true while adding a whole-portion dish, so `#detail`
   (`:798`) fills the `quantity` the confirm event already has (`:66–67`). The cap is per Add. At a
   table, Add merges into a matching unsent row (`draft-sync.ts:81`), so 99 on top of such a row
   makes a row the server refuses at Send with today's message (`tab.portions_too_many`,
   `i18n/codes.ts:76–78`). That is what 7a's + already allows (`widgets/draft-row-open.ts:149`, no
   maximum), so PR 11 keeps that behaviour rather than reading the merge target. Add reads
   “Add · {amount}”, where the amount is `lineGross` (`state/order-line.ts:28`) of the chosen dish
   or size, its picks and the quantity. That is the same sum today's Total shows. A zero amount
   reads “Add” alone. Add is disabled exactly when `#satisfied` is false. **Change:**
   `menu-browser.ts:517`, which passes `"1"` today, passes `detail.quantity ?? "1"` to
   `addProduct`, and the store's own refusals still apply
   (`state/working-order.ts:527–545`, merging through `draft-sync.ts:81`). There is **no
   stepper** on a weighed dish: its amount was weighed first (`widgets/product-pick.ts:27–28`) and
   is passed in as `quantity` (`widgets/tender-pay.ts:1003–1014`). There is no stepper on a
   set-menu dish either: it stays at 1 (`menu-browser.ts:509`), as Last added has none (PR 10b).
   While `#pickerSetMenu` is set (`menu-browser.ts:500–505`), the browser sets a new `setMenuDish`
   property on the picker. That hides the stepper and makes the subtitle the folder's price.
   **Sizes** keep their full price as the tile's hint, never “+€…”, as the picker shows them today
   (`:1028`) and `docs/developers/products.md:756` says (“its name and full price only”).
6. **Note.** “Note for the kitchen” is the trimmed note today's field sends (`:1089–1095`, at most
   200 characters, `line-extras-editor.ts:24–40`). The new placeholder drops today's “e.g. no
   onion, allergy — nut” (`strings.ts:1294`), because allergies belong in the table's Allergies
   (§5).
7. **Where it shows.** Over everything at every width until PR 12 (question 2). On the 10b menu
   sheet, the panel closes after Add and focus returns to the sheet through 10b's
   `returnCoveredFocusToSheet` (#4631, `screens/table-menu-sheet.ts:142`). The dish shows in Last
   added. The menu refresh that updates or closes an open picker stays (`menu-browser.ts:376–402`).
   `modifier-picker.ts` stays under its 1,500 cap (1,316 now): about 60 lines come in and about
   40 move out.

**11b. Editing a row through the same panel**

8. `lineDetails` (`basket.ts:1091–1135`) draws the panel too. This is reached from the opened row's
   **Options** and **Note** (`widgets/draft-row-open.ts:129–133`), from holding a row
   (`till-table-order-screen.ts:2206`) and from Last added (`:4305`; Counter
   `till-counter-screen.ts:410`). The panel has the row's answers, **Save · {amount}**, the note
   focused from Note (`focusNote`), and the stepper for a whole-portion dish. Below the note, as
   today, sit the course choice, the flag and routing tools (`detail-<n>`, screen `:4711`), the
   station move, a weighed dish's amount field (`modifier-picker.ts:940–966`; the basket sets no
   minimum), the stale-pick refusals (`modifier-picker.ts:1071–1075`) and kept extras. A sent row's
   read-only details show the panel with × only. The basket's **Modifiers** button
   (`basket.ts:1016–1024`) is drawn only when the basket has no `lineDetails`, which is only the table
   screen's empty basket (`till-table-order-screen.ts:4429`; the filled one, `:4640`, and Counter's,
   `till-counter-screen.ts:427`, set it). It is deleted with `modifier.edit`.
9. The `inline` fields in a sent dish's change dialog (`till-table-order-screen.ts:3983–4014`) take
   the same tiles. Its quantity field stays as it is. A whole-portion dish keeps its minimum, its
   message (`table.change_dish_lower`) and **Void** below it. A weighed dish's amount stays
   read-only with no minimum (`:3988–3990`). The radio, tick-box and old stepper renderers and
   `wt-modal` leave the picker, which shrinks by about 150 lines. `modifier.selected_total` and `label.total`'s use there go.

## Money and safety

No server, pricing, fiscal or database code changes. The shared pieces only gain optional
attributes and a slot, so no risk trigger from the house list is touched. The panel
sends the same `ModifierConfirmDetail` (`modifier-picker.ts:63`) as today, with `quantity` added.
The amount on Add is the till's existing preview sum (above), and the server prices the line when
it is saved. Seeding, the allergen-filtered choices (`:535–557`), the minimum and maximum checks
and the stale-pick refusal are unchanged. The server still enforces the extras rules
(`packages/menu/src/extra-contract.ts:186–220`). A sold-out dish still opens its information and
never the panel (`product-pick.ts:9–14`). A sold-out size is a disabled tile (`modifier-picker.ts:1018`). A1515's set
menus keep their grouping: the panel adds the dish with `setMenu` as today (`menu-browser.ts:509`).

## Tests, failing first

- **11-0**, in `packages/ui`: `wt-top-bar.test.ts` checks the close is at the start, 44 square, named
  and icon-only, sends one `wt-back`, and paints its tokens. `wt-choice-tile.test.ts` checks that
  `detail` sits under the label inside the button's name. `wt-input.test.ts` checks that `dashed`
  paints a dashed border at rest and a solid one when focused or filled. `wt-icon.test.ts` checks
  that `close` and `pencil` draw. Each has an axe case in its `*.a11y.test.ts`, in both themes,
  and `packages/ui-core/src/components/wt-input.forced-colors.test.ts` checks that the dashed edge
  still shows in forced colours.
- **11a**: new `state/choice-rule.test.ts` covers every minimum and maximum pair in English and
  Spanish. New `widgets/modifier-picker.panel.test.ts`, at 390 px:
  - Sirloin with Medium as its default: Add is usable at once, reading “Add · €21.50”, and tapping
    it adds one Medium Sirloin, so the dish takes two taps;
  - a maximum-1 list moves its pick;
  - unpicked tiles disable at the maximum, and a forced click changes nothing;
  - an emptied required list greys Add, and no line appears under the group;
  - each group is named by its heading and rule;
  - a size tile's hint is its full price;
  - 3 on the stepper sends `quantity: "3"` and Add shows three dishes with their extras;
  - 99 is the stepper's top;
  - a free extra shows no hint;
  - a counted row stops at its own maximum;
  - × with changes asks first, and × with nothing changed closes without asking.

  New `dish-options.look.test.ts` checks the tiles' 56 height, two across and gap, the heading's
  sizes, the dashed note at 52 and the foot's stepper and filling Add.
  `dish-options.a11y.test.ts` runs axe on the default, unmet, at-maximum and allergen-question
  states in both themes, and checks each group's accessible name. Hosts get one case each:
  - `menu-browser.test.ts`: two Sirloins with Medium make one line of 2;
  - a set-menu dish (`setMenuDish`) has no stepper and shows the folder's price;
  - `tender-pay.test.ts`: a weighed dish with options has no stepper and its weight as quantity;
  - `till-table-order-screen.menu-sheet.test.ts` (10b): after Add, focus is on the sheet and the dish
    is in Last added;
  - `till-counter-screen.menu.test.ts` opens the panel.

  `modifier-picker.keyboard-inset.test.ts:34` checks the foot stays above the keyboard while the
  note is typed.
- **11b**: `basket.line-details.test.ts` and `till-table-order-screen.open-row.test.ts` check that
  Options opens the panel with the row's answers and Save, and that Note focuses the note. A
  weighed row keeps its amount field. A sent row is read-only, with × only.
  `till-table-order-screen.sent-change.test.ts` checks the sent dish's change window with tiles.
  A whole-portion dish below its minimum shows the minimum message and **Void**. A
  weighed dish's amount is read-only, with no minimum. The basket's Modifiers button is gone.

**Changed test checks**, each listed in its PR with `file:line`, the old check and the new one. The
tiles keep today's inputs' ids (`label-<list>-<label>`, `pick-<list>-<product>`), and Add and ×
keep the `confirm` and `cancel` classes, so most `.click()` selectors stand. Checks that read
`.checked` read `selected` through one helper in `widgets/test-helpers.ts`. The `wt-modal` look-ups
become `wt-dialog`: in 11a, `modifier-picker.test.ts:1287`, `:1603`, `modifier-picker.unsaved.test.ts:183`,
`modifier-picker.keyboard-inset.test.ts:43` and `tender-pay.unsaved.test.ts:100`. Also in 11a,
`modifier-picker.test.ts:1005` (“Selected” counter) becomes the heading's rule. In 11b, about 45
id look-ups across 12 files move to the helper, and the line-details `wt-modal` look-ups follow.

## Strings, guides, docs

New strings in `apps/till/src/i18n/strings.ts`, English and Spanish: `modifier.rule_one` (“Choose
one” / «Elige uno»), `_optional` («Opcional»), `_up_to` («Elige hasta {n}»), `_exactly` («Elige
{n}»), `_at_least` («Elige al menos {n}»), `_between` («Elige de {min} a {max}»),
`modifier.add_amount` (“Add · {amount}” / «Añadir · {amount}»), `modifier.save_amount` and
`line.note.kitchen` (“Note for the kitchen” / «Nota para la cocina»). The × reuses
`table.submitted_close` (“Close” / «Cerrar», `strings.ts:1820`, `:4500`). `modifier.minimum_picks`
goes in 11a, and `modifier.edit` goes in 11b. Guides: `modifiers.md` `{#till}` (English
`:128–139`, Spanish from `:139`) rewritten in 11a (full screen, tiles, prices, Add with the
amount, − and +) and in 11b (editing a row). `table-service.md`'s paragraph on Options (English
`:570–573`, Spanish `:608–611`) is updated in 11b.
`design-system.md`: 11-0 the three shared additions near `:965–988`; 11a a “Dish options (till)”
entry. `:3245`'s Add/Save rule already covers Add and Save. `products.md`'s till paragraph
(`:750–760`, sizes with “name and full price only”) is checked and updated to say tiles. The backlog's forms-rule entry
(`docs/backlog/till.md:342–352`) is updated with what the panel does.

## Size, review, pictures

Changed lines, production / tests / test support: **11-0** 50–80 / 120–170 / 0, about 1.5 hours.
Its tests are about twice its production lines because every shared piece it changes needs its own
token-painting and both-theme axe checks (forced colours too for the field);
**11a** 230–310 (plus about 40 moved) / 300–400 / 20–40, about 3 hours; **11b** 120–180 net (about
150 removed) / 180–250 / 30–60, about 3 hours. Review: `finish-branch`'s Codex run-it seat, as
on every branch, given these risks:

- 11a: the leave check on × and Escape;
- the amount on Add against the row it makes;
- the weighed and set-menu routes;
- focus back to the 10b sheet;
- 11b: the flag, routing and amount fields inside the panel.

Pictures go to the watcher, lane P, then the owner. Sizes are 390 × 844, 844 × 390, 1280 × 800 and
800 × 1280, light and dark, English and Spanish, beside `f` 1. They show Sirloin as drawn, Add
greyed, a list at its maximum, Add · 3, the note with the keyboard up, a set-menu dish, a weighed
dish and the allergen question. They are never committed. **Differences to list:**

- the tile's label is bold at every state and its hint is `md` (`wt-choice-tile.ts:67–77`), where
  `f` 1 draws 500, then 600 when chosen, and 13;
- the foot has no shadow;
- the counted rows and the allergen marks are not drawn in `f` 1;
- Counter and the wide till show it full width until PR 12.

## Collisions (whoever lands second rebases)

- **#4631** (lane C, 10b): 11a builds on it (`table-menu-sheet.ts`, `tender-pay.ts`'s `weighing-change`).
- **#4634** (lane K, 14d) adds `wrap-heading` to `wt-top-bar.ts` and `panelInset` to
  `wt-dialog.ts`, the same files as 11-0. Its `panelInset` is what PR 12 can use to dock the panel.
- **#4623** (lane E, A1515-4): `wt-icon.ts` (11-0), `basket.ts` (11b) and `strings.ts`.
- **#4639** (A1650 1b): `working-order.ts` and `draft-sync.ts`. 11a sends quantities above 1 into
  `addMerging`, so its first-order placement cases run after either rebase.
- **#4640** (A1655, customer menu photo framing): `design-system.md`.
- **Lane N 8c** (`feat/n-till-order-8c-unfold-portions`, `99ae0ba080`, not pushed) and #4622,
  #4628, #4620, #4625, #4601: `strings.ts`, guides and `design-system.md` text only.
- **Lane O** later adds a form without the tick and a 64 px height to `wt-choice-tile`
  ([15a](2026-11-26-i-till-pay-primitives.md)), the same file as 11-0's slot. **PR 12** places the
  panel on wide. **N 9b** brings Counter the sheet.

## Questions for the watcher (defaults in brackets)

1. **The cut.** [11-0, 11a, 11b, in order, each landing on its own.]
2. **Placement on wide screens in the meantime.** The split's row 12 gives PR 12 the order column.
   [Until PR 12 lands, the panel fills the screen at every width, as Pay did before 15b.]
3. **A list allowing one extra.** [Tapping another tile moves the pick. Lists allowing more disable
   unpicked tiles at the maximum, as today.]
4. **An extra allowed more than once.** [A full-width row in the tile's look with a stepper,
   because a tile only toggles.]
5. **The note's look.** [The dashed outlined field from 11-0, single line, solid once used.]
6. **Telling why Add is grey.** [Only the heading's rule, which each group's description points at.
   §5 and `f` 1 say only that Add greys out.]
7. **The size group's heading.** [“Variant · Choose one”, today's word (`modifier.variant`).]
8. **Who builds 11-0.** [Lane C, as extensions of the shared pieces, never copies, as 10-0 was.]
