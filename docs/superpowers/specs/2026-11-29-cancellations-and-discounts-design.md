# Cancellations and discounts: two lists, a visible "Always needs approval", and the till's words

Status: approved by the owner on 2026-11-29, from the mock-ups described in §3. Item A1672.

## 1. Why

An Impeccable critique of the dashboard's Voids and comps page
(`packages/adjustments/src/dashboard/reasons-screen.ts`) on 2026-11-29 scored it 25 out of 40
(`.impeccable/critique/2026-11-29T15-38-54Z__justments-src-dashboard-reasons-screen-ts-fc4704e9.md`
in the main checkout, not committed). One reviewer drove the live demo venue in both themes at
1440 and 390 pixels. The other ran the automated checker, which found nothing because it cannot see
inside the page's components, then measured the page by hand. Every tap target was at least 44 by
44, the weakest text contrast was 5.32:1, and focus was visible at every stop. The problems are
about what the page means:

- **"€0.00 a bill" means "every comp needs approval".** The field hint says so
  (`adjustments.field.max_amount_hint`, `packages/adjustments/src/dashboard/strings.ts`), but only in
  help mode. The list shows "€0.00 a bill" for Complaint, On the house and Discount, and the till
  repeats it to waiters as "Bill limit: €0.00" (`comp.bill_cap`, `apps/till/src/i18n/strings.ts`,
  drawn at `apps/till/src/widgets/adjustment-dialog.ts:631-633`). A new comp reason starts with this
  limit and nothing on the form says what it means (`maxAmount: !reason ? "0"`,
  `reasons-screen.ts:636`, read 2026-11-29).
- **"Void" is not the till's word.** The till says "Cancel item", "Cancel, still charge" and
  "Cancel, don't charge" (`cancel_item.*`, `apps/till/src/i18n/strings.ts:102-111`). In Spanish the
  kinds are a verb and a noun, "Cancelar" / "Descuento" (`KIND_NAMES`, `strings.ts`).
- **Two bill limits, and nothing says how they combine.** Each reason has "Most off one bill",
  and the page has "Most comped on one bill". `evaluateComp` (`packages/adjustments/src/policy.ts`)
  asks for approval when either is passed. The reason's limit counts that reason's comps on the
  bill; the page's counts every comp on the bill. Both are deliberate (A1002 design §6,
  `docs/superpowers/specs/2026-11-11-a1002-roles-redesign-design.md`), so this design labels them
  and keeps both.
- **One mixed list, while the till shows two pickers.** The till asks for a cancel reason and a
  comp reason in separate windows. The dashboard orders one list of both kinds, and its Limits
  column leaves out how each reason takes money off.
- **The Spanish errors contradict the rule.** `adjustments.error.maxPercent`,
  `adjustments.error.maxAmount` and `adjustments.limit.invalid` say "mayor que 0" (greater than 0),
  while the English says "0 or more" and 0 is the default (`strings.ts:247-250` and the
  `limit.invalid` entry, read 2026-11-29).
- **A refused delete is a dead end.** Deleting the only cancel reason that asks for a note shows the
  refusal, a greyed Delete and "This cannot be undone.", with no way forward.

## 2. Decisions (owner, 2026-11-29)

1. **"Cancel", not "Void", on every app** (owner chose "Cancel everywhere" over the A773 design's
   "Void / Comp"). Spanish kind name: "Cancelación".
2. **"Discount", not "comp", on every app** (owner: "y" to the recommendation). The page is
   **Cancellations and discounts**, with **Cancel reasons** and **Discount reasons**; Spanish
   "Cancelaciones y descuentos", "Cancelación" / "Descuento". "Free (100%)" stays one of the ways a
   discount is given. The till's English "Comp…" buttons become "Discount…". The starter reason
   "Discount" becomes **General discount**.
3. **Two lists on one page, not two tabs** (the same "y"). Both lists are short, the search covers
   both, and the page fits in about a screen and a half on a computer.
4. **The list** as drawn in frames c1 to c3 ("that looks good").
5. **The discount form** as drawn in frames c4 and c5: "When it needs approval" is a choice, and a
   new reason starts on Always ("Yes, that's right").
6. **The refused delete** as drawn in frame c6 ("Yes, that's right").

Not changed:
- **"Void" where it means something else.** The "Void sales" permission (`sale.void`) and the
  sales and overview counts "Voids" / "Anulaciones" are a whole sale voided for the tax record. The
  payments page's "Recorded void" (`payments.refunds.void`) is the card company's word.
- **Stored values and code names.** The kinds stay `void` and `comp` in the database CHECK and in
  code; this is wording only.
- **The per-language name fields.** The languages design
  (`docs/superpowers/specs/2026-11-28-languages-and-translations-design.md` §4.7) already takes
  them into Translations.
- **The adjustments report's title** ("Adjustment report"). Its kind headings follow decision 1 and 2,
  because they read `KIND_NAMES`.

## 3. The approved look

The frames are in `~/waitron-campaign-shared/mockups/2026-11-29-cancellations-and-comps/`
(`index.html`, `c1.png` to `c6.png`). They are not committed (mock-ups never are). Each is described
here in words, so the build does not depend on the pictures.

**c1, the list, light, 1440 wide.**
- **Header:** the title "Cancellations and discounts" with the intro "The reasons staff choose when
  they cancel or discount an item." beneath it, then one search field across the content width.
  There is no Add button beside the search.
- **"Cancel reasons":** an 18px section heading, with an outlined (not teal) "Add cancel reason"
  button at the right of the heading line. Below it is today's `wt-data-table` look with three
  columns: the drag handle, Name, and the pinned ⋮ row menu.
  - Each name is bold. "Note required" stays the existing small outlined lozenge after the name.
  - There is no Kind column and no Limits column.
  - Under the table, in muted 13px: "Drag ⋮⋮ to set the order the till lists them in. Who may
    cancel is set by the Refund permission."
- **"Discount reasons":** the same heading and outlined "Add discount reason" button, 32px below
  the cancel note. Its table has four columns: the handle, Name, "When it needs approval", and ⋮.
  - The Name cell has two lines: the bold name (with its lozenge), then in muted 13px how it takes
    money off. The joining words are "Free, a percentage or an amount", "A percentage or an
    amount", "A percentage", or "Free or a percentage".
  - The approval cell reads "Always needs approval" for a zero limit. Otherwise it reads one line
    per limit: "Up to 50% off an item", "Up to €50.00 on a bill". Plain text, no colour, no lozenge.
  - The note under the table: "Drag ⋮⋮ to set the order the till lists them in. Past a reason's
    limits, someone who can approve discounts enters their PIN."
- **"All discounts on one bill":** a section heading, then the muted sentence "Counts every discount
  on the bill, whatever its reason. Past this, a discount needs approval too."
  - Below the sentence is the field "Most off one bill, all discounts", 320px wide, not the content
    width.
  - Its "Save limit" button sits beside the field on the same line, quiet until the value changes,
    as today.

**c2, dark.** c1 in the dark palette, with nothing else different.

**c3, phone, 390 wide.**
- The sections stack. Each section's button reads only "Add", because the heading beside it names
  the list.
- The discount table drops the approval column. Its text becomes a third muted line under the name,
  with limits joined by " · ".
- The bill-limit field fills the width, with Save limit under it.

**c4, Add discount reason.**
- **Title:** "Add discount reason".
- **Kind:** the Kind control stays, reading "Cancel | Discount". It is preselected from the list
  whose Add was pressed, and can still be changed.
- **Name fields and "How it can be taken off":** as today, except the Comp wording. All three ways
  start ticked.
- **"When it needs approval":** a bold group label over two radio choices, each at least 44 tall.
  - **Always**, with the hint "Someone who can approve discounts enters their PIN every time."
    under it.
  - **Only past these limits**.
  - **Always is selected for a new reason.**
  _2026-12-10 (A1949). The shared pick-one bar replaces the Approval label and radio buttons. The selected choice's hint sits below the bar._
- The Note required switch follows, then Cancel and Save at the foot.

**c5, Edit discount reason** (Friends and family).
- **Only past these limits** is selected. Its two fields sit indented under it, at full remaining
  width:
  - "Most off one item" (20 %);
  - "Most off one bill, with this reason" (€ 50.00).
- Under the fields is the muted line "Leave a limit blank for none. The limit for all discounts on a
  bill applies too."
- Choosing Always hides the two fields.
  _2026-12-10 (A1949). The shared pick-one bar replaces the Approval radio buttons. The Limits hint sits below the bar, followed by both fields aligned with the bar._
  _This editor is a named exception to the [Choosing one](../../../DESIGN.md#choosing-one) rule for choices with fields of their own._

**c6, the refused delete** (Other, the only cancel reason that asks for a note).
- **Title:** "Delete “Other”".
  _2026-12-07 (A1930): the refused window keeps the ready question, "Delete Other?"; the key `adjustments.delete_blocked.title` is gone._
- **The refusal:** in a bordered box, the bold line "This reason cannot be deleted yet", then "The
  venue keeps at least one cancel reason that asks for a note, and this is the only one. Turn on
  Note required for another cancel reason first, then delete this one."
- **No "cannot be undone" line** while the delete is refused.
- **Buttons:** Close, and outlined "Add cancel reason", which opens Add with Kind Cancel and Note
  required already on.
  _2026-12-07 (A1930): the refused window is drawn like Units' in-use refusal, under Round 11 of `2026-12-02-one-of-each-ui-design.md` ("A refused delete keeps the shared look") and the rule that a refusal never says what to do instead: no bordered box; the shared list headed "Can't be deleted yet" with one line, "This is the venue's only cancel reason." or "This is the venue's only cancel reason that asks for a note."; buttons Cancel, Add cancel reason and a greyed-out Delete. The `adjustments.delete_blocked.*` keys are gone._

## 4. What changes

### 4a. The page (`reasons-screen.ts`, `strings.ts`, `reason-delete-copy.ts`)

- **The list:** two `wt-data-table`s, one per kind, each reordered within itself. The order the till
  lists each kind in is unchanged in meaning; only the drag no longer crosses kinds.
  - **Positions:** `position` today numbers the whole mixed list. Whether reordering keeps one shared
    sequence or numbers each kind separately is the builder's call. The till must list each kind in
    the order its table shows.
  - **Search:** one search filters both tables. A table with no matches shows the existing "Nothing
    matches your search." in its place.
  - **The empty state:** "No reasons yet." stays, per table. A venue always keeps a cancel reason,
    so only the discount table can be empty in practice.
- **The approval choice is a view of today's stored limits, with no new column and no migration.**
  - Always is saved as `maxAmount = 0` and `maxPercent = null`.
  - A stored reason with either limit at 0 opens on Always. This mapping is lossy for an existing
    reason that has a 0 in one field and a value in the other; the builder checks whether any
    starter or demo reason has that shape and says what Always does to it.
  - Under "Only past these limits", 0 is refused in both fields with "Enter more than 0, or choose
    Always." Spanish: "Escribe un valor mayor que 0, o elige Siempre."
  - The page-level limit keeps accepting 0, which means every discount on any bill needs approval.
    Its Spanish error is reworded to match the English "0 or more".
- **Fix the Spanish limit errors** (§1) to match their English.
  In the dashboard build of 2026-11-29, the reason's limit errors describe values above 0 in
  both languages. The bill-wide limit accepts 0.
- **The empty percent field** today reads "No limit %", with the hint running into the % mark. Fix
  it in the shared price/number field the screen uses, for every screen, so a placeholder never
  runs into its unit.
- **The Void note hint** is drawn twice, once as the switch's description and once as a hidden
  paragraph (`reasons-screen.ts:1361-1374`, reported by the design review). Keep one.
- **The refused delete** as c6. Its "Add cancel reason" opens Add with Note required on.
- **Wording.** Every English and Spanish string in `packages/adjustments/src/dashboard/strings.ts`
  that says void or comp follows §2: the nav label, title, intro, kinds, errors, hints, and the
  delete and report copy. `adjustments.void_rule` becomes the cancel note's second sentence.

### 4b. The words elsewhere (not the till)

- **Dashboard** (`apps/dashboard/src/i18n/strings.ts`):
  - the permission labels become "Apply discounts", "Approve discounts" and "Manage discounts";
  - `orders.detail.pending_comp` becomes "Discount: {name} −{amount}";
  - both languages change.
- **Setup's restore preview** (`apps/setup/src/i18n/strings/restore.ts`,
  `config_preview.module.adjustments`): "Cancellations and discounts".
- **The corrections report's English** (`apps/server/src/i18n/corrections-report.ts`): `freeKinds.comp`
  "Comp" becomes "Free". Spanish keeps "Invitación", which already means a free item.
- **The starter reason "Discount"** becomes "General discount" (`packages/adjustments/src/provisioning.ts`,
  `starter-content.ts`): es "Descuento general", ca and ca-ES-valencia "Descompte general", gl
  "Desconto xeral".
- **The guides**, English and Spanish: `apps/server/src/guide/{en,es}/table-service.md` and the
  other English guides that say comp or void for an item (`invoices.md`, `modifiers.md`,
  `staff.md`, `data-protection.md`).
  - Line 25's "set a limit to **0** when each comp needs approval" becomes "choose **Always**
    under **When it needs approval**".
  - Keep the help-bubble and guide rules in the root `CLAUDE.md`: orient, and cut rather than
    explain.

### 4c. The till (`apps/till/src/i18n/strings.ts`, `codes.ts`)

- **The Comp window's English:** "Comp…", "Comp served…", "Comp the bill", "Comp the whole bill",
  "Review comp", "Comp {amount}" and "Apply the comp" become the same phrases with "Discount".
- **The till's refusal messages** in `codes.ts` that say comp follow the same rule. Spanish already
  says "Descuento".
- **`comp.bill_cap`** shows "Needs approval" when the reason's bill limit is 0, instead of "Bill
  limit: €0.00". Spanish: "Necesita aprobación".
- **This rides after A1621's till pieces (lane B, PRs 6a to 6c).** Those rebuild the same Comp window
  (`~/waitron-campaign-shared/mockups/2026-11-29-discounts-on-the-till/`), whose mock-ups already
  say "Discount". Whichever lands second carries the words.

## 5. How to build it

Three slices for lane D, each with screenshots in its PR beside the matching frame, in both themes
at 1440 and 390 pixels, and an `impeccable:impeccable-finish-reviewer` pass against the frames
before landing.

1. **The page (§4a).** Tests:
   - two tables, each reorderable only within itself, with the till's order per kind following it;
   - search across both;
   - Always shown for a stored 0, and saved as 0;
   - a new reason starts on Always, with its kind taken from the list's Add;
   - 0 refused under "Only past these limits";
   - the approval cell's wording for each limit shape;
   - the refused delete's text and its Add with Note required on;
   - each changed string in both languages;
   - the unsaved-changes and axe tests updated for the two tables and the radio group, in both
     themes.
2. **The words elsewhere (§4b).** Tests: the starter reason's name in every starter language; the
   corrections report's English free kind; the guide tests
   (`apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts`). Grep the tree for
   pinned "Voids and comps" and "Comp" strings in tests and fixtures, and change them to the new
   words, not to the code.
3. **The till's words (§4c)**, after A1621's till PRs land, or handed to lane B to carry in them,
   as the watcher decides. Tests: the Comp window's strings in both languages, and "Needs approval"
   for a zero bill limit.
