# Translations: one item at a time (A2736)

Date: 31 December 2026. Status: approved by the owner in the translations design session of that day ("yes" to redrawing it without the list, checking it, drawing the phone and sending it to be built). Nothing is built.

It replaces the translation editor window and the review of suggestions, and changes [the languages design of 28 November](2026-11-28-languages-and-translations-design.md) §4.4 and §4.5.

**Pictures:** `~/waitron-campaign-shared/mockups/2026-12-31-translations/pictures/`: 22 scenes, `01` to `11`, in English, light and dark at 1280 and light at 390, with dark at 390 too for `07` to `11` (never committed). `07` to `11` were redrawn after the last checks, on the owner's words about the form. Beside them `rules-check.md` ("Verdict: conforms") and `stranger-read.md` ("Verdict: understood"). Where this text and a picture differ, this text wins; the known differences are named below. Spanish is drawn in none of them.

**1 January 2027, form drawings.** The corrections below follow Lane J’s watcher notes at 02:49 and 03:01. See `lane-p-07-11-2.md` beside the pictures. The revised forms await review.

## Why

A critique of the live screens on 31 December scored them 16 out of 40. On a test venue, 150 names in two languages gave 300 suggestions, in a review window 23,768 px tall in a 781 px space. Accepting them took three rounds of 100. One product cannot be translated on its own, and the reminder goes at the first look. The three worst faults are fixed ahead of this, in A2733.

What it costs was worked out the same day. Cloud splits a run into groups of about 90 names and sends up to 300 saved names with each group as examples, so one item can have the same examples. A real run of 150 names in two languages used 31,530 tokens in and 12,700 out, 0.95 US cents. One name alone is about 0.3 US cents, estimated from the text sent.

## What the owner decided, 31 December 2026

| Decision | The owner's words |
| --- | --- |
| Bulk and single translation, both | "perhaps we should enable both modes bulk and individual" |
| Translate wherever there is text to translate | "I like translate on the product as well. also on images, on menu categories, wherever we have translatable strings" |
| Blanks first, and Suggest again | "mostly blanks, but suggest again mode would be good to" |
| Choose which languages show | "Can we select multiple languages to display from the dropdown" |
| A colour and an arrow instead of words | "Instead of "Suggested" and "Discard", which take up space. Let's use a different "live" colour for new suggestions, and an X to discard (or an undo arrow?)" |
| Purple | Asked "Is purple right for "new suggestion"?": "yes fine" |
| The AI may improve the main language | "We could even suggest improvements to the original language, eg with spelling corrections or better names" |
| One item at a time, with room for descriptions | "we show one product with all its names, make changes, click Skip or Save, and move to the next one" |
| Descriptions from the start | Asked "Should Translate all include descriptions from the start?": "yes." |
| Accept all | "We could just have an "Accept all suggestions" button to avoid having to review them." |
| It leaves out changes to the main language, unless asked | Asked "Should "Accept all" leave out changes to your Spanish names?": "ok"; later "maybe make it an option to also accept improvements or corrections" |
| No list | Asked "Shall I drop the list?": "yes" |
| One Translate button for each thing | "each place we have translations (eg a product) will have a single Translate button which shows all translatable strings for that thing, in all languages" |
| The form keeps only the main language's fields | Shown both forms: "ah ok, yes that's better" |
| Translations are read in the form, each under its own field, descriptions too | "i think keep the translations with the correct field"; on descriptions: "i'd still show them in the open version" |
| The form's button is Edit translations, and asking the AI is a second press | "This will exist for the free account too, so after opening that window you need a further click to call the translation service (on paid)" |
| Translated names stay readable in the closed form | "when you have all the languages filled in, does it show all the translations in the collapsed view?" |

The owner expects to change things after using it: "once i use it it'll be easier to see how i feel".

Not owner decisions, but choices of the design session: which places get the button, guest emails staying out, "Out of date", the two switches' words, and what a free account sees in the window.

## One window
One window shows one item (a product, a section, an image, a unit …) with a block for the main language and one for each other language, each with all the item's texts: Customer-facing name on one line, and Description where it has one; a unit has Name and Abbreviation. Blocks stand two to a row, and one to a row on a phone. The page and every form open the same window.

- **A suggestion** is a field in the suggestion colour with the undo arrow inside it (spoken name "Undo suggestion"; a screen reader also hears "suggested" with the field). Undo puts back what stood there, blank, saved or typed. When a saved text would be replaced it stands under the field: "Was: Ham croquettes" (04). Typing in the field makes it the person's own: the colour goes, the arrow stays. It needs its own two colour tokens in both themes, fill and bottom line: as drawn, three quarters of the prep stations' purple tint over the surface, and their purple dot. The teal label must reach 4.5 on it and the line 3. The field always keeps room for the arrow, so words never run under it.
- **A blank field in the window** shows ↳ and the text that will appear, whether you opened it from a form or from Translations. The shared field reads the text as inherited. If there is no text to inherit, the field stays empty. The form still lists a missing translation as “Missing” (07b, owner, 1 January 2027).
- **A blank that is meant to be blank** shows its value after ↳, as today, is not counted as missing and is never filled unasked: a variant's description, which comes from its product as one value for every language; an included folder's name, from its menu; a regional version, from its base language. A language locked on a live menu stays locked, with its reason.
- **On a phone** the languages still below stand over the foot with an arrow, "English, French": only those not in view, in the window from a form too, until the last one is. Pressing it scrolls to the first of them.
- **Suggest again** asks for new suggestions for every text of the item, the main language included. **Suggest again** replaces words you had already typed without asking, shows them under the suggestion as “Was: …” and lets you restore them with the undo arrow. While anything is blank that is not meant to be, the button says **Translate** instead and asks only for the blank texts; it is the window's main button until something is suggested or typed (07b).
- **Opening the window never asks the AI.** A press of Translate or Suggest again does. Without the paid service, neither button is there and everything can still be typed (07c). The page's own lines about connecting to Waitron Cloud stay as today.
- **Main language:** the AI may suggest a better spelling or name, shown the same way (04).
- On the page, **Save and next** saves your edits. In a form, **Done** returns them to the form and **Save** saves them.
- A name that does not say what it is keeps today's grey sentence under its blank field.

## From the page: Review (03 to 06)
- Languages (a dropdown with ticks for every language but the main one, which always shows; opened from the main language's row it says "None" and only the main language shows; "All", or the first with "+1"), Show (To review, Out of date, Missing, Everything), Kind and Search decide which items come by. With one language chosen a translator sees the main language beside it (03b).
- "12 of 149", with ‹ for the item before, greyed on the first. The name is a link to the item.
- **Save and next** saves this item in the languages shown. It is greyed when nothing is suggested, typed or undone. **Skip** and ‹ leave it as it is, its suggestions waiting, and ask before dropping anything typed. **Close** asks only when something was typed. After the last: "Nothing left to review" (06), or the same sentence for Missing and Out of date; Everything has no end sentence, its last item has no "next".
- **Out of date (05):** the main-language text has changed since the translation was saved: "Spanish name has changed" in amber under each, with the old name: "Was: Gambas al ajillo". Here Suggest again is the main button, and the foot's says **Keep as it is**, which clears the note; once something is suggested or typed it is Save and next again. Accepting a correction that came from the AI does not make the translations out of date; any other change to the main-language text does. That Suggest again is the main button up there, and none in the foot, is this screen's exception to the rule for foot buttons. The box keeps the text each translation was made from.
- Enter in a field no longer saves. When somebody else changed the item meanwhile, the person chooses between the two, as today. A save that could not be confirmed is read again first, as today.

## The page (01, 02, 02b)
- While suggestions wait, a bar in the suggestion colour: "149 items to review", Accept all, Review. No shared notice has two actions, so this is a new shared piece. The bell's notice stays until none waits.
- Counts are of items. Each language, the main one too ("3 to review", corrections of its names), shows "149 to review", "1 missing" and, in amber, "2 out of date" as buttons that open the window on those items in that language. › opens it on everything in that language, the main language too. "Nothing missing" covers names and descriptions.
- **Accept all** asks once: "Accept suggestions?", with the names and descriptions for each language, Cancel and **Accept** (02 still says "Accept all suggestions?" and "Accept all"; with the switches off it would not be all). It fills the blank texts. Two switches, off each time and drawn only when they have something, add the rest: "Replace translations you already have (12)" and "Correct your Spanish names (3)", named for the main language. What is left out stays for review. The box takes the save in parts; a page toast says how many were accepted, and if a part fails the red line says how many are left.
- Running, refusals, consent, the monthly limit and the required-language warning stay as today; while it runs, "You can leave this page." is added. Translate all sends blank texts without a suggestion, and never touches a saved one.

## In a form (07 to 11)
- The form has fields for the main language only. Under each field stand the other languages to read, one to a line: the language in grey, then the text, whole, or "Missing" in grey (07, 09c). An inherited value appears in grey after ↳ (07f). If the main description is blank, show only languages with descriptions and omit the blank-field hint (07d). On a phone each language stands 4 px above its description, with 12 px before the next language. Names stand under the name, descriptions under the description.
- Under the last of them, one button, always **Edit translations**, in every venue with more than one language. Beside it, or below it on a narrow screen, show “Suggestions to review” or “Not saved yet” in grey (09b).
- Show **Out of date** in amber under the affected language’s text (07e). Include the language in the spoken name of **Keep as it is**. Pressing it clears the warning and button, shows “Not saved yet” and enables **Save**. The form’s **Save** keeps the decision. **Cancel** restores the warning.
- **Closed (09d),** the product's Details line stays as today: names, then descriptions, cut with "…" at two rows.
- The button opens the window over the form with every text in every language, as saved or as typed in the form (07b). A suggestion already waiting from Translate all is there. While Translate works, a circle turns in each blank field (08); they come back as suggestions (09).
- **Done** can be pressed as soon as something is suggested, typed or undone, also while others still load; a reply never replaces words you typed after you sent the request. It is grey until then (07b, 08). It goes grey again when everything is as it was when the window opened. Undoing a suggestion that was already waiting counts as a change.
- **Done** puts the texts in the form; the form's own Save keeps them, and until then "Not saved yet" stands by the button (09b). Cancel leaves the form as it was.
- If the box refuses **Save**, the form shows its usual error message. When the box refuses the names or descriptions, the reason appears in red under the main-language field. The window stays closed. The watcher made this decision on 1 January 2027 at 12:08. It replaces the earlier instruction to reopen the window and focus the field.
- While Translate all runs, a form's request waits its turn, with the turning circle.
- Places: products, variants, menus, menu sections, set menus, included folders, options, their labels, extras, courses, names and descriptions changed on a live menu, images, units, reasons for cancellations and discounts. **Not** guest emails, whose messages have their own languages, wording and inserted details, nor receipt headers and footers: they stay as they are.
- A failure is the red line above the window's foot buttons, and the fields stay open for typing.

## Left out on purpose
The button "Review {count} waiting fixes and notes" (its fixes to customer names are suggestions now). **Kept:** a possible typo in the staff name, in amber under the item's name with Open, a link to the item; the list an option belongs to, in the grey line; the file name of an image without a name.

The table of names, its ticks, paging and the limit of 100; choosing between names and descriptions; clearing or suggesting again for many items at once. The owner may ask for a list again after using it.

## New work behind it

- **The box:** a run for one item, also one not saved yet; a run that asks again for texts that are filled; descriptions in the job, the counts and the review; the text each translation was made from. A single request waits its turn behind a running one. Today one run at a time is allowed and a second is refused.
- **Waitron Cloud:** the job must carry descriptions, and say which filled texts to suggest again and that the main language may be improved. It already takes a job of one item. Today a job's texts are names of at most 500 characters.
- **Before it goes live:** descriptions, and better main-language names, need their own instructions for the AI and a quality trial with the owner, like the one for names. Spelling corrections exist today. The screens can be built and tried with made-up answers before that.
- **The guide,** in every language, says how suggestions look, are accepted and are kept.
- **Shared pieces:** the suggestion's two colours in both themes, the field with its arrow (its circles and arrows on one line, which 08 and 09 are not), the bar with two actions, and the line of languages still below.

## A suggested order

1. The window, the page and Accept all, for names, on today's runs.
2. A run for one item, and Edit translations in every form.
3. Descriptions and main-language improvements, once Cloud takes them.
