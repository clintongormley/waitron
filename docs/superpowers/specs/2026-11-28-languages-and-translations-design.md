# Languages move to Venue settings; the menu page becomes Translations

> Superseded for where the Languages card sits on Venue settings by [2026-11-29-venue-settings-tabs-design.md](2026-11-29-venue-settings-tabs-design.md), 2026-11-29; the card itself stands.

Status: approved by the owner on 2026-11-28, from the mock-ups below. Backlog entry A1654.

## 1. Why

An Impeccable critique of the dashboard's Content languages page on 2026-11-28 scored it 23 out of
40 (`.impeccable/critique/2026-11-28T18-00-51Z__d-src-screens-content-languages-screen-ts-a0ae1e1d.md`
in the main checkout, not committed). The owner asked whether the page belongs under Products and
menus at all. The reviewers drove the page on the demo venue in a headless browser and traced, by
reading the code, what its settings reach:

- **The page does two jobs.** Translation work recurs with every menu change: the missing counts
  update live (`apps/dashboard/src/api/live-queries.ts`). Choosing the venue's languages and its
  default happens once, at provisioning, from the country and province
  (`packages/menu/src/provisioning.ts`), and rarely afterwards.
- **The default reaches well beyond the menu.** Read in code, not run:
  - It sets the kitchen tickets' headings (`readKitchenLanguage`, `apps/server/src/kitchen-language.ts`).
    Kitchen wording exists only in English and Spanish (`KITCHEN_TICKET_WORDS`,
    `apps/server/src/i18n/kitchen-ticket.ts`), so `kitchenLanguageFor` gives English for a
    Catalan, Galician, Basque or Valencian default.
  - It sets the dish names stored on every new receipt, whatever receipt language staff pick
    (`packages/menu/src/default-language-text.ts`).
  - Blank names in other languages show in it (`resolveEnabledContentText`,
    `packages/shared/src/content-languages.ts`).
- **The enabled list reaches further too.** It decides which receipt languages the till offers
  (`readOfferedReceiptLanguages`, `apps/server/src/venue-locale.ts`), the online menu's language
  chooser, and the language fields of the image library and of Voids and comps. Voids and comps
  already sits under Venue setup.
- **The receipt language is on another page.** It lives on Venue settings → Defaults
  (`apps/dashboard/src/screens/venue-defaults-panel.ts`). Both pages show the same warning
  (`receiptLanguageWarning`, `apps/dashboard/src/widgets/receipt-language.ts`), and neither links
  to the other.
- **The page's own problems:**
  - Make default saves at once and says nothing of the effects above.
  - Add language saves the moment a language is picked, and its only button is Cancel.
  - Edit translations, the frequent job, is hidden in each row's ⋮ menu.
  - "37 missing" is plain text, and the sidebar search finds nothing for "translat".
  - "Required", "regional version" and "content" are never explained, and there is no help bubble.

## 2. Decisions (owner, 2026-11-28)

1. **Split the page.** Choosing languages becomes a **Languages** card on Venue settings. The
   Products and menus page becomes **Translations**.
2. **The receipt language moves into the Languages card.** The Defaults card keeps only the
   takeaway VAT rate.
3. **The Languages window stages its changes; one Save writes them, after a "When you save" list
   of what will change.** This retires the C111 exception (owner, 2026-09-30). Under C111, Make
   default and Delete saved at once, without a window
   (`docs/developers/design-system.md`, Settings cards).
4. **The Languages card is edited by holders of the venue-settings permission (`venue.configure`).**
   By default that is the same people as the menu permission (`menu.manage`): both are held by
   manager and admin (`packages/identity/src/permissions.ts`). The Translations page keeps
   `menu.manage`, as today.
5. **All five critique issues are in this work.** Kitchen-ticket wording in Catalan, Galician,
   Basque and Valencian is not. It must exist, and is added with the regional-languages work (C125,
   [backlog/languages.md](../../backlog/languages.md)). Until then, the "When you save" list says
   which language tickets will actually print in.
6. **Translations covers every name customers see, and stays under Products and menus** (owner,
   2026-11-28, after the spec was first written). The owner pointed out that names are translated
   in more places than menus. Today the counts, the editor and Translate all cover only products,
   variants, options, extras, menus, sections, included menus and units (`TRANSLATION_GAP_KINDS`,
   `packages/shared/src/content-translation-kinds.ts`). Image names, courses, set-menu wording and
   Voids and comps reasons each have per-language fields on their own screens, with no missing
   count and no Translate all. Those four join, as §4.7 says.

   > 2026-12-24, A2364: Waitron's own five units are no longer listed; only the units a venue adds
   > are.

The owner approved the look from the frames below with "Looks right".

## 3. The frames

These are rough HTML mock-ups, not the built screen. They are in
`~/waitron-campaign-shared/mockups/2026-11-28-languages-split/` (never committed): `languages.html`
and one PNG per frame. The example venue is in Barcelona, except frame 5, which uses a Valencian
venue to show a receipt language that the law does not fix.

| Frame | What it shows |
|---|---|
| `1-venue-settings.png` | Venue settings with the Languages card between Venue and Business day |
| `2-required-bubble.png` | With help on, the bubble behind "Required in Catalonia" |
| `3-edit-open.png` | The Languages window as opened, Save quiet |
| `4-edit-adding.png` | A language being added in place, with its "When you save" list |
| `5-edit-main-changed.png` | Main language changed and a language removed: the effects listed, Undo on the removed row |
| `6-translations.png` | Products and menus → Translations |
| `7-editor.png` | The translation editor opened from "37 missing" |
| `8-phone-card.png` | The card at 390px |
| `9-phone-translations.png` | Translations at 390px |

Where this text and a frame differ, this text wins. One known difference: the card's link reads
"Translations: 49 missing", not "49 names missing". A name missing in two languages counts twice,
so "names" would be wrong.

## 4. How it looks, element by element

### 4.1 The Languages card on Venue settings (frames 1, 2, 8)

- **Where:** on the Venue details tab, between the Venue and Business day cards. The tab's order
  becomes Business, Venue, Languages, Business day, Defaults, Privacy, then the module cards. It
  is drawn with `apps/dashboard/src/widgets/settings-card.ts`, like its siblings.
- **Head:** the title "Languages" on the left. On the right, one secondary **Edit** button, shown
  only to a person holding `venue.configure`.
- **Body:** the same two-column label/value grid as the other cards. On a phone the label sits
  above its value. Three rows:
  - **Main language.** The language's name, then the area chip when that language is required
    (§4.5). Below it, one muted line: "Blank names in other languages show in it. Kitchen tickets,
    and the dish names on receipts, use it."
  - **Customers can also choose.** Every other enabled language, one per line, in the order the
    current page lists them. Each has its area chip when required. A regional version is listed
    by its full name, for example "English (United Kingdom)".
  - **Receipts print in.** The venue's receipt language, with its chip when the area fixes it.
    Below it, one muted line naming the other languages staff can print a copy in at the till:
    "Staff can print a copy in {languages} at the till." The list comes from the same source as
    the till's choice (`readOfferedReceiptLanguages`). The line is left out when that list is
    empty. When the stored receipt language differs from the area's fixed one, today's
    `receipts.language_stored` line appears here.
- **Notices:** the area notices the current page shows at its top move into this card, under the
  grid. These are `foreignLanguageNotice` in the country pack (for example Galicia's two foreign
  languages) and the receipt-language warning (`receiptLanguageWarning`). They keep today's
  wording.
- **Foot:** a divider, then a link "Translations: {n} missing" followed by an `arrow`-style trailing
  glyph. It opens the Translations page. {n} is the sum of the missing counts over every enabled
  language. When nothing is missing, the link reads "Translations" alone.

### 4.2 The Languages window (frames 3, 4, 5)

A `wt-modal` titled "Languages", with a `draftScopeFor` scope and a `*.unsaved.test.ts`, like every
dashboard dialog holding staged input. Top to bottom:

- **Main language:** a required select field listing every enabled language, including ones added
  in this window. Under it, the same muted line as on the card. Choosing a language moves it out
  of the list below, and moves the old main language into that list.
- **"Customers can also choose":** a bordered list with one row per enabled language other than
  the main one. Each row has the name and its area chip when required. At the row's right end:
  - **Remove** (`menu-delete` icon, then the word) on a language that may be removed.
  - Nothing on a required language.
  - On a base language that still has regional versions, Remove is disabled, with a muted hint
    under the row: "Remove {regional names} first." This is today's rule (`content_languages.remove_versions`).
    _2026-12-20, A2183: the hint now says only what failed, "Can't be removed with {languages} in
    use.", under CLAUDE.md §3's refusal rule._

  A regional version's row adds a muted "· blank names use {base}".
  Removing a row strikes its name through in muted text and turns its button into **Undo** (`undo`
  icon, then the word). Nothing is removed until Save.
- **Add language:** a secondary button with the `menu-add` icon. It adds a row in place at the
  end of the list holding two fields and a Remove:
  - **Language:** the searchable picker today's Add dialog uses, official languages listed first.
  - **Regional version (optional):** the regions or variants today's "Add regional version…"
    offers for that language, empty by default.

  Choosing a regional version of a language that is not yet offered adds the base language too,
  as a second new row, because a regional version needs its base. New rows have a faint tint
  until saved. The separate Add dialog and the "Add regional version…" menu item are retired.
- **"Receipts print in":** the receipt-language select, with today's choices
  (`receiptLanguageChoices`, the venue-defaults panel). Where the area fixes the language
  (`fixedReceiptLocale`, Catalonia today), it is shown read-only, with its chip. Under it, the
  same "Staff can print a copy in …" line as on the card. When the chosen receipt language is not
  enabled, today's receipt-language warning appears under this field, live as the draft changes.
- **"When you save":** a box tinted with the brand's light fill and outlined in the brand colour,
  shown only once the draft differs from what is saved. One short line per effect, with its
  subject in bold. A line appears only when its subject actually changes:
  - **Kitchen tickets:** when the language the tickets will print in changes. It names that
    language, computed the same way as `readKitchenLanguage`. When that is not the main language,
    it says why, for example "(today: English, because there is no Valencian kitchen wording
    yet)". This line is never written from the main language alone.
  - **New receipts:** when the main language changes: "show dish names in {main}. Receipts already
    printed do not change."
  - **Blank names:** when the main language changes: "in other languages show in {new} instead of
    {old}."
  - **{Language}** (added): "Customers can choose **{language}** on the online menu. Names without a
    {language} translation show in {main} until translated."
  - **{Language}** (removed): "is no longer offered to customers. Its {n} names are kept if you add
    it back." {n} is the count of names holding text in that language. Leave the number out if the
    page has no such count to hand.
  - **Receipts:** when the receipt language changes: "print in {language} by default."
- **Foot:** Cancel on the left, **Save** on the right. Save stays quiet and disabled until the
  draft changes (`saveActionState`). Refusals follow the Forms contract (`docs/developers/design-system.md`):
  - A field's refusal appears under that field. For example, `receipt.language_orders_open` goes
    under Receipts print in.
  - Any other refusal is one bottom message above the buttons.

### 4.3 Saving

One Save is one request, written in one transaction (CLAUDE.md §3, `withTransaction`). Today these
are two writes: the content-languages route (`PUT /management-api/content-languages`,
`apps/server/src/menu-languages-routes.ts`) and the venue-defaults route
(`/management-api/venue-defaults`). The plan decides whether one route takes both, or a new route
replaces them. The route checks `venue.configure`. Every refusal either route gives today is kept,
with its code: a required language, a missing base language, and open orders blocking a receipt
change. A refusal leaves nothing saved.

### 4.4 Products and menus → Translations (frames 6, 9)

- **Sidebar:** the item "Content languages" becomes **Translations**, in the same place in Products
  and menus, still needing `menu.manage`. Searching the sidebar for "translat" finds it.
- **Head:**
  - The title "Translations".
  - One line: "The names customers see, in each language you offer. A blank name shows in {main},
    your main language."
  - **Translate all** at the right, a secondary button. Today it sits inside the translation editor
    (`content-translations-dialog.ts`, with `dashboard-content-suggestions-bar`). It moves here, to
    the page that lists every language, because it is one run over every missing name in every
    enabled language (`buildSuggestionJob`, `packages/menu/src/content-suggestion-collect.ts`).
    The run is unchanged: the same jobs, house-style examples and Cloud connection rules. The
    suggestions bar (run progress, limits, suggestions waiting) moves with it and sits above the
    table. Suggestions still arrive in the editor for review, and nothing reaches diners until
    they are saved there. The editor keeps the bar's "waiting for review" state, but not the
    start button.
- **Warning:** when a required language has missing names, a warning note above the table: "{Language}
  is required in {area} and {n} names have no {Language} yet. Customers who choose {Language} see
  them in {main}." This replaces today's per-row long explanation.
  The watcher requested the main-language rule on 30 November at 04:28. Keep its missing count
  visible and omit its area warning.
- **Table**, three columns: Language, Names, and an unlabelled end column. The ⋮ actions column
  and its inert header are gone. One row per enabled language, main language first:
  - **Language:** the name in bold. The main language carries a "Main language" chip, filled with
    the light brand tint and in primary text colour. A required language carries its area chip.
  - **Names:** when names are missing, a button "{n} missing" followed by a `chevron-right` icon.
    It opens the editor on that language's missing names (§4.5). For a required language it is
    drawn in the warning colours (amber fill and border); otherwise it is a plain secondary
    button with primary-coloured text. "Nothing missing" in muted text when there are none. A
    regional version with nothing of its own shows "Blank names use {base}", as today. The
    loading and read-failure messages stay as today.
  - **End:** a link-styled **Edit all**, which opens the editor on every name in that language.
- **Foot:** one muted line: "To offer another language, or change the main one, go to", then a
  link "Venue settings → Languages" that opens Venue settings scrolled to the card. A person
  without `venue.view` sees the line without the link.
- **Phone:** the table drops to two columns. The language name sits over a muted line ("Main
  language · nothing missing", "Required in Catalonia", "Nothing missing"). The count button or
  Edit all sits at the right end.

### 4.5 The translation editor (frame 7)

This is the same dialog (`apps/dashboard/src/widgets/content-translations-dialog.ts`) and the same
saving, with fewer controls on screen until they do something:

- **Title:** "{Language} translations" when opened for one language. Below it, a muted line: "{n}
  names have no {Language} yet. Changes save together."
- **Filters:** one row with **Show** (the current "Missing in" select, its options reworded as
  "Missing in {language}", "Missing in any language", "All names"), **Kind** and **Search names**.
  "Jump to language" is shown only while "Show every language" is on.
- **Columns:** opened from a count or Edit all, the grid shows Kind, the main language (headed
  "{main} (main)", read-only text) and the chosen language (inputs). An empty input's placeholder
  reads "Blank: shows in {main}".
- **Under the grid:**
  - On the left, a switch **Show every language**. On, it brings back today's full grid, with every
    enabled language and Jump to language.
  - On the right, "{n} edited · Show only edited", shown only once something is edited.
  - "{n} hidden edits" appears beside it only when it is above zero.
  - **Review latest** and today's review notes appear only when the editor knows a name changed
    since it was opened.
  - **Previous / page / Next** appear only when there is more than one page.
- **When nothing is missing:** the line "Every name has a translation in {Language}." and Close.
  None of the controls above are shown.
- **Foot:** Close and Save changes, as today.

### 4.6 "Required in {area}" (frames 1, 2, 3, 6)

- A small grey chip with rounded ends, in muted text, reading "Required in Catalonia" (or Galicia,
  the Valencian Community, the Balearic Islands, Spain: the area whose rule keeps it enabled). It
  replaces today's bare "Required" and the "{Language} stays enabled for venues in this region"
  sentence.
- The chip ends in a `wt-help-tooltip` with `mode="help-mode"`. Following the house rule, its
  bubble shows only while help is on.
- The bubble holds one or two sentences of the law's reason, then a link to the guide's languages
  section. Its words come from the country pack, as English and Spanish pairs, written from
  `docs/compliance/regional-language-rules.md` with the article cited. The Catalonia example in
  frame 2 shows the shape. Where Waitron keeps a language on by the owner's choice rather than
  by law (the Balearic Islands, Spanish elsewhere: `packages/country-es/src/spain.ts`), the
  bubble says so and cites no law.

### 4.7 Every name customers see (decision 6)

- **What joins:** every per-language name field on these screens:
  - the Image library (image names, `packages/media`);
  - Courses;
  - Set menus (the wording `set-menu-terms-form.ts` edits);
  - Voids and comps reasons (`packages/adjustments`).

  Each counts toward its language's "{n} missing". Each appears in the editor with its own **Kind**
  ("Image", "Course", "Set menu", "Reason"), and each row links to its own screen, as products do
  today.
- **Through the module seat, never by import.** Media and adjustments are modules, and the menu code
  must not learn they exist (CLAUDE.md §3, module seams). `WaitronModule.contentTranslations` in
  `packages/module/src/module.ts` is the seat. Today it declares `gaps()` and nothing implements
  it. The plan widens it so that a module supplies its kinds, its missing names, its rows for the
  editor, its saves and its link. Courses and set menus belong to whichever package owns them, by
  the same rule. The list of kinds stops being a fixed list in `@waitron/shared` for anything a
  module owns.
- **Translate all:** the box sends Cloud only the kinds Cloud accepts. Today Cloud accepts
  `course` (`translationKinds` in waitron-cloud's `packages/translation/src/job-body.ts`), which
  the box never sends, so courses join Translate all here. Image names, set-menu wording and
  reasons join once Cloud accepts them: that Cloud change is D655, and it lands first. Until then,
  those rows are counted and editable but left out of the run. The suggestions bar says so in one
  line, for example "Translate all doesn't cover image names, set menus or reasons yet." The line
  goes away when Cloud accepts them.
- **The page's line** stays "The names customers see, in each language you offer", which is now
  true of everything the page counts.

## 5. Words

| Where | English | Spanish |
|---|---|---|
| Card and window title | Languages | Idiomas |
| Main language | Main language | Idioma principal |
| Its line | Blank names in other languages show in it. Kitchen tickets, and the dish names on receipts, use it. | Los nombres en blanco en otros idiomas se muestran en este. Lo usan las comandas de cocina y los nombres de los platos en los tiques. |
| List label | Customers can also choose | Los clientes también pueden elegir |
| Receipts label | Receipts print in | Los tiques se imprimen en |
| Regional field | Regional version (optional) | Variante regional (opcional) |
| Chip | Required in {area} | Obligatorio en {area} |
| Effects box | When you save | Al guardar |
| Page and sidebar | Translations | Traducciones |
| Count | {n} missing | Faltan {n} |
| Row link | Edit all | Editar todo |

"Content languages" / "Idiomas del contenido" leaves every visible string. The error that spells it
"Idiomas de contenido" (`apps/dashboard/src/i18n/codes.ts`, the Translate-all limit) is reworded
to name the Languages card. Every string whose name or wording says "default language" for this
setting says "main language" ("idioma principal"). The Spanish words above are a first draft for the
native-speaker review bundle, like the rest of the interface.

## 6. Links, alerts and the guide

- Every place that opens the old page opens the right new one. A missing-name alert or link opens
  Translations; a language-choice alert or link opens Venue settings → Languages. The places today
  include the screen list and render switch in `apps/dashboard/src/dashboard-app.ts` and the alert
  links in `apps/dashboard/src/widgets/alert-format.ts`; grep `content-languages` for the rest.
  Waitron is not live, so the old address needs no redirect (CLAUDE.md §3).
- The guide, English and Spanish: `content-and-images.md` (its languages section moves its
  "choose languages" part to Venue settings → Languages, and its translation part to
  Translations) and `kitchen-service.md` (its pointer to "Content languages under Products and
  menus"). Follow the help-bubble and guide rules in CLAUDE.md §3.
- `docs/developers/design-system.md`: replace the C111 paragraph with the Languages card and the
  Translations page as built. Add the card to the Venue details tab's card list.
  `docs/developers/products.md`'s mentions of the page are updated in the same change.

## 7. Not in this work

- **Kitchen-ticket wording in Catalan, Galician, Basque and Valencian.** It is added with C125
  (backlog, Regional languages). This work only says, in "When you save", what tickets will print
  in.
- **What languages, defaults and receipts do.** Provisioning, the fallback rules, receipt snapshots
  and the till's choices are unchanged. Only where the settings are made, and how they are saved,
  changes.
- **Cloud accepting image names, set-menu wording and reasons.** That is D655, in waitron-cloud.
  Until it lands, the box leaves those kinds out of Translate all (§4.7).
- **What Translate all sends for the kinds it covers today, and the editor's batch, review and suggestion behaviour.** These are
  unchanged. Translate all's button moves to the page (§4.4), and §4.5 only hides controls until
  they apply.
