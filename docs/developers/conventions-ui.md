# Conventions — forms, the dashboard, UI primitives and hardware

This file holds the evidence behind the UI-facing conventions in the repo root `CLAUDE.md` section
3 — forms, the dashboard shell and its sessions, hardware and printing, and the unauthenticated
recovery page: the regressions, measurements and pointers that paid for each rule. `CLAUDE.md` or its
`.claude/rules/` files keep the one-line version of each rule and point here for the rest.

<a id="refusals-name-a-self-service-next-step"></a>

## Refusals say what failed; the screen shows the choices left

Say what happened, why and what the person can do about it. If the box retries by itself, say
so. Check the cause and the controls on the screen before naming a remedy. For example, when a
configuration export fails, the person can press **Download configuration export** again.
When a draft price differs, show both prices. Only someone who can change menus sees **Review
and publish**. See `apps/dashboard/src/screens/backup-configuration-export.test.ts`.

On 1 January 2027 (A2785) the owner replaced the December ban on naming a next step and asked
for precise wording. The owner's words were “in general, be specific but concise, "this backup"
rather than "it", "saved"/"updated"/"deleted", rather than "made"”. Keep the choices visible.
Never guess what someone meant to do. The generic message for an unknown cause still applies.

The first exception is a state only a product bug can cause, which may leave the person no
choice at all. Establish that at its site and identify it as a fault in Waitron. No guard
enforces this rule.

Owner decision, 2026-12-05, after reviewing #5044's “Use Cancel… and order it again”: “I said to
you that we should always give somebody a route they can take to solve the problem. And you've
taken that to say I must always tell somebody what's going to happen or what they can do. And
that's not necessarily correct, because you can't guess what their intentions are necessarily. So
instead what should happen is you give a clear error message, this thing failed, and the UI should
make it obvious what choices are left, rather than you going, oh, so you can do this instead.”
Earlier the same morning, of the message for a failure with no known cause: “for the generic
message, let's avoid too many details and just say something like request unsuccessful, please try
again.” This replaced the 2026-10-25 reading that a refusal explains what each choice does.

Owner decision, 2026-10-25, sharpened at 14:02 CET, which still holds where it says who is asked
and who chooses: “Never send the user to talk to somebody else. Explain the situation, ask for an
admin login (if appropriate) and let the user make the choice.” The owner also asked: “what if the
person running setup is the previous person who installed waitron? What are they supposed to do?”

A second exception, the owner's of 2026-10-28 (A1127 Q4): the till and handheld full-disk warning
keeps «Tell a manager». A waiter at a stopped till has no step of their own to take, and the
in-place sign-in that would have given them one (A1127's slice 4) was declined. It is stated at the
strip's words, the `storage.disk_full` branch of `staffNoticeText` in `apps/till/src/i18n/staff-notices.ts`. The owner extended it on
2026-11-06 (A1384) to the till's other full-disk refusals, `storage.disk_full` in
`apps/till/src/i18n/codes.ts` and the `sale.disk_full` group in `apps/till/src/i18n/strings.ts`, for
the same reason; it is stated at both sites. The till's Payments are paused dialog
(`apps/till/src/widgets/payments-paused-dialog.ts`) shows the strip's own words, hint included, and
points at the strip's statement.

A third exception, the owner's of 2026-10-28 (A1167 slice 1): the two backup-room alerts originally named no
next step. The original messages were «Low disk space: the box deleted its oldest backup ({date}).» (or its {count}
oldest backups), with «({date} to {lastDate})» when they were taken on different days and «Backup not made: it needs {needed} free and the disk has {available}.», on the
bell and in their emails (`backup.archives_deleted` and the `spaceLow` variant of
`backup.run_stopped` in `apps/dashboard/src/i18n/alert-messages.ts`; `BACKUP_DELETED_EMAIL_WORDS`
and `BACKUP_REFUSED_EMAIL_WORDS` in `apps/server/src/i18n/box-emails.ts`). The owner's reason: “the
more you say, the less people will read”, so no tips and no rule explanations in the alerts.

_2027-01-01, A2785. Only the low-space refusal in the bell changed. It tells you to free disk space and
says when scheduled backups restart. The email still gives the two sizes without a next step
(`apps/dashboard/src/i18n/alert-messages.ts`, `backup.run_stopped`, and
`packages/ui-core/src/email/i18n/box-emails.ts`, `BACKUP_REFUSED_EMAIL_WORDS`)._

A fourth exception, the owner's of 2026-11-10 (A405 PR 4, #2678): when a print-queue Reprint has
nowhere to go, the dialog names no next step. It says only “No other printer can take this
printout.” (`printers.reprint_none_elsewhere` in `apps/dashboard/src/i18n/strings.ts`). The
Dashboard no longer calls a receipt printer disabled (owner, 2027-01-01, A2764: “only working or
deleted”).

A fifth exception, the owner's of 2026-12-12 (A1945, #5670): where **Check again** cannot settle a
card payment, the till says “Check again, or ask a manager to finalise the payment in the
dashboard.” (`bill_pay.recheck_or_manager`, and `bill_pay.manager_finalises` where the device cannot
check again), stated at `orManagerFinalises` in `apps/till/src/widgets/recovery-refusal.ts`. The
owner's words: “don't link to the dashboard. either add "or ask a manager to finalise the payment in
the dashboard." or add the ability to do so to the handheld in find a bill, and link to that”.

On 17 December the watcher narrowed the fifth exception for A2092. When you check a reader
payment for a whole bill or selected dishes and still have no answer, the till keeps **Check
again** and says what failed. The separate wording for a device that cannot check stays.
See `presented-pay-dialog.ts` and `bill-pay-messages.ts` in `apps/till/src/widgets/`.

The dashboard's full-screen warning opens the manager sign-in in place when the current person
cannot open Box status (`#diskStopScreen` in `apps/dashboard/src/dashboard-app.ts`).

The first A1089 wording fixes (#2054, #2055, #2056 and #2058) referred the person to an
administrator or installer. Their passing tests exercised those messages and existing retries;
they did not establish a self-service remedy for a persistent refusal. All four need separate
reworks. A missing small action belongs in its fix; a substantial missing workflow gets its own
backlog entry, explicitly identified in the message's PR. Do not disguise that gap with new words.

The [A1089 source audit](../backlog/self-service-refusals.md) records the then-current EN/ES words,
producer and available or missing route at `9c896b1aeb3455bd092c45a1be1e594df4e258d0`.
For example, `setup.not_ready` can mean an absent Cloud recovery service
(`apps/server/src/first-setup-backup-source.ts:40`), yet the shell says to wait. A backup's
`backup.staging_space_low` comes from an explicit free-space comparison
(`apps/server/src/backup-sweep.ts:108`), yet its alert substitution says to contact support.
_2026-11-04, A1131bc slice 4: `first-setup-backup-source.ts` is deleted; that cause of
`setup.not_ready` is gone._
_2026-10-28, A1167 slice 1: those staging-space words are gone; the bell then drew the owner's
«Backup not made: …» sentence with the sizes (the third exception above)._
Those reads demonstrate why wording must follow the actual cause; they do not qualify a recovery
procedure. Its [14:02 correction](../backlog/self-service-refusals.md#owner-correction-2026-10-25)
reopens the referrals and applies the sharpened rule to every area. The audit grants no bug-only
exceptions and leaves its listed product fixes open.

**Forms and the shared UI contract**

## New or changed forms use the shared UI contract in `docs/developers/design-system.md` → Forms

How a form, its fields and its buttons look, and when each error shows, is in DESIGN.md:
[Buttons](../../DESIGN.md#buttons) and [Inputs / Fields](../../DESIGN.md#inputs--fields). Use the
`wt-form-actions` in the footer slot when the
dialog has one (owner, 2026-10-17, A849). The owner on a form that saves (2026-10-07, A331): "open a form with the Save button transparent (and disabled?). but as soon as you
make a change, make the Save button active/blue"; how, and the exceptions:
[design-system.md](design-system.md) → Forms. The forms that follow it so far are listed in
backlog A331, and nothing guards it across screens. The owner on an error from a request
(2026-09-29): "Fields with errors should explain the problem";
"if there is a form validation error leave it disabled; if the error comes from a request leave it
enabled". When handling a refusal empties or reveals a required field, that field's own check holds
the action until the field is filled. Cost: before C54, many forms outside the till — the login and
profile screens and the menu editors among them — disabled their action after a server refusal
naming a field, until that field changed. Every input has a semantic
`name` (plus the standard `autocomplete` purpose when one exists, and `new-password` or `off` on a
secret that is not the person's sign-in), never a generated widget id as its identity. A customer's details typed on a shared till or office machine take `autocomplete="off"`
instead, so one customer's details are not offered to the next. For a secret, use `wt-input` with
`type="password"` and localized `.passwordVisibility` words to draw its own reveal button. An inline confirmation embedded IN a form suspends that form's Save and implicit Enter
submission until resolved — no current form embeds one (person-edit.ts's own confirmation moved out
to the row's kebab menu as a separate `wt-dialog`, outside any form, on `ui-overhaul`), so there is
no live instance to point at, but the shape can recur the next time a confirmation lands inside a
form rather than beside one. `wt-form-actions` keeps the primary action bottom-right and Cancel/Back
bottom-left; the sign-in email, password, passkey and Google screens put their own way in
outside it, full width
(design-system.md, login section). Cost: the dashboard login exposed `wt-input-N` to password
safes and disabled incomplete forms without saying what was missing (`ui-login`, owner review
2026-09-09).

When an explanation is a hint, a line under the field or a "?" is in DESIGN.md:
[Inputs / Fields](../../DESIGN.md#inputs--fields), "Hints", and
[Help bubble](../../DESIGN.md#help-bubble). `wt-help-tooltip`'s button closes on outside click or
Escape. Estimated margin uses the [visible field help](design-system.md#hints) under a number field
(A1856, 2026-12-04). The owner's answer of 2026-11-03, that a control with no text box keeps its "?",
was about setup's three file pickers and province.

Nothing guards that hint-or-"?" rule across screens (backlog A237).

Outside the setup wizard that "?" takes `mode="help-mode"`, so it shows only while help is on
(A582; design-system.md, Help mode). Guard: `scripts/help-tooltip-mode.test.ts`, weaker than its
name — it reads, as text, the template and string literals of each non-test `.ts` file under
`apps/` and `packages/`, `apps/setup` excepted. It does not see a "?" made with
`document.createElement`, one whose tag name is built at run time, or one in a `.js` or test file;
it refuses a bound `mode`, even one that resolves to `help-mode`; and it does not check that a badge sits in a positioned box, so a badge without one
hangs over a far ancestor's corner unnoticed.

### A guide says what to do, not how the code decides

Ask of every sentence, in a guide or a help text: does this change what the person does? If the
code handles an exception or a corner case by itself and staff do nothing different, write nothing
about it, and cut the sentence rather than rewording it. No wording options go to the owner for
such a sentence. A sentence staff need to act on stays. This narrows "the guide section that documents everything else"
in the section below. Nothing guards it.

The owner (2026-11-04, on A803 4b's sentence about a moved bill and service steps): "the important
thing here is not to explain all of the details and exceptions and corner cases. people will get
lost in the complexity. and it doesn't matter. what matters is that the table tells you what the
next step is. The user should just trust that the code does the right thing."

### A help bubble orients

What a help bubble says (a `wt-help-tooltip` body, a help-mode badge, a help string in an app's
translations): the main points in a few short sentences, anything people would not find by
trying, and a link to the guide section that documents everything else (where the badge can carry
one; A1247 lists those that cannot). The person can try the screen to learn the rest. Nothing
guards it.

The owner (2026-11-03, on B4b's station-card and Columns help): "I see help text being written
which is confusing … You try to write text which covers all the details and possible exceptions,
but it ends up being overcomplicated and gets in the way of understanding. Keep it concise, clear,
mention just the main points, gloss over the detail. The user can experiment with it to discover
how it works, and we can link them to a full docs page which documents everything. The info text
should just orientate the user." On the rewrite below: "that's much better", adding that tapping a
card's heading and Whole ticket cards "may not be obvious and so may be worth a mention" — so a
point people would not find by trying stays in, briefly.

The approved example, for length and tone. The station card's help:

- EN: "Each card is an order from a table or the counter. Tap a dish to move it on a step, or the
  card's heading to move the whole card to the next column. On a Whole ticket card, the dishes move
  together. A dashed card is held: it hasn't been sent to cook yet. Cards turn amber, then red, the
  longer they wait." Then the guide link.
- ES: «Cada tarjeta es un pedido de una mesa o del mostrador. Toca un plato para avanzarlo un paso,
  o la cabecera de la tarjeta para pasar toda la tarjeta a la siguiente columna. En una tarjeta de
  Toda la comanda, los platos avanzan juntos. Una tarjeta con borde discontinuo está en espera: aún
  no se ha mandado a preparar. Las tarjetas pasan a ámbar y luego a rojo cuanto más esperan.» Then
  the guide link.

2026-11-13: the live string adds "Tap a Ready dish to put it back to Preparing." («Toca un plato Listo
para devolverlo a Preparando.») for R2 proposal 5.

The Columns badge: EN "Tap a heading to fold its column. Use Columns to choose which columns show,
and in what order." ES «Toca una cabecera para plegar su columna. Con Columnas eliges qué columnas
se ven y en qué orden.» What these leave out belongs in the guide: the Held heading inside Waiting
against the Held column, "Waiting for the pass", when the minutes start counting, the late-flag
settings, that some columns start hidden, and that each device keeps its own layout.

Write it from the code, never from memory (owner, 2026-11-03): find and read what the bubble
describes — the handler, the state it reads, the rule it applies — and say in one line what the
code does before writing the text. The watcher's first draft of the station card's heading tap,
written from memory ("move on whatever is holding it back"), was something the owner could not
follow; `#advanceHeading` in `apps/till/src/widgets/station-queue.ts` showed the plain answer: it
moves on the card's sent dishes at their least advanced stage (`headingStage` and `dishesAt` in
`apps/till/src/state/kitchen-cards.ts`), so a card with nothing held moves to the next column. A
fact taken out of a bubble goes into the guide section it links, in every guide language, if it is
not there already.

### A parent render must not restore a corrected request refusal

A child that clears a request's field refusal locally can receive the same object again when
its parent renders. Keep the refusal object's identity within the opening, so a repeated binding does
not undo the correction; a new request's refusal and a new opening must still show their errors.

A999, measured 2026-10-22 in real Chromium with Vitest 4.1.11: a concurrent 62-file till run
failed the corrected-guest move check (4,800 cases passed). Event traces then caught the field
refusal returning between Next and the move confirmation. An explicit parent `requestUpdate()`
reproduced the missing dish-assignment page in the unchanged behavioral assertion. The checks in
`apps/till/src/till-app-allergy.move.test.ts` and `apps/till/src/widgets/party-allergy-dialog.test.ts` cover that
refresh, a new refusal and a new opening; they do not audit other forms.

### Dialog footer controls must occupy the primitive's real slots

`wt-form-actions` offers `start` and `cancel` on the left, `secondary` beside the primary action,
and the unnamed primary slot. A control assigned another slot is not painted. The A585-7 Chromium LOOK
found hidden Cancel, Delete and Back controls even though direct `.click()` tests passed.
`packages/staffing/src/dashboard/shift-edit-dialog.test.ts` and `publish-dialog.test.ts` now check
their native buttons' rendered width; those tests cover the staffing dialogs, not other callers.

## Register a till dialog before deferring menu updates

Put `trackDialog()` on each till dialog. The app uses `dialogOpenUnder` before asking about
changed menu prices; an unregistered window does not defer that question. The Move to case in
`apps/till/src/till-app-drafts-menu.test.ts` covers this window. In the A773-1 experiment on
2026-10-18, removing its registration made that case show the price question while Move to
was open; restoring it kept the question deferred until after closing and the next poll.

## A screen does not draw its own form field

A `<select>`, a `<textarea>`, or an `<input>` that takes text or a file is drawn by a field
primitive (`wt-input`, `wt-textarea`, `wt-price-input`, `wt-number-stepper`, `wt-combobox`,
`wt-file-input`, `wt-master-key-input`); where none fits,
add to one or add one (owner, 2026-10-01, A178). Cost: a native `<select>`'s open list is drawn by
the browser and cannot take the approved look, and fields a screen drew itself did not follow
changes to the shared ones, so A178 moved the fields screens drew in the dashboard, setup, the till and
the module screens onto the primitives (#1012, #1015, #1016, #1017). Guard:
`scripts/native-form-fields.test.ts`, weaker than its name — it reads text, and only the literals
of non-test `.ts` files under `apps/` and `packages/`, so a field made with
`document.createElement`, from markup no single literal holds (built at run time, or read from a
file or a response), or with its tag name split across a `${…}` is invisible to it;
the field primitives' own files, and `wt-data-table`'s (its search box), are not read at all, so a
second field added inside one passes; and some files are allowed by name (the hidden username
input for the browser's password manager, in `packages/ui/src/autofill-username.ts`, the print agent's setup page, the
recovery page's password box, the restore clock page's master-key field, and the carry-on form on
the page a box serves while it waits for its peers), each
held to the number of LINES it draws a field on, so a field swapped for another, a hidden input
made visible, or a field added on a line that already has one passes. See design-system.md → Forms.

## Shared UI pieces land with their first users

Check the [shared UI catalogue](shared-pieces.md) before building a control. If you add a shared
piece, include the screen that uses it. Remove a piece from the unused list when you adopt or
delete it. The list is for pieces already present when the check landed.

`scripts/shared-ui-users.test.ts` reads literal registrations under the two shared UI packages'
`src/` directories. For elements it counts literal opening tags and `document.createElement`
calls outside the defining package. It checks that the listed helpers still export their
class or function from the recorded source file. It counts value references to their named
imports from `@waitron/ui` or their source paths. `popupPlacement` uses its source path. It skips tests, test
support and the workbench, and checks the named internal users of `wt-unsaved-changes` and
`wt-qr-scanner` separately. It is weaker than its name. Computed registrations, tags assembled
at runtime, namespace imports and re-exports through other packages are outside the scan. The
check sees source references even when a screen never renders them. It checks files in this
repository, so consumers of the published package live outside its reach. Review checks that
the catalogue describes each piece and points to an example or its source.

## Anchored pop-up placement

Use `wt-row-actions` for an anchored menu. When a different control needs an anchored pop-up,
use `popupPlacement` for its coordinates. Use `watchPopupAnchor` to update an open pop-up when
its trigger moves on scroll and close it when the trigger leaves view. Stop watching when the
pop-up closes or the control leaves the page. `scripts/anchored-popup-placement.test.ts` rejects
`placePopover` imports and pins direct `top`, `left`, `insetBlockStart` and
`insetInlineStart` assignments to the inline styles of `popup`, `popover`, `menu` or `panel`.
It scans TypeScript product files mentioning a popover, the dashboard shell and files with a named
coordinate allowance.
It misses other receiver names, computed and indirect writes, and coordinates set through
`setProperty`, CSS or markup. Remove an entry as its surface moves to the shared placement.

## The user guides

The user guides are Markdown files in `apps/server/src/guide/<language>/<page>.md`, in English (`en`), Spanish (`es`),
Catalan (`ca`), Valencian (`ca-ES-valencia`) and Galician (`gl`). The box renders them at `GET /help/<language>/<page>`
(`apps/server/src/guide-pages.ts`). A change to a screen updates its guide in every guide language.

### Why they are not under `docs/`

The approved design ([2026-10-18-a582-help-mode-design.md](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-18-a582-help-mode-design.md), §4 and §8) put
the guides in docs/guide/. They live under `apps/server/src/` instead, because three pieces of
machinery treat any path under `docs/` as documentation that nothing builds:

- `.dockerignore:17` leaves `docs` out of the image's build context, so the build stage's
  `COPY . .` (`deploy/Dockerfile:25`) would never see a guide.
- `isInertPath` in `scripts/changed-scope.mjs` treats every `docs/` path as inert, so a
  guide-only change would run no CI code job. Measured 2026-10-18 on this branch with
  `scopeForPaths` from `scripts/changed-packages.mjs` and a workspace of `@waitron/server` and
  `@waitron/dashboard`: the path docs/guide/en/products.md gave `kind: "documentation"` with no
  packages, and `apps/server/src/guide/en/products.md` gave `kind: "packages"` with
  `@waitron/server`.
- The root `CLAUDE.md` (§6, Workflow) exempts a `docs/`-only change outside `docs/design/` from the
  pull-request ceremony, so a guide shipped in the image could be pushed straight to `main` with nothing run.

Under `apps/server/src/` the guides are the server's own files. On pull requests, [focused guide checks](ci-and-gates.md#scoped-tests-and-full-verification)
cover guide Markdown unless other files already select the server suite. The October measurement above describes the default classifier
without the pull request option. Prettier formats the guides (`.prettierignore` names `docs/`, not `apps/`), and they reach the
image the way `src/assets/` does: `apps/server/scripts/copy-migrations.mjs:25` copies `src/guide` to
`dist/guide`, `deploy/Dockerfile:196` copies that to `/app/guide/`, and `guideRoot()`
(`apps/server/src/guide-catalogue.ts:8-10`) finds the folder with
`new URL("./guide/", import.meta.url)`. The image smoke test fetches `/help/es/products` from a
blank box and looks for the Spanish page's `id="variants"` and `<html lang="es">` (the step "The
image serves the Spanish Products guide" in `.github/workflows/image-smoke.yml`).

### What the renderer accepts, and what it refuses

`renderGuide` (`apps/server/src/guide-markdown.ts`) is our own renderer and adds no dependency. It
renders a page on every request, with no cache, so the dev server shows an edit on reload. The
guides use this subset:

- one level-1 heading, first, which is the page's title;
- level-2 headings, each ending `{#id}`, where the id is a lower-case letter followed by lower-case
  letters, digits and hyphens, is not repeated on the page and does not end `-heading`;
- paragraphs and one level of bullets (`- `) or numbered steps (`1. `), with two spaces
  before a continuation line. The browser numbers the steps from one in source order;
- `**bold**`, `_emphasis_`, `` `code` ``, and links to another guide, written
  `[text](modifiers.md)` or `[text](modifiers.md#lists)`.

The characters `<`, `>`, `&` and the quotes are escaped wherever they appear, so a placeholder such
as `**<department> receipt logo**` reads as text. The renderer also refuses the shapes it checks
for, each a `fail(…)` or `failAt(…)` call in that file, throwing an error that names the line.
Measured 2026-10-19 by calling `renderGuide` from `node`: a table row starting with `|`,
`### Sub`, a link to `https://example.com` and an unclosed `**` were each refused with their line
number; `<b>hi</b>` rendered as `&lt;b&gt;hi&lt;/b&gt;`; and `[m](modifiers.md#lists)` rendered as
`<a href="modifiers#lists">m</a>`. A link is written relative, so it stays in the reader's
language.

`apps/server/src/guide-content.test.ts` renders every page, so a guide edit that uses a refused
shape fails `apps/server`'s tests in CI. The renderer lets other shapes through. In the same
measurement, a table written without a leading `|` was joined into one paragraph, and `~~strike~~`
and `<img src=x>` were shown as written, so no test catches those: someone has to read the page. If a refused shape reached a box anyway, the route answers its own 500 page and logs `guide.render_failed`, without
the guide's words.

### Section ids and twins

The renderer turns each level-2 section into `<section id="<id>">`, so `/help/es/products#variants`
and `/help/en/products#variants` open the same section, and the page draws the section a link opened
(`:target`) on `--wt-color-highlight` with a `--wt-color-primary` bar at its start edge.
`apps/server/src/guide-content.test.ts` checks that every page renders in English, that every link
names a page and a section that page has, that each translation has the English page's section ids in
the same order, and that no other file sits in the guide folders. It is weaker than its name: it never
checks that a guide says what its screen does, nor that a twin says what the English page says,
nor that either was updated with the screen.

A page with a missing translation is shown in English, under one line saying so
(`missingTwin` in `GUIDE_FRAME_WORDS` in `apps/server/src/i18n/guide-pages.ts`; the "serves the English page with one line saying so" case in
`apps/server/src/guide-pages.test.ts`). A page
in the list with no English file is a broken build: the route answers its 500 page and logs
`guide.page_missing`. A read that fails for any reason other than a missing file gets the same 500
page and logs `guide.read_failed` with the language of the file it tried, the page and the error's
code (the "cannot be read" cases in `guide-pages.test.ts` put a directory where the file should be).

### Which addresses answer

The route compares both parts of the address with fixed lists, `GUIDE_LANGUAGES` and `GUIDE_PAGES`
(`apps/server/src/guide-catalogue.ts`), exactly and case-sensitively, and reads the file named by the
list's own string, never the request's (`mountGuidePages`'s `/help/:lang/:page` route). That
matters because Hono hands the route a decoded parameter: measured 2026-10-18 on Hono 4.13.13
with a throwaway script holding only `app.get("/help/:lang/:page", …)`,
`/help/en/..%2F..%2Fetc%2Fpasswd` reached the handler as `page: "../../etc/passwd"`. Anything else under `/help`, including `/help`, `/help/en` and a
trailing slash, answers the guide's own 404 page: from the `/help/:lang/:page` route when its two
parts are not on the lists, and from `mountGuidePages`'s `/help/*` catch-all for every other address. An
address whose first part after `/help/` is exactly a language in `GUIDE_LANGUAGES` gets the 404
page in that language, so `/help/es`, `/help/es/x/y` and `/help/es/products/` answer in Spanish;
every other address gets it in English.
Without that catch-all those addresses would fall through to whatever is mounted later: a setup box
with no built setup app answers every other GET with its 200 placeholder
(`mountSetup` in `apps/server/src/setup-api.ts`).

### The page's look, its token copies and its theme

`renderBoxPage` draws a centred card with one inline Waitron logo in its header. The card is at most
720 px wide. At 480 px and below, the outer space and card padding shrink and the corners use the
medium radius. `renderLogoBoxPage` uses the same shell and maps a sign-in locale to `en` or `es`.

Each answer is one self-contained HTML page with no external file, sent with
`Cache-Control: no-cache`. The page loads no file, so `GUIDE_PAGE_TOKENS` (in `html-page-tokens.ts`) declares its own copies
of the `--wt-*` tokens it reads, each colour as `light-dark(<light>, <dark>)`, and every rule reads
`var(--wt-…)`. Copies holding rem lengths match the shared defaults; the page renderer converts each rem to px at the 16px root
(`fixedFontValue` in `apps/server/src/html-page-tokens.ts`) so standalone pages keep their sizes.
Guard: `scripts/guide-page-tokens.test.ts`, weaker than its name: it
reads `packages/ui-core/src/tokens/colors.css` and `structure.css` as text, finds a declaration by
its exact name only in the default light block, the `prefers-color-scheme: dark` block, the
`[data-theme="light"]` and `[data-theme="dark"]` blocks a chosen theme uses, and the structure file,
and never renders the page. The "declares every token it reads" case in
`apps/server/src/guide-pages.test.ts` checks that each `var(--wt-…)` the page reads is one it
declares.

The head declares support for both colour schemes. The page follows the theme the person chose in
the apps. A one-line script in its head reads
`localStorage` under `waitron-theme` (`GUIDE_THEME_KEY`, which `scripts/guide-page-tokens.test.ts`
holds equal to `THEME_STORAGE_KEY` in `packages/ui/src/theme-choice.ts`) and sets `data-theme` on
`<html>` only for `light` or `dark`; anything else leaves the device's own setting. Every answer
carries this Content-Security-Policy, which lets that one script run by its hash and nothing load:

`default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-<hash>'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`

`frame-ancestors 'self'` lets a page on the box's own origin show a guide in a frame, and nobody
else. The "sends no-cache and a policy that allows only the page's own script" case in
`guide-pages.test.ts` hashes the page's script and compares the whole header.

`BOX_FORM_STYLE` (in `guide-pages.ts`) draws the server-drawn box forms in the dashboard's field
look, with each label above its field. The waiting, restricted and removed-spare pages use it for
Carry on, Download and Start again. The carry-on flow's answer pages in `carry-on.ts` use the card
without the form styles. The restricted and removed-spare answers carry a Content-Security-Policy.
The waiting page and the carry-on answers omit that header.

The page's own words (the "Waitron guide" trail, each guide's short name, the missing-twin line, the
404 and 500 pages) are in `GUIDE_FRAME_WORDS` in `apps/server/src/i18n/guide-pages.ts`.

### Which boots serve it

`mountGuidePages` is called in `bootServer` (`apps/server/src/boot.ts:1156`), beside
`mountDiscovery` and before the first branch on the box's mode, so setup mode, the adoption-pending
boot and every trading boot (primary, read-only mirror, fenced) serve it, ahead of the built apps'
catch-alls. The cases that fetch a guide are in `apps/server/src/boot.test.ts` (a setup box, a
trading box, and a trading box whose till catch-all would otherwise answer) and
`apps/server/src/boot.mirror.test.ts`. The waiting start also serves guides
(`apps/server/src/startup-wait.ts`, checked by `boot.start-check.test.ts`).
The failed-start recovery page
(`recoveryApp`, started from `apps/server/src/node-entry.ts`) and the plain-HTTP
landing listener (`apps/server/src/landing-app.ts`, certificate help and the `/legal/*` pages) leave guides out.

### How the dashboard links a guide

Use `guideHref(key)` from `apps/dashboard/src/help-guide.ts` to link to a guide from the dashboard.
Its `GUIDE_LINKS` list names the destination, and `guidePageHref` from
`packages/ui/src/guide-page-href.ts` builds the address. It uses `guideLanguage` in `packages/shared/src/guide-language.ts`
to match the locale to a guide folder, falling back to English. The VeriFactu and Venue Service dashboards, the SumUp pairing
dialog and the till have their own keyed lists. Setup and the image library pass the page and
section directly to the same helper.

Use the address in a visible guide link or give it to `wt-help-tooltip` as `guide-href`, with
the words for “Read more in the guide” as `guide-label`. The address is on the box's origin.
In development the dashboard's Vite server sends `/help` to the box
(`apps/dashboard/vite.config.ts`).

Guard `scripts/guide-links.test.ts` is weaker than its name. It renders the pages named in every
keyed list it imports and checks their named sections. The Setup and Media examples copy the
destinations and cannot catch a change to the screens themselves. It also searches non-test TypeScript under
`apps/*/src` and `packages/*/src` for contiguous `/help/` text outside the helper and the Server.
Paths built from parts and separate copies of the locale rule can pass. Screen tests check the
addresses of the direct Setup and Media links.

### How the till links a guide, and the sheet it opens in

Use `helpBadge(key, part, { guide })` from `apps/till/src/widgets/help-badge.ts` to add a link on
the till. It uses `apps/till/src/help-guide.ts` to choose the section in the till's language
and fills in `guide-href` and the words for “Read more in the guide”.

In a browser running on the box itself, Dashboard, Setup and handover open local guide links in the same sheet as the till.
Links to a guide inside the sheet replace the page in the frame so Back can still close the dialog underneath. The server marks
the entry pages for Dashboard, normal Setup and handover with `data-box-guides` when `requestProvenFromBox` recognises the loopback
connection. The separate remote staff site and the page that resumes an interrupted setup stay unmarked. When Dashboard or the Progress link on the main box opens the spare’s handover page,
the address carries `#box-guides` so the guide still opens in the sheet. Dashboard also uses the marker for links that would open a new tab.
It shows the phone code for the full outside address. For a local page it asks the signed-in
session for the first permitted IPv4 address, even when the box serving Dashboard has changed.
The marker grants no permissions.
On that Dashboard, browser printing, downloads and file selection also open the phone window.
Divert before preparing files or making a master key. The recovery pack code opens Backups
without starting a new pack. Replacement sign-in codes stay on screen to copy by hand.
On the box’s own screen, the problem report dialog omits Download because the draft belongs to that browser. Keep Waitron printer jobs on their normal path.
Without either marker each link keeps its usual target. See `apps/server/src/spa-api.test.ts` and `apps/dashboard/src/dashboard-app.help.test.ts`.

A till opens a guide in a sheet over the till,
because a till runs full screen and has no tab bar to come back by (the design,
[2026-10-18-a582-help-mode-design.md](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/specs/2026-10-18-a582-help-mode-design.md), §3.2). How:

- `wt-help-tooltip` dispatches `wt-guide-open` (`detail: { href }`, bubbling, composed and
  cancelable) when its link is clicked, stops the click there, and closes its box. If a listener
  cancels the event, the browser skips the link’s default action. Otherwise the link opens a new
  tab unless the page already cancelled the click in a browser running on the box itself
  (`packages/ui/src/components/wt-help-tooltip.ts`, `onGuideClick`).
- `till-shell` listens for it, cancels it, and sets the sheet's address
  (`apps/till/src/widgets/till-shell.ts`, `#onGuideOpen`). A badge outside `till-shell` reaches no
  sheet and opens a tab. The till wraps the shared sheet
  (`packages/ui/src/guide-sheet.ts`) in `till-guide-sheet` for dialog tracking and language changes.
  The shared sheet is a `wt-modal size="full"` holding the page in an
  `<iframe>`, headed by its `heading` property, or "Guide" when that is empty, with a Close button. The sheet draws that heading itself, above the
  frame, and names the modal with `aria-label`, so heading and frame fill the modal's body with
  nothing left to scroll: under the modal's own heading the frame overflowed the body by the
  heading's height, and a page opened at a section scrolled the body to the section and the heading
  out of view (`apps/till/src/widgets/guide-sheet.fragment.test.ts`). Close and Escape both close it, and focus goes
  back to what opened it: the badge, More's button, or the ⓘ.
- Focus inside the frame is in another document, which the till's own listeners never hear. So on
  every page the frame loads from the till's origin, the sheet listens for Escape, which closes it
  the way Close does, and for touches and keys, which it dispatches again from itself so the till
  counts them as activity and does not sign the reader out as idle. It stops listening when it
  closes. It cannot reach into a page from another origin, so there it does neither
  (`apps/till/src/widgets/guide-sheet.test.ts`).
- The page is served by the box on the till's own origin, and its policy allows same-origin framing
  (`frame-ancestors 'self'`, above). In development the till's Vite server sends `/help` to the
  server (`apps/till/vite.config.ts`, pinned by `scripts/dev-proxy-config.test.ts`).
- The page follows the till's theme by itself: both read `waitron-theme` from the same origin's
  `localStorage` (above).

## The declaration pages

The box serves the software's declaración responsable (A940) from `mountDeclarationPages`
(`apps/server/src/declaration-pages.ts`), at these addresses, which need no sign-in:

- `/legal/declaration`: the declaration as a page, in Spanish whatever the reader's language, with
  «Descargar PDF» and «Descargar texto» links under it that download the two files below as
  `waitron-<version>-declaration.pdf` and `.txt`. Under the links, «Versiones anteriores» links to
  each earlier version the venue has kept, in release order. A release candidate comes before its
  stable release. The running version and later ones are left out, and with none kept the
  heading is not shown. A failed read of the kept versions logs
  `declaration.kept_read_failed` and shows the page without them.
- `/legal/declaration.pdf` and `/legal/declaration.txt`: the two files as written.
- `/legal/declaration/<version>.txt`: an earlier version's kept text, as plain text named
  `waitron-<version>-declaration.txt`, served even when the running release's folder is missing or
  damaged. The route serves a kept version that passes `isReleaseVersion`, including a full
  prerelease version. Anything else answers "Page not found". A
  failed read logs `declaration.kept_read_failed` and answers "cannot be shown", 500.
- `/legal/about`: JSON `{ release: { version, releasedOn } | null, build }` (`LegalAbout`,
  `packages/shared/src/legal-about.ts`), where `build` is `applicationVersion(process.env)`, the
  value the main app sends as `x-waitron-build` (`apps/server/src/boot.ts:1341`, `:1369`).

Any other address under `/legal` answers a "Page not found" page.

### The folder

The files come from `/app/declaration/` in the image, found beside the bundle as the guides are
(`declarationRoot()`). An image built with `WAITRON_RELEASE_VERSION` renders it in the Dockerfile's
`declaration` stage; an image built without one has no folder at all. The folder
holds four files: `declaration.html` (exactly what slice 2's `renderDeclaration` writes),
`declaration.pdf`, `declaration.txt` and `release.json` (`{ "version": "1.0.0", "releasedOn":
"2026-12-03" }`, the date being the day the producer signed). It is read on every request; nothing
is cached. For a development copy, see `apps/server/src/testing/declaration-folder.ts`; its default
place, `apps/server/src/declaration/`, is in `.gitignore`. Delete it before running the server's
tests: the mount-site cases expect the "this build has none" page from that folder.

`readDeclarationFolder` gives one of three answers, never a partial one:

- **No folder** (`stat` answers `ENOENT`): "this build has no declaración responsable", 404, and
  `/legal/about` answers `release: null`.
- **Damaged**: the folder is not a readable directory, a file is missing or unreadable,
  `release.json` does not hold a valid release version and a real `YYYY-MM-DD` date, `declaration.html`
  does not have exactly one `<body>` line and one `</body>` line, or `declaration.txt` does not
  have exactly one line starting `1.c) ` (the renderer's version item) or that line does not end
  with `: ` and `release.json`'s version. Answers "cannot be shown", 500, and logs
  `declaration.folder_damaged` with the `file` at fault, and the error's `code` when the folder's
  `stat` or the file's read failed with one, on every request; `/legal/about` answers
  `release: null`.
- Otherwise, the release.

The no-folder, damaged and not-found pages follow the browser's `Accept-Language` (Spanish or
English), not a language chosen in the till or the dashboard, which the server cannot see. Their
words are in `apps/server/src/i18n/declaration-page.ts`.

### The page's look

The renderer's HTML has no style. So `/legal/declaration` takes the text between its `<body>` and
`</body>` lines and serves it in the guide pages' frame (`renderBoxPage` and `boxPageAnswer` in
`apps/server/src/guide-pages.ts`): the same tokens, theme script, `no-cache` and policy, including
`frame-ancestors 'self'`. The file itself is left as rendered. The "the page holds the legal text
whole" case in `apps/server/src/declaration-pages.test.ts` pins this against a folder written by
slice 2's real renderer.

### The kept versions

A box that accepts sales keeps the running release's text in the venue database as it starts
(`apps/server/src/keep-declaration.ts`), through the fiscal module's `declarations` seat; a box in
time-zone repair keeps nothing. The pages read the kept versions without a write-lock turn, so a
page anyone can open never queues behind sales for the lock, and its read leaves the change list as
it was.

### Which listeners serve them

These serve them:

- the main app, in every mode, from `bootServer` beside the guides (`apps/server/src/boot.ts:1412`),
  before the first branch on the box's mode and before the spare and read-only gates;
- the waiting start, while a box waits for its peer (`apps/server/src/waiting-start.ts:128`);
- the plain-HTTP listener, both its forms (`apps/server/src/landing-app.ts:29`);
- the recovery listener (`apps/server/src/recovery-listener.ts:128`);
- the Waitron Cloud staff entrance, which passes listed declaration, About and guide reads to the main app
  (`apps/server/src/cloud-remote.ts:226-233`).

Only the main app, the staff entrance that reaches it, and the plain-HTTP listener `bootServer`
starts beside it on a trading or time-zone repair start, list and serve the kept versions, and only
when the venue's fiscal module has a `declarations` seat. Trading starts here include mirror and
fenced ones: they list what their own database holds but keep nothing themselves. Elsewhere, in
setup, while adoption is pending, on a start restricted after a handover, and on the waiting start
and recovery listeners, the page has no list and every `/legal/declaration/<version>.txt` answers
"Page not found".

The plain-HTTP page, in both forms (`trust-page.ts`, `connection-bootstrap-page.ts`), links to
`/legal/declaration` at its foot, and the recovery page (`start-failure-page.ts`) in its header. Neither listener serves `/help/…`.

## A refusal reaches a field by what the error carries, not by one parameter name

**2026-10-20, A682:** customer-name writes no longer require default-language text. The account
below records the former translation refusal. DEAD-CODE-1 removed its unused UI mapping and
the mapping-only tests on 2026-11-14. Image writes
still use the strict translated-name validator. Current multilingual translation-save refusals
identify the item, language and field, as described in [products.md](products.md#the-translation-gap-report).

The product editor binds a refused save to an editor field. `product.invalid` carries the `field` it
is about, but `content.translation_required` — the refusal the editor's own translated inputs
produce — carries only the missing `language`, and one product save can have several translated
values checked (the product's customer name and one per variant saved Active). A variant sent inactive
is not checked for customer-name translations (`writeProductVariants`,
`packages/menu/src/variants.ts`), so the language alone
does not say which. What the save path can carry is pinned where it is thrown, in
`packages/menu/src/product-editor.test.ts` ("names the missing language, and nothing else" and
"refuses nutrition input without naming any field"): generic allergen and dietary refusals name
neither a field nor a language. The kind-specific `allergen.kinds_required` and
`allergen.invalid_kind` refusals are mapped explicitly to the Allergens and diet group in the editor's Details card by
`widgets/product-editor-dialog.ts`; they do not acquire a `field` parameter.

`productEditorTranslationField` (`apps/dashboard/src/widgets/product-editor.ts`) resolves the
language onto a value by reading the body that was submitted: every checked translated value missing
that language, which skips a variant submitted disabled, is a fault the save has to clear, so it
points at the first one and the next save reports whatever is still missing. Focus goes to the input
for the language the SERVER named rather than the first on screen, because that is the only input
whose emptiness refused the save; a variant has no input in the product form, so its problem goes to
its table row and focus to that row's actions trigger.

Cost: an earlier fix on `feat/product-editor-rework` bound `fieldErrors` to the editor but mapped
`params.field` only. Driving the real screen with an English default and a Spanish-only customer name
left the section folded, the message behind the modal and focus on Save. Regressions:
`apps/dashboard/src/screens/products-screen.test.ts`, "reports a refused translation beside the
input for the language the server named" and "marks the variant whose translation the save refused".

## Saved selections compare values

The modifiers review on 2026-09-13 reproduced a quantity-only held-order edit repricing an extra
from 1.00 to 9.00 when the request reordered JSON keys and modifier entries: the comparison was
reading how the request was written instead of what it said.

Since the extras-and-options order path (2026-09-20) that comparison lives in `updateHeldOrder`
(`apps/server/src/working-order-held-write.ts`). It rebuilds what the request's answers would freeze NOW,
each in the language the stored answer was frozen in (`editLineOptions`,
`apps/server/src/modifier-selection.ts`), and compares that with what the stored line holds, by
value. The helper this replaces, `sameModifierSelections`, no longer exists.

**Neither side's ORDER is part of the comparison either, and the reason is worth carrying.** Both
sides are built in the order the dish OFFERS its answers, which reads as a fixed thing and is not
one: it is a stored position in `product_modifiers.sort` and `extra_list_items.sort`, re-numbered
from the body of each save. `docs/developers/modifiers.md` lists what writes each. So a
line parked before one of those saves keeps the OLD order while the rebuilt side comes back in the
new one — and a comparison pairing the two up position by position reads that as a changed answer.
That is why the pairing is order-independent (`editLineOptions`, and for extras
`editLineExtras`, which replaced `matchExtraChildren` with menus plan D10). Measured on 2026-09-20
for BOTH comparators, through the column a product save writes: the options half and the extras
half each re-issued every line under a new id and re-priced the dish. Since plan D10 a changed
answer no longer re-prices anything (an answer carries no price), but an order-dependent pairing
would still remove a kept extra and price it again as a new pick.

**A stored extras child records the list it came off (`working_order_lines.extra_list_id`), and a
pick pairs with it only on the same list, product and quantity.** A pick moved between two lists
offering the same product, or two picks exchanging counts between them, pairs with nothing and is a
new pick, priced now; an unchanged pick keeps its child at its own list's stored price.
`docs/developers/modifiers.md` has the detail.

In `apps/server/src/working-order.test.ts`, "keeps extras rows and customisation on
a quantity-only edit" raises the offer's price and the extra list item's price, republishes the
menus, and asserts the parent and its child keep their ids and locked prices. In
`apps/server/src/working-order-held-write.test.ts`, "keeps the line's id and locked price when
two options lists change places" and "keeps each extras child on its own row when two extras lists
change places" do the same across a reorder; "keeps an extra's list and stored price on a quantity-only
edit when two lists offer it" pins the list pairing; "prices a pick now when it moves to another list
offering the same product: it is a new pick" and "prices both picks now when two lists offering the
same product exchange their counts: each is a new pick" pin its refusals, by the BILL rather than by
an id — two picks exchanged
between a 1.00 list and a 3.00 one cost 5.00, not the 7.00 a crossed pairing charges.

Cost: a comparison that cannot see which LIST a stored row came from bills a moved pick at the
other list's price.

## A replay reports the original transaction facts; side effects are gated separately

Cash change was returned as zero on a retry because the receipt reader treated displaying change as
dispensing it. Persist the tendered cash and reconstruct the same ticket; keep drawer opening on the
fresh settlement path. Regression: `apps/server/src/till-api.receipt.test.ts`, “replays and reprints
the original cash handed over and change”.

A hand-keyed card opens the drawer too, for its slip (B30), on the same fresh path only. Its replay
cases, the “a replay opens nothing more” sale and collect cases in
`apps/server/src/till-api.fiscal-sale-paths.test.ts` and the “once only on a resend” case in
`apps/server/src/bill-payments-api.test.ts`, each failed when the drawer was also opened on a replay
(2026-10-01).

## A device opens the drawer when its profile allows it; a handheld does what a till does

The owner, 2026-10-01: _"A handheld should be able to do pretty much anything a till can do, it just
depends on the permissions of the person using the handheld."_ A handheld places, collects and
cancels like a till; the operator's permissions decide. Placing checks no permission, only a
signed-in operator; cancelling a bill (**Close without paying**) needs `sale.void` when it has no
receipt or the cancel files a cancellation of the receipt (no payment, no
customer named, no corrective or replacement; CANCEL-UNSERVED, 2026-11-26) and `sale.rectify` (C126) when it files
a corrective, neither of which staff hold, from the operator or from someone
holding it who enters their PIN, as unpaid departures and bill refunds accept (B33);
collecting, like every route that takes
a payment, and Reopen bill need `payment.take` (C128; Reopen bill, A1887, owner 2026-12-06), which
every built-in role holds by default. Closing a bill with nothing left to pay takes no
money, so on a till whose profile allows `take-orders` it needs neither `payment.take` nor a payment
action (A2369, 2026-12-24; a reopened bill too, 2026-12-27); a till without `take-orders` still needs both. Reopening in place (`POST /api/working-orders/:id/reopen`) a
bill whose receipt is from an earlier trading day also needs `sale.rectify`, the operator's or an
approver's by PIN (O9, owner, 2026-12-08; tested in `apps/server/src/bill-reopen-api.test.ts`).
At Finish table, removing a dish reopens its bill through `reopenBill`. For a bill closed
today, you need `payment.take`. For an earlier trading day, you need `sale.rectify` instead.
In either case, someone who holds the missing permissions can approve with a PIN.
See `apps/server/src/take-payment-permission.test.ts` and the manager and mixed-day cases in
`apps/server/src/finish-party-service.test.ts`. Guard:
`apps/server/src/take-payment-permission.test.ts`, weaker than its name — it covers only the
routes it names, so another payment route that does not ask for the permission is seen by nothing;
and since the test venue's roles all hold the permission, it makes the refusal by wrapping
`authorize`, so it tests no role lacking it.

Since A238 (owner, 2026-10-03; [2026-10-03-till-is-a-device-design.md](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/specs/2026-10-03-till-is-a-device-design.md) §2
and §4), whether a device may take cash and open the drawer is set on its device profile, never on the
device, by its form factor, or per till. The per-till "Opens the cash drawer" switch of 2026-10-02
(B29) is gone with the `tills` table; a till that must not open a drawer it shares with another
till gets a profile of its own. WHICH drawer a device opens is its own drawer choice
(`devices.cash_drawer_printer_id`), else its profile's default from the profile's cash drawer list
(the `cash_drawer` role `readPrinterRoles` returns, `packages/layouts/src/device-equipment.ts`),
and not by following its receipt printer, so choosing another receipt printer leaves the drawer where it
was (W100).

- **Opening the drawer by itself.** A cash sale, a hand-keyed card's slip, a collect, a bill payment
  at a till and a bill refund using the assigned drawer each open a drawer only through `drawerPrinter`
  (`apps/server/src/receipt-print.ts`), which takes the `cash_drawer` role's printer from a
  `printerLookup` (an immediate sale, and a bill payment that settles its bill, share it with their
  receipt; other paths build their own) and returns it
  only when that printer is active and has a drawer and the device's profile allows
  `open-cash-drawer` ("Open cash drawer" in the profile editor; `profileAllows`,
  `packages/layouts/src/device-profile.ts`). A handheld whose profile has it opens the drawer like a
  till; a till whose profile lacks it opens none, and so does a kitchen display, whatever its
  stored list names.
- **Cash held in a waiter's float.** Taking cash on a device with an open float credits the
  signed-in waiter and skips the drawer entry and opening, including on a till; cash taken on the
  Dashboard goes in the drawer named there. The till that refunds the payment
  records the cash out of its assigned drawer or the one you choose in **Cash from** and leaves
  the waiter's float balance as it was.
- **The Open drawer button** (`POST /api/drawer/open`, `apps/server/src/till-drawer-and-reopen-routes.ts`) needs a
  signed-in session, and a session always belongs to a device. Deleting a device ends its
  sessions, so they answer `session.required`; a session left open on a device turned off outside
  Delete answers `device.unauthorized` (`requireSession`,
  `apps/server/src/till-session.ts`). A profile without
  `open-cash-drawer` is refused `device.forbidden_action` (`assertDeviceCapability`,
  `apps/server/src/device-session.ts`). Inside the transaction, `assertStillSignedIn` checks the
  session again. The device's drawer must resolve, through
  `resolveDrawerPrinter`, to an active printer (`drawer.no_printer`) that has a drawer
  (`drawer.not_attached`). The till shows the button only where the device equipment answer's
  `opensDrawer` is true (`deviceOpensDrawer`: the same `drawerPrinter` check, the profile's
  permission included), so a handheld with the permission but no drawer printer is offered none.
- **Taking cash.** A cash bill payment
  (`POST /api/working-orders/:id/payments`, `apps/server/src/bill-payments-api.ts`) from a device
  whose profile lacks `take-cash` ("Takes cash") is refused `device.cash_not_allowed`
  (`assertTakesCash`, `apps/server/src/device-session.ts`), and the till app offers no cash choice
  there. A bill refund is checked by how its payment was taken (`refundTender`,
  `apps/server/src/bill-refunds.ts`): a cash one the same way. A refund recorded outside
  Waitron (`outside: true`), of any payment, skips this check.

Regressions: the drawer cases in `apps/server/src/receipt-print.test.ts` (among them "every device
whose profile allows the drawer opens its chosen drawer" and "the drawer follows the device's
drawer choice, not its receipt printer"),
`apps/server/src/till-api.receipt.test.ts` ("opens a handheld's drawer on a cash sale when its
profile allows the drawer"), `apps/server/src/till-api.fiscal-sale-paths.test.ts` and
`apps/server/src/bill-payments-api.test.ts`; and the `device.cash_not_allowed` cases in
`till-api.fiscal-sale-paths.test.ts` and `bill-payments-api.test.ts`, and the
cash refund case in `till-api.profile-actions.test.ts`; the `opensDrawer` cases in
`apps/server/src/device-equipment-api.test.ts` ("whether the device opens a drawer"); and the
no-drawer cases in `apps/till/src/till-app-sale-documents.test.ts`, `till-app-handheld-pay-document-choice.test.ts` and
`till-app.notices.test.ts`, the last with the cases where a poll grants or withdraws the
button. Weaker than the rule: each holds only the routes it names, so a new route that queues a `drawer` job
without `drawerPrinter`, or takes cash without `assertTakesCash`, is seen by nothing.

On the Dashboard, recording a booking payment received today in a named drawer queues an
opening without a device. Earlier payments and Outside Waitron queue none
(`apps/server/src/booking-drawer.ts`). Cash the Dashboard takes for a reopened bill goes in the
drawer the person names and queues one opening for each payment, recorded against the bill's receipt
with no device (`openNamedDrawer` in the same file); where a till uses a drawer, a request that names
none of those drawers is refused, and where none does, nothing is queued.
`GET /management-api/orders/:id/money` then gives that payment the drawer's name and what became of the
opening, and cash taken at a till the name only (`paymentDrawers`,
`apps/server/src/refund-drawers.ts`). See the cash cases in
`apps/server/src/order-money-api.reopen.test.ts`. For a cash refund,
`readRefundDrawers` in `apps/server/src/drawer-close-reminders.ts` lists drawers assigned to
tills whose profiles allow opening them. Recording the refund against one of those drawers
queues one opening even when several payments cover the refund. **Outside Waitron** leaves the
drawer count alone and queues no opening. So does cash when no till uses a drawer, or when none of
it entered a drawer or a waiter’s float. See the dashboard cases in
`apps/server/src/bill-refunds.card.test.ts`.

The dashboard's "Test open drawer" calibration,
`POST /management-api/printers/:id/test-drawer` (`apps/server/src/print-printers-routes.ts`), opens any
active printer's drawer with `hardware.manage` (A2780, section 6). The audit row names the
printer and the person who opened the drawer. It has no device.

Printing never opens the cash drawer. A cash payment taken for a drawer, or a card hand-keyed on a machine Waitron does
not talk to (its slip is kept in the drawer, owner 2026-10-01), enqueues a separate audited `drawer`
job; receipt jobs are `document` jobs and contain no drawer command. Drawer jobs cannot be manually
resent. The receipt review reproduced a resent cash receipt opening the drawer without a new audit
row. Pointer: #324.

**Two more guards, each as narrow as the rest.** The calibration case in
`apps/server/src/print-api.test.ts` and the drawer resend refusal in
`packages/printing/src/outbox.test.ts` — each holds only the routes or functions it names.

## A device's profile and the signed-in person must both allow what the device does

Since W97 (spec [2026-10-04-devices-menus-and-service-zones-design.md](https://github.com/clintongormley/waitron/blob/f2e5e9fb5976f4c5f63cf1143b9befa22fe2cd12/docs/superpowers/specs/2026-10-04-devices-menus-and-service-zones-design.md)) a
device profile decides where its devices serve, who may sign in on them and what they may do, and
the server checks each at the route, never trusting the till's copy:

- **Actions are checked at the route, beside the person's permission.** A till route that orders,
  takes a payment, prepares, hands over, prints or opens the drawer checks the profile's action
  (`assertProfileAction` or `assertDeviceCapability`, `apps/server/src/device-session.ts`) as well
  as any permission it already asked of the person, except the actionless rows whose reasons are
  recorded in the inventory below. Showing or hiding a screen (`show-*`) decides only what the
  till draws; a hidden screen's route is still refused by its action. Which route
  needs which action, and the case that fails without each check, is the data in
  `apps/server/src/till-api.profile-actions.test.ts`; the zone each route acts in is the map at the
  top of `apps/server/src/till-api.profile-zones.test.ts`. A new till route adds an inventory
  row, a zone-map row and a refusing case. The inventory walks the till, device and schedule
  mounts, including their optional routes, and rejects missing/stale classifications. It sends
  a full-action session without device proof to rows declaring device-cookie or matching-request
  proof, and
  also sends another device's cookie where the row requires a matching session. This checks
  those refusals, not every action label, successful path or zone rule. It ignores `ALL`
  registrations and does not walk other APIs, including theme, node, box and backup routes.
  The independent zone map remains a comment.
- **A kitchen display's preparation and movement use device authority.** A `kds` profile is a shared display
  with nobody signed in. `profileAllows` (`packages/layouts/src/device-profile.ts`)
  allows only `prepare-orders`, `take-orders` and `hand-over-orders`, and a till route that needs
  a session answers `session.required`: the shared till session check refuses any session on a
  kitchen display, based on its current profile type. Payment and the drawer always need a named
  person. Its pass screen's bill
  and group Ready routes (`apps/server/src/device-levers.ts`) serve only a kitchen display, check
  `prepare-orders`, the `run-the-pass` screen flag and the order's zone against its pass screen. The former device Fire and Away
  routes are retired. Waiter group Fire uses the signed-in person's session.
  Its station screen's Move to station goes through
  `POST /api/device/working-orders/:id/lines/move-station` (`apps/server/src/device-api.ts`), which
  serves only a kitchen display, checks `take-orders`, refuses a dish at a station its station
  screen does not work (`device.forbidden_station`), and records the device alone, with no
  person, in `ticket_item_moves`; the till's move route records its session's device and
  person there too. A new venue's default kitchen display profile holds
  `take-orders` and `hand-over-orders` beside `prepare-orders` (`DEFAULT_PROFILE_CAPABILITIES`).
  Its station close/open controls use the device routes and require a manager's PIN with
  `venue.configure`; they also check the device's `prepare-orders` action and that its
  station screen shows that station now (`assertScreenShowsStation`,
  `apps/server/src/station-today-api.ts`).
  A till's station close/open writes require a session and matching device proof, plus either that
  permission or a manager's PIN override. The PIN checks share the till's wrong-PIN limit.
  Cases in `apps/server/src/till-api.station-today.test.ts`.
- **Where a profile serves.** The wide Dashboard list names the department before the zones.
  A till profile that takes orders has one department, a set of that
  department's zones or all of them (`allowedZoneIds: null`, read as the department's zones still
  switched on), and a starting zone. A new order with no zone named starts in the starting zone,
  or, when that zone is switched off or has left the department, in the first of the profile's
  usable zones by name. With none it is refused `device_profile.no_service_zone`
  (`readProfileZones`, `packages/venue-service/src/profile-access.ts`). A zone outside the profile
  is refused `service_zone.not_allowed`, and lists show only the profile's zones and their orders.
  A profile with no department row keeps the venue's counter-default zone.
  Public hierarchy Delete refuses removal of its last usable zone and replaces a removed starting
  zone with a permitted survivor. The reader fallback above still handles moved or invalid stored
  scope; it does not offer Enable for a deleted zone.
- **A profile owns one kitchen screen, inherited by every device using it.** Any form factor may
  choose Station, Pass or Pass display, or leave it unconfigured. Station and zone bounds and the
  Pass display policy belong to the profile (`setProfileKitchenScreens`,
  `packages/venue-service/src/kitchen-screens.ts`); Devices and pairing choose only the profile.
  An explicit empty bound stays empty. Pass display contributes no Fire coverage. The live Columns
  dialog keeps local layout choices and takes the other-stations policy from the profile.
  Profile bounds and coverage are checked in `packages/venue-service/src/kitchen-screens.test.ts`;
  device route admission is checked in `apps/server/src/device-api.test.ts` and
  `device-api.pass.test.ts`.
- **Who may sign in.** `GET /api/staff` with a device lists only the people its profile admits
  (`listStaffAdmittedTo`, `@waitron/identity`); a list of colleagues that is not a sign-in list,
  such as the schedule's, asks with `everyone=true`; a kitchen display's sign-in list is empty
  (`apps/server/src/till-session-routes.ts`). A kitchen display profile holds no job roles, and
  the sign-in refuses a kitchen display `device.forbidden_action` (`action: "sign_in"`) before
  its PIN is checked. A switch to another approved profile checks
  the person's admission again; that switch, and a manager moving the device onto another profile
  (Devices → edit), end the sessions the new profile does not admit. Reassignment into or out
  of a kitchen display profile ends every session on the device (`endSessionsNotAdmitted`,
  `apps/server/src/device.ts`). A reloaded till asks `GET /api/session`, which checks admission
  again (`canUseDeviceProfile`) and refuses a person the profile no longer admits as
  `session.required`; changing a profile's **Who can sign in** ends no session by itself.

## A successful write followed by a failed refresh is a load failure, not a failed save

Close the editor after the write succeeds, then refresh the list separately; retaining a create form
with a save error invites a duplicate submission. The Departments and zones screen's regression resolves creation,
rejects the following load and checks the closed modal plus load error
(`packages/venue-service/src/dashboard/venue-departments-shell.actions.test.ts`, “a successful
write with failed refresh closes the dialog and reports a load failure”).

**The dashboard shell and its sessions**

## Automatic dashboard reads are passive session activity

Use the shared query controller or the request primitive's `passive` option for event refreshes and
timers. A normal GET touches the management session, so polling it would keep an unattended
dashboard signed in. Observer callbacks assign snapshots; they do not rerun loaders that reset
drafts. A screen may rerun the unfinished part of its most recent load from the query controller's
`recovered` callback, and only if that load did not complete; the same callback is where a screen
can clear a read error once the failed reads recover — on a screen that shares the field with
actions, only a read's message ([dashboard-live-updates.md](dashboard-live-updates.md)).

## A one-off reload beside a live subscription keeps the newer snapshot

A413's Add another device read could finish after the live join feed delivered a newer ask and
replace it with its older result. The explicit read also skipped the replacement check that closes
Pair when the same device asks again. Both paths now call `#applyJoins`; an explicit read records
the snapshot version before it starts and applies its result only while that version is current.
A successful pairing advances the version too, so the older read cannot reinsert its settled ask.

On 2026-10-08, these real Chromium cases failed before the fix and passed afterward:
`pnpm --filter @waitron/dashboard exec vitest run src/screens/devices-screen.test.ts -t
'newer live join|replacement returned'`. The first holds the reopening read, delivers "Latest ask"
through `LiveData.refresh()`, then resolves the older read with an empty list. The second opens
Pair while the explicit read is pending, then returns the same id with a later `createdAt` and
checks that Pair closed without denying the replacement. Removing the version comparison failed
the first case; removing the shared replacement check failed the second. The tests cover the
Devices join list, not every screen's mixture of explicit and observed reads.

Added 2026-12-15 (A1799): Check card payments numbers its reads as they are sent
(`apps/dashboard/src/screens/check-list-read.ts`) and compares those numbers instead. A reload's
answer replaces a snapshot whose read was sent before the reload, even one delivered after the
reload began, and is dropped when the rows shown come from a read sent after it. Covered in
`apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts`.

## An unchanged saved draft keeps its displayed rows

When a passive read returns the same bill editor version, draft id and draft revision, update its
availability and source facts in place. New order selections refer to the displayed row objects;
rebuilding equal rows loses those selections. A newer revision still replaces the rows, and local
unsaved changes still follow the candidate-preservation rules.

On 2026-10-18, these cases exercised an unchanged read, changing availability, a newer save
from the same editor's other device, and a native Move to flow across a focus refresh:

```sh
pnpm --filter @waitron/till exec vitest run \
  src/state/draft-sync.test.ts src/till-app-drafts.test.ts \
  -t 'passive read returns|availability on the same|other device saves a newer|unchanged focus refresh'
```

Since A2079 (16 Dec 2026) the drafts case is in `src/till-app-drafts-bills.test.ts`.

Restoring row replacement failed the identity checks; omitting the in-place refresh failed availability;
retaining rows across a newer revision failed the replacement check. These cases cover this draft
sync path, not every screen's snapshot updates.

## Where to put a Dashboard API call

Put a call and its local types in the matching area under `apps/dashboard/src/api/`. Import
local types from their area files. `main.ts` creates the `DashboardApi` that screens receive as
`api`. The area classes extend one another and use the same request function. Keep calls that use the
background client, unprompted requests, the base URL or the locale cache beside that state in `client.ts`.

Most area response types mirror the server's JSON in a separate declaration. TypeScript cannot
compare those declarations with the server's answers. Product and modifier-list types come from
the shared declarations. See [the Dashboard browser import guard](../../scripts/dashboard-browser-purity.test.ts).

## Where to put a Till API call

Put the call and its local types in the matching area under `apps/till/src/api/`. Screens still
receive a `TillApi`, and each area uses its request function. Keep calls that read the client’s
person, service-zone, whole-bill, live-event or locale state beside that state in `client.ts`.

## A background API client does not make POST requests passive

The request primitive marks only GETs as passive. Automatic renewal of a pairing hold uses an
explicit authenticated route that resolves the session without touching its activity time. Cost:
renewing the Add print agent dialog through the route that opened the window moved session expiry
forward by ten minutes in the regression. Today's routes are in `apps/server/src/join-api.ts`:
taking a hold (`POST /management-api/pairing-mode/holds`) extends the session, and renewing one
(`POST /management-api/pairing-mode/holds/:holdId/renew`) leaves it unchanged and still refuses
expired sessions (`apps/server/src/join-api.db.test.ts`, “renews a hold without extending the
session, while taking a hold extends it” and “refuses renewal after the management session
expires, and the hold is not renewed”).

## Dashboard subscription names travel with their server sources

Core and contributed screens export `QUERY_DEPENDENCIES`; `scripts/live-subscriptions.test.ts`
checks those names against shipped resources. A rejected subscription closes the whole tab's
stream, so a misspelled name affects other screens too. Its first case catches unknown names among those declarations, not missing
SQL dependencies or disabled-module combinations. Cost: the live-updates run-it review found this
unguarded coupling.

The dependency list belongs in `live-queries.ts`. A585-7's review renamed an inline dependency to
an unknown name and the guard passed; moving the names into the menu made it refuse them. A second
case in the same file now refuses any non-empty inline `dependencies: [` in every JS or TS file not named
`*.test.*` (helpers in `testing/` folders included) under
`apps/dashboard/src`, `packages/dashboard-kit/src`, `packages/dashboard-modules/src` and every
`packages/*/src/dashboard`; an empty `[]` stays allowed, for a query that never refreshes on a
resource change. It is weaker than its name: it reads text, so a list built elsewhere and passed in
by variable escapes it, as does a quoted `"dependencies": [` key, while any unquoted
`dependencies: [` text is refused, in a comment or string as well as code, subscription or not.
The fix also registered the labour module's own change source. Its real subscription probe changed
from HTTP 400 to 200, with a shifts-only 200 control. The warning read follows the rota's live
observation once; a second independent observation had fetched the warnings twice per notice.

## Another module's view inside the Calendar is a `calendarViews` entry

A module adds a view to the Calendar (the page at `/opening-hours`) through
`calendarViews` on its `DashboardContribution` (`packages/dashboard-kit/src/contract.ts`), never by
venue-service importing it. The app hands the page only the views the person may read, each with
`canWrite` worked out from its `requiresPermission`, and refuses a repeated id or one of the page's
own view words (`CALENDAR_OWN_VIEW_IDS`). Its `CalendarViewHost` provides the shown `month`, the
`<key>/<value>` pairs after `view/<id>` in the address, `canWrite`, and `open(view, params, options)`. Pass `{ replace: true }` for a guarded address change that keeps the current browser history entry. The host accepts contributed views and the built-in `hours`, `season` and `special-day` destinations.
The optional `today` is the venue's business date once the opening-hours read settles, with the
browser's date as a fallback. The tab carries the shown month by default. Set `carryMonthOnTab: false`
when the view chooses its own starting date. A switch from a module view with no month in its
address uses the destination's default date or view. Those address pairs survive the app's own
address rewrites because `apps/dashboard/src/navigation.ts` names
`opening-hours` in `keepUnlisted`; a view never adds its address words to that file. A view whose
read builds on venue-service's `readCalendarMonthPlan` spreads `CALENDAR_MONTH_PLAN_READS`
(`packages/venue-service/src/dashboard/live-queries.ts`) into its live dependencies rather than
copying the tables.

## The dashboard banner is persistent identity chrome

Put it at the very top of the page at full width, with the menu and content underneath. Show the
venue's logo when one is set (Waitron's lockup while it cannot load), else the canonical Waitron
lockup, and then the deployment taxpayer's legal name on login and every authenticated screen.
Show the account menu at the trailing edge once a session exists. Its button shows the person's
initials, and the menu starts with their name and email when available. See
[Dashboard banner](design-system.md#dashboard-banner).

## An open page notices a box update from one response header

Every response from the main listener after `/health` carries `x-waitron-build`
(`BUILD_HEADER`, `@waitron/shared`), set by `buildHeaderMiddleware` (`apps/server/src/build-header.ts`) after the
handler runs, because a handler that returns its own `Response` does not keep a header set before
it. Two other apps never use the middleware, so they name no build: the
failed-start recovery page (`recoveryApp`, `apps/server/src/recovery-surface.ts`) and the plain-HTTP
landing listener (`buildLandingApp`, `apps/server/src/landing-app.ts`); both read, not tested.

The dashboard's and the till's fetch pass through `watchBuild` (`@waitron/diagnostics`): the first build a response
from the page's own origin names is the page's; the first different one sends
`BUILD_CHANGED_EVENT` once, from its own microtask, so a listener that throws does not fail the
request. A missing or empty header changes nothing. Another origin's build is ignored, and so is
an answer a redirect brought from another origin (`response.url`), because a till's router can
point at another server whose build says nothing about this page; by reasoning, not by a run,
comparing it would reload an idle till in a loop. The dashboard adds no request: its automatic
reads carry the header (read). On the till the router's 5 s probe of `/api/node` carries it, and
the till adds at most one `/api/node` check per page, when a new build is seen: before deciding, it waits
for the router's probe round in flight, or starts one, because the answer naming the new build may
be a reset box's setup page, which the router reads after the watcher has seen it. "At most one"
is read from the code (the event is sent once per page); a boot-suite case, where only a request
other than the probe saw the new build, shows the till starting that check.

The dashboard shows the update bar. The till decides only while the box serves it
(`#boxServesTill()` in `apps/till/src/till-box-connection.ts`): while the router finds no box accepting sales,
or the join or device-picker screen shows, it neither reloads nor shows the bar, and decides once
that ends. It then reloads by itself only when `#busyForReload()` in `till-app.ts` is false, and otherwise shows the
same bar. It counts as busy when
someone is signed in (`operatorName`), a sign-in is still loading (`loginPending`), the basket or
the table-free draft holds a line (`#store`, `#partylessDraft`), any draft is unsaved
(`leave.coordinator.isDirty()`), a department transfer's local copy waits to be dismissed
(`transferLocalCopies`), a payment, a collection or a receipt-language save is being sent
(`submitting`), an order is being held or placed, the receipt-language save each makes included
(`parking`, `placing`), a card attempt is running (`#cardAttemptsRunning`), a bill payment or refund kept its send for a resend that must
reuse its id — after no answer, or after a refusal that keeps the id (`#unansweredPayment`,
`#refunds.unanswered`), or a request is held by `holdingReload` in `till-box-connection.ts`: every request sent again until
answered (`resend`, around `resendUnanswered`, and the station screen's dish move and Collect, which it
announces with a `hold-reload` event), a whole bill payment or refund, a press of Refund in the receipt's Refund window, a step
or Check again (announced with the same event), and a sign-out's save of the draft. A signed-in person counts because a reload brings them back signed in only once the box confirms them (`apps/till/src/page-sign-in-restore.ts`), and drops the Pay, collect and found-document steps (`restoreDestination` in `apps/till/src/till-navigation.ts`), any open dialog, and the sale context held only in the page (`enterSignedIn` in `apps/till/src/till-startup.ts`). The bar's Reload
waits only for what the connection’s `requestsOut()` counts (`submitting`, `parking`, `placing`, a card
attempt, or a held request), then reloads once, unless the operator touches or types on the till,
or the box stops serving it, first; then the press is dropped and the bar stays to be pressed
again. A till taken off the page drops the press.

Guards: `packages/diagnostics/src/build-watch.test.ts`, `apps/server/src/build-header.test.ts`, the
build-header lines in `apps/server/src/boot.test.ts`, the "build updates" cases in
`apps/dashboard/src/dashboard-app.test.ts`, the "when the server reports another build" cases in
`apps/till/src/till-app-boot-and-counter.test.ts` and its "box update meets a box reset or a
refused device" cases, and the local-copy case among its "department transfers across operator
lifetimes" cases, and the box-update cases in `apps/till/src/till-app-bill-payments.test.ts`,
`apps/till/src/till-app-bill-refunds.test.ts`,
`apps/till/src/till-app-drafts.test.ts`, `apps/till/src/till-app-adjustments.test.ts`,
`apps/till/src/till-app-counter-move-station.test.ts`, `apps/till/src/till-app-parties-edits.test.ts`
and `apps/till/src/till-app-screens.test.ts` (a kitchen display's dish move), `apps/till/src/till-app-sale-documents.test.ts`
(a held order's receipt language) and `apps/till/src/till-app-refund.test.ts` (the receipt's Refund). No test
checks the wiring in either app's `main.ts`. It was run once instead, on 2026-10-11, on the demo
stack (`wa-wt demo`) in Playwright's Chromium, with a route that swapped the header's value for
another build: the header reached both pages through the Vite dev servers (`0.0.0`, not `null`);
the signed-in dashboard showed the bar 26 ms after the script faked the tab coming back into view
(it set `document.visibilityState` to `visible` and sent a synthetic `visibilitychange`), which
makes the dashboard send its session read (`/management-api/session/me`); after Reload it showed
none; a till on its lock screen with nobody signed
in loaded again 3711 ms after the swap began, first brought by `/api/node`; a signed-in till showed
the bar instead, had not reloaded 15 s later, and after Reload came back on the lock screen,
signed out (before A1982). The limits kept on purpose are in `docs/backlog/dashboard.md` → "Decisions and
deliberate limits".

## The dashboard and the till match the browser's `Accept-Language`

The public locale response carries a separate `loginDefault`, and `venueDefault` still describes the
venue. A signed-in person with no saved language gets `sessionDefault` from
`GET /management-api/session/me`: that request's own browser match, floored at the venue locale when
the browser asks for nothing Waitron ships. It is derived per request and never stored, and a saved
language still wins. Only the first 32 entries of the `Accept-Language` header are read. Account emails have no browser to ask, so a person with no saved language gets
the venue default there. Before till login, `GET /api/locales` uses the same browser match; after
logout the till returns to it. A till operator with no saved language, and an enrolled kitchen
display with no language picked on it, get that browser match too (owner, 2026-11-18: "when i open
a new device, it switches to spanish rather than using the language of my browser"; that the remark
covers these two cases is the watcher's and lane B's reading, kept by the watcher 2026-11-24, not asked).
A language picked on the till's sign-in screen carries through that sign-in for a person with no
saved language, without being saved to them; a saved language wins over it.
Returning to login after logout or session expiry uses the last browser match, or the venue default
until that match is available. Guard late locale responses so they cannot overwrite a newly
authenticated person's language or an explicit choice on sign-in
(`apps/dashboard/src/dashboard-app.test.ts`, `apps/till/src/till-app-screens.test.ts`).

## Dashboard login offers methods without revealing account enrolment

Offer passive browser passkey autofill on email entry, then open the password form after Continue
unless an opted-in local preference selects another method. A modal passkey prompt requires an
explicit action; navigation, refresh, logout and session expiry never open one. Do not query account
status or passkey enrolment to choose the public screen. Save the authenticated email and successful
method only with Remember selected, never in tab storage. **Change** in the account box clears the saved
shortcut and current attempt. Recovery uses one public entry for pending-account setup and
active-account reset, with the same acknowledgement for every address. Owner decision, built in
#317.

## A login's refusal never says whether the account exists

The owner's rule (2026-09-30): "reasons for login shouldn't expose the existence or non existence
of a user. so any failure should just report that the login failed." Every password and PIN
sign-in answers an unknown account, a suspended or pending one, one with no credential set, a wrong
password or PIN and a wrong authenticator or recovery code with ONE code, the same params and the
same status — `password.invalid` for a password login, `pin.invalid` for a PIN — each after the
same hashing work, and a screen shows it as one sentence for every cause
([the dashboard's](../../DESIGN.md#a-code-or-temporary-password-from-an-email)), "Wrong PIN" on the
till, where
the PIN is the only thing typed. A refused sign-in marks no field on any sign-in form; there a field is marked
only when its value is missing or malformed (owner, 2026-09-30, A153).
The same hashing work is not enough when attempts arrive together. `withAuthenticatedOperation`
(`apps/server/src/operation-authentication.ts`) queues attempts by person id, so a route that signs in
by email through it takes the id from `personIdForLoginEmail`
(`packages/identity/src/manager-login.ts`), which gives an address with no active account one id
for the life of the process, derived from the folded address under a key made once per process.
With a new random id per attempt, 8 attempts at once through the handover's preparation route took
about 75 ms for an unknown address against about 300 ms for a real one, with the same answers and
the same 8 hashes; with one id per address both took about 300 ms (2026-11-05, in-process, no
network). Guard: "attempts sent at once take turns alike" in
`apps/server/src/handover-preparation.test.ts`, weaker than the rule: that route only.
Passkey and Google sign-in keep their own codes: `passkey.verification_failed` for a passkey row that
still belongs to a person who is not active, a bad signature or a used-up challenge (`packages/identity/src/passkey.ts`),
`google.invalid` for a Google account linked to nobody or to a person who is not active
(`loginWithGoogle`, `packages/identity/src/google-oidc.ts`). **One exception, owner-approved
(2026-09-30, C101): a passkey Waitron holds no row for answers `passkey.not_registered`**, and the
dashboard asks the browser to forget it (`signalUnknownCredential`, `apps/dashboard/src/passkey-signals.ts`)
and says so. The answer says only whether that credential id has a row, and it is given before any
signature check, so the id plus a challenge, which anyone can fetch without signing in
(`POST /management-api/passkey/auth/options`), is enough to ask. A credential row has no status of
its own (`webauthn_credentials` in `packages/db/src/schema/identity/webauthn.ts`), so a row that
still belongs to a suspended person answers the generic refusal. Disabling a person (the Disable
action, `deactivatePerson`, or explicitly sending a suspended status to,
`updatePersonDetails`), an admin's login reset and a reactivation delete the person's passkeys
(`packages/identity/src/staff.ts`), so afterwards an old passkey answers `passkey.not_registered`
like one the person removed.
Guards: the unknown, wiped-install, login-reset, disabled and suspended-with-a-row cases in
`packages/identity/src/passkey.test.ts` (the wiped-install case runs the same lookup as the unknown
one, since the lookup never reads the user handle), the deletion cases in
`packages/identity/src/staff-lifecycle.test.ts`, and the unknown and suspended route cases in
`apps/server/src/management-api-passkey.test.ts`.
Identity's password and PIN refusals carry the real cause for the server log only:
`new AppError(code, {}, { reason })`, whose `reason` a route using `createErrorBoundary`
(`packages/server-kit/src/error-boundary.ts`) logs as `logReason` and never answers. The server's own password/PIN refusals use fixed private reasons for malformed input
and invalid credential-header JSON.
Passkey and Google refusals still carry no reason. Validation that does not depend
on the account (an empty required field, a malformed code) may still sit under its field; a
signed-in person re-checking their OWN password, PIN or code may be told which one was wrong.

From outside, the Dashboard’s first password step answers `codeRequired` even for an unknown
address or a wrong password. A valid temporary password for a person without an authenticator
app opens New password directly. Neither response signs the person in.

These answers are reachable only after a credential was proved and stay: `totp.required` (asking
for the authenticator code, after a right password), `google.second_factor_required` (after a valid
Google sign-in) and `authorization.not_permitted` (403 from handover preparation and activation, emergency switch, the waiting
box's carry-on (`apps/server/src/carry-on.ts`) and `GET /management-api/membership` when the password and code are right but the person lacks the
permission, from the box-join Check and approve routes
(`apps/server/src/box-join-api.ts`) when a signed-in person lacks `node.manage`, and from the refund, unpaid-departure, close-without-paying, cancel and late-send overrides (`authorize`,
`packages/identity/src/authorize.ts`) when the PIN is right but the
person lacks the permission). The adjustment approver answers `adjustment.approval_required` for a
right PIN that the approval does not admit (`apps/server/src/adjustments-apply.ts`). Guards: the one-answer cases in `packages/identity/src/manager-login.test.ts` and
`packages/identity/src/login.test.ts`, and route cases in `apps/server/src/management-api.test.ts`
(the dashboard sign-in),
`handover-activation.test.ts` (the spare's sign-in), `operation-authentication.test.ts` (the enrolled
authenticator), `till-api.sign-in.test.ts` (the till's sign-in) and `box-join-person-api.test.ts` (the Check route only). The membership read
(`management-api.membership.test.ts`), adjustment approver (`adjustments-api.test.ts`), refund
override and manual-refund confirmer (`bill-payments-api.test.ts`) also compare the 401
status, full JSON body and asynchronous scrypt count for unknown, suspended and wrong-secret credentials.
Those four route cases do not cover pending people or missing stored credentials. The waiting
box's carry-on (`waiting-start.test.ts`) tries a wrong password and an unknown email, so it rests
on identity's cases for a suspended or pending person. The unpaid-departure override
(`apps/server/src/unpaid-departure.ts`) and Close without paying's
(`apps/server/src/close-without-paying.ts`) have wrong-PIN cases (`unpaid-departure.test.ts`,
`close-without-paying-api.test.ts`), and a cancel also tries a malformed PIN
(`cancel-invoiced-order.test.ts`); they rest on identity's cases for unknown, suspended or pending
people. No listed suite inventories new sign-in routes.

On a till's PIN sign-in, a person the device's profile does not admit also answers that one code
(`pin.invalid`) after the same hashing work.

**UI primitives in `packages/ui`**

[design-system.md](design-system.md) is the DESIGN authority for the rules in this group and states
several of them more broadly — the token rule there binds any component or view, not only
`packages/ui`. What follows records what the GUARDS mechanically enforce, which is narrower:
`packages/ui/src/no-hardcoded-chrome.test.ts` scans what `packages/ui/src/components/*.ts` and
`packages/ui/src/*.ts` (not `index.ts`) export only, and
`scripts/no-hardcoded-chrome-views.test.ts` the dashboard's, the till's, the customer menu's and modules' dashboard
views (below).
Its shared-control focus case scans CSS templates in `packages/ui` and `packages/ui-core`. It checks
plain `:focus` for an outline or a centred spread shadow, and checks `:focus-within` for the shared
ring token. The shadow check reads a first shadow that starts with three zero lengths and a spread.
The shared package also runs `packages/ui-core/src/no-hardcoded-chrome.test.ts` and
`packages/ui-core/src/tap-target-and-focus.test.ts` directly over its own controls.

## Inherited value wording

The wording guard checks the English and Spanish phrases listed in the
[inheritance design](../superpowers/specs/2026-11-24-inherited-values-design.md). It reads individual
string literals in TypeScript files under an app or package's `i18n` directory and in files matching
`*strings.ts`, `codes.ts` or `alert-messages.ts`. Interpolation or concatenation can split a phrase
across literals. The exceptions name the file, key, language and exact wording.

## No hardcoded chrome

Every colour, spacing, radius, and font value in a `packages/ui/src/components/*.ts` component's
`static styles` (and any other single stylesheet it keeps as a static), and in a stylesheet a
`packages/ui/src/*.ts` module exports, such as `menuTileStyles`, must read a `--wt-*` custom
property: no hex, no
`rgb()`/`hsl()`/`hwb()`/`lab()`/`lch()`/`oklab()`/`oklch()`/`color()`/`color-mix()`, no named colours,
no `px` above `1`, no `rem`/`em` at all (including inside `min()`/`max()`/`clamp()`).
`menuTileStyles` alone may keep `@media (width >= 720px)` conditions, since a media
condition cannot read a custom property, and the shared `HOME_GRID_COLUMNS` formula. `transparent`,
`currentColor`, and `inherit` are legitimate escape hatches, not chrome, and so are the system
colours inside `@media (forced-colors: active)` (see
[design-system.md](design-system.md#forced-colours-windows-contrast-themes)); no guard checks where
a system colour is used.

This is enforced automatically by `packages/ui/src/no-hardcoded-chrome.test.ts`, which discovers
every component and style module via `import.meta.glob(["./components/*.ts", "./*.ts", ...])` — a
new component or exported stylesheet is covered the moment the file exists, with nothing to
register. If a needed token doesn't exist, it belongs in
`packages/ui-core/src/tokens/`, not inlined.

`scripts/no-hardcoded-chrome-views.test.ts` reads the declaration values in every Lit `css` tagged
template in a non-test `.ts` on disk under `apps/customer-menu/src`, `apps/dashboard/src`, `apps/till/src` and every
`packages/<name>/src/dashboard` (skipping the folders `sourceFilesIn` in
`scripts/no-till-as-issuer.mjs` ignores, such as `node_modules` and `dist`), and refuses hex, the
colour functions, the same short list of named colours, and `rem`/`em` (a `var()` fallback
included). It does not see `px` sizes; styles outside a `css` tag (inline `style=` attributes,
`unsafeCSS` strings, string constants such as `DRAWER_BREAKPOINT` or `PHONE_WIDTH`, `index.html`,
standalone stylesheets);
selectors, quoted strings and the contents of `url(…)`; the condition of an at-rule that opens a
block (`@media`, `@container`, `@supports`, …; a `@media` or `@container` size condition cannot use
`var()`, so app breakpoints stay literal); a value interpolated with `${…}`, and part or all of the
rest of the template after a regular expression inside `${…}` whose text holds `//`, `/*`, a quote,
a backtick or a `{`; or `apps/setup`, `apps/server` and a package's other folders.

A `--wt-*` name a stylesheet reads must be declared somewhere, anywhere under `apps/` or
`packages/`: CSS gives a property that reads an undeclared name with no fallback its inherited or
initial value, and one with a fallback the fallback for ever, and reports nothing, which is how the
Cloud services screen's labels rendered at the body weight (C69).
`scripts/style-token-names.test.ts` enforces it over every tracked `.ts`, `.css` and `.html` file
under `apps/` and `packages/`, as it stands in the working tree, whose name does not end
`.test.ts`, reading text; its header lists what that cannot see, and its `FALLBACK_READS` names any
read it excuses.

**What the guard does not see.** `scripts/style-token-names.test.ts` is weaker than its name: it
matches a read against declarations anywhere in the tree, not the ones the reading page loads.

## Real Chromium only — never jsdom

`packages/ui` tests run in real Chromium via Vitest browser mode (`@vitest/browser-playwright`),
not jsdom. Token/theming tests depend on `getComputedStyle` resolving CSS custom properties and on
`adoptedStyleSheets`, neither of which jsdom implements — a jsdom-based version of these tests would
pass regardless of whether the component actually works. Never suggest introducing jsdom,
`happy-dom`, or DOM-mocking test utilities into this package, and never suggest swapping a
Playwright/Chromium test for a jsdom one "for speed."

## Size a slotted element from the outer tree, not by a container query across the slot

A size `@container` query (`height > 0px`) in a component slotted into another component's shadow
tree did not match a size container in that tree in WebKit 27.2 (Playwright 1.65.1), while
Chromium 159 matched it. Measured on 29 November 2026 two ways: a standalone page of three plain
custom elements, where a 300 px box capped at `calc(100cqb - 50px)` in a 200 px container measured
150 px in Chromium and 300 px in WebKit, with the container named or unnamed; and the short-phone
case of `apps/till/src/screens/till-table-order-screen.menu-sheet.test.ts` under a WebKit-only
Vitest setup, which failed 3 times with the query and passed with `100cqb` on a `::part` styled
from the outer tree (PR #4631, the menu sheet's weighing keypad). Size such an element from the
outer tree through `::part` and container units. Nothing guards it: apart from the theme start-up
check, the till's tests run in Chromium only. A `::part` rule written inside the outer tree's own
`@container` query does match in WebKit 27.2: on 7 December 2026 a standalone page of two custom
elements (a part 50 px wide by default, 60 px from an outer `::part` rule, 123 px from the same rule
inside a 500 px query) measured 123 px in a 600 px container and 60 px in a 400 px one, in WebKit
27.2 and Chromium 159 alike (PR #5424, the To approve queue's wide rows).

## A new primitive needs two specific tests, not just "some tests"

A new `wt-*` primitive under `packages/ui/src/components/` is incomplete review-wise without:

1. A token-painting test — set a `--wt-*` token on the mounted host
   (`host.style.setProperty(...)`) and assert the computed style follows it. A component that
   renders correctly but ignores its tokens is not a compliant primitive.
2. An axe accessibility test in a sibling `*.a11y.test.ts` file (see
   `packages/ui/src/a11y-helpers.ts`), covering every meaningfully distinct accessibility-relevant
   state (open/closed, checked/unchecked, invalid, disabled, icon-only, ...) in both light and
   dark themes.

## Event discipline

This rule is the contract for shared `wt-*` components. Their custom events are named `wt-*`, carry
their payload in `detail`, and are dispatched with `bubbles: true, composed: true` so they can cross
the component's own shadow boundary. Before re-emitting, the native or internal event that triggered
them must be stopped with `event.stopPropagation()` — otherwise a composed native event such as
`input` independently crosses the same boundary and the consumer observes the change twice. Not every
native event is composed: measured 2026-09-28 with a standalone Playwright 1.63 script in Chromium
153, an input inside a shadow root, filled with Playwright's `fill` and then blurred by a click
outside, delivered `input` with `composed: true`, which a listener on the document saw, and `change`
with `composed: false`, which a listener inside the shadow root saw and the one on the document did
not. App screens and app-owned components may name their local action events plainly, as the till
screens do with events such as `advance-ticket-item` and `mark-collected`.

**Printing and hardware**

## Hardware Delete and Add preserve the intended registration

Which hardware is only added and deleted is in [List rows](../../DESIGN.md#list-rows).

For a receipt or kitchen printer, Delete keeps identity, name, calibration and history, while clearing live assignments and ending
pending work. With no active endpoint match, Add restores an inactive undeleted match, otherwise the latest deleted
match, using transport/local key, network host/port or cloud-poll id. Active local-key duplicates
still refuse; active network/cloud matches still insert. A recognised restoration skips naming and
calibration. Deleting a Bluetooth printer asks each box that reports it paired to unpair it after
the delete commits. A printer unpaired outside Waitron stays listed. Guards: `packages/printing/src/printers.test.ts`
(matching/settings), `apps/server/src/printer-delete.db.test.ts` and
`printer-delete-history.test.ts` (assignments/history), `apps/server/src/print-api.test.ts`
(discovery and routes), `apps/dashboard/src/screens/printers-screen.assignments.test.ts` (Delete) and
`printers-screen.details.test.ts` (Add again).

For an A4 printer, Delete hides the retained row,
clears device and profile invoice-printer choices, and ends queued or sending A4 deliveries.
Add matches host, port and resource path, retaining the name and refreshing capabilities and
agent; it restores neither assignments nor ended deliveries. Guards: `apps/server/src/page-printers.test.ts`
(assignments/history/restoration), `page-printers-api.test.ts` (routes), and dashboard
`printers-screen.office.test.ts` (Delete/Add and confirmation).

For a paired card reader whose provider can unpair and is connected,
Delete switches the reader off, asks the provider to remove it, then takes it off the list. A
provider that fails that call leaves the reader listed and switched off (`reader.unpair_failed`).
Otherwise Delete only takes the reader off the list. Delete clears device/profile choices and
holders, while keeping the reader's name, slip setting and history. Provider-verified Add restores
a matching registration that Delete left at the provider, with its assignments still cleared.
Add does not restore a removed row marked as unpaired. A system switch-off keeps the reader
listed as Unavailable. Guards: the “Delete then
provider-verified Add” and `reader.unpair_failed` cases in `apps/server/src/payments-api.test.ts`,
the `card-reader-delete.db.test.ts` assignment/history cases, and dashboard `payments-screen`
suites.

For a device, Delete hides the
inactive registration and keeps its proof, profile and local choices. It ends sign-ins, releases
held equipment and ends a pending return request; a payment in progress refuses it. The existing
browser's proven `waitron_device` cookie lets it ask to return under the same id. A manager accepts
it through Add a device. A retired profile needs a replacement. A returning browser keeps its
current proof until it checks the status with the new proof or a manager pairs the device. If the
ask is denied or lapses before either event, the browser can still use the current proof to return.
Old sign-ins stay ended. A browser without the current proof joins as a new device.

Guards: `apps/server/src/device-delete.db.test.ts` (retained settings, ended work, refusals and
rollback), `device-delete.history.test.ts` (history), `device-api.delete.test.ts` (list and routes),
`join-e2e.test.ts` (proof and manager acceptance), `packages/venue-service/src/station-delete-settings.test.ts`
(hidden displays do not block station deletion), and `apps/dashboard/src/screens/devices-screen.test.ts`
(Delete/Add controls and copy).

The till's sign-in checks the PIN before the transaction that opens the session,
so inside that transaction it checks the device again: still active, and still holding the token
hash the cookie was verified against, or it is refused `device.unauthorized` and no session opens
(`assertDeviceStillProven`, `apps/server/src/device-session.ts`). A Delete, or a Delete and then
an Add, landing while the PIN is checked therefore leaves no session open
(`apps/server/src/join-e2e.test.ts`, "a sign-in that Delete overtook is refused, and opens no
session" and "a sign-in that Delete and then Add both overtook is refused, and opens no
session"). The same check hands back the device as it stands at that moment, and the sign-in
refuses it `device.forbidden_action` (`action: "sign_in"`) if it is now a kitchen display, as it
does before the PIN check (`refuseSharedDisplaySignIn`, `apps/server/src/till-session-routes.ts`).
So a move onto a kitchen profile during the check opens no session
(`apps/server/src/join-e2e.test.ts`, "a sign-in overtaken by a move onto a kitchen-screen profile
is refused, and opens no session" and "a kitchen screen's sign-in is refused before its PIN is
checked"). A bill payment checks again inside the transaction that writes it, before anything is written: the
operator's session is still open on that device, then the device is still active and not deleted,
or it is refused `session.required` or `device.unauthorized` (`assertStillSignedIn`,
`apps/server/src/till-session.ts`, called first in `beginBillPayment`,
`apps/server/src/bill-payments.ts`; cases in `apps/server/src/bill-payments.signed-in.test.ts`).
Bill refunds use the same check in their initial write transaction. Once a reader payment has begun, its outcome is recorded
without another till sign-in check; the management recovery path can file a captured payment after
the original till is switched off. Cases: `apps/server/src/till-money.write-session.test.ts` and
`apps/server/src/payments-api.stuck.test.ts`. Adding it again
still ends any session open on the device, a second line for a device turned off outside Delete. A
knock whose proof another knock or Pair overtook is refused `device.join_stale` with no new cookie,
so the browser keeps the one it has. Cancel and the number check name the ask by its `createdAt` as
well as its id. Asks under the same device id get distinct timestamps even within one millisecond or after a deny.
After a backward clock step, or when bumping the last timestamp would make the new ask lapse,
the box uses wall time. A dialog still showing the earlier ask receives `join_request.not_found`.
A lapsed pairing hold takes precedence for a number check and returns `device.pairing_hold_lapsed`.
When the reply to a returning ask is lost, the browser keeps the proof it already had and can ask
again under the same device id.
Guards: the "a deleted device comes back as the same device" cases in
`apps/server/src/join-e2e.test.ts`, "a dialog still showing the ask a second knock replaced" in the
same file, and "a returning disabled device" in
`apps/server/src/join-requests.test.ts` and the timestamp cases in `pairing-mode.test.ts`.


Print-agent Delete/Add follows [the design-system contract](design-system.md#switching-off-versus-deleting). Guards: the agent
Delete/Add cases in dashboard `printers-screen.test.ts`, the retained-token/queued-work case in
`apps/server/src/print-api.test.ts`, Allow in `print-api.printer-wiring.test.ts` and revoked
self-enrolment in `join-requests.test.ts`.

## Native centring starts inside the configured paper width

Set the ESC/POS left margin to zero and the print area to the width the job's pictures are drawn to
before selecting native centre alignment. The owner's 17:40:44 photograph on 2026-09-26 showed the
body and QR shifted right and clipped on a 58mm roll; that payload carried no print-area commands.
Whether the printer's own width setting also contributed was not tested. Since 2026-10-01 (C107)
text lines are drawn into full-width pictures with their centring already in them. The receipt
sends a native centre command, and a return to left after it, around its QR block (caption, QR
picture, legend), around its authored header and required issuer details, and around its footer
message when it has one; a receipt with no QR still sends the other two (`apps/server/src/receipt-ticket.ts`). The QR and the logo are drawn
only as wide as themselves, not as wide as the line, so where they land across the paper is the
printer's own centring.
`apps/server/src/receipt-ticket.test.ts` pins the print area at the start of the job, 360 dots in its
58mm case and 512 in its 80mm one, and that every line's picture is that wide;
`apps/server/src/print-job-preview.test.ts` pins only that the dashboard preview consumes both
commands rather than stopping at them. The preview does not model their width, and a corrected
physical reprint is still owed.

## The hardware transport seam is `@waitron/print-agent`, and it is database-free

It becomes a standalone LAN process that reaches a server over HTTP only, so it imports no other
package in this repo; `@waitron/printing` depends on IT, never the reverse. An empty `dependencies`
block is not the guard — `main` points at TS source with no build step, so
`../../db/src/index.js` resolves and runs while the manifest still reads dependency-free (measured:
with the zone removed that import lints clean). The guard is the `import-x/no-restricted-paths` zone
in `eslint.config.js`, alongside `packages/shared`'s. Designed and built in #289.

## A container that must reach a hot-plugged USB printer mounts `/dev:/dev:ro`, not `/dev/usb`

A `/dev/usb` subdirectory bind goes stale when the printer is re-plugged (the node vanishes and does
not return); a hard `devices: /dev/usb/lp0` line refuses to start when no printer is attached. The
shape that survives both — measured on the real box 2026-09-10 — is the whole `/dev` mounted
read-only plus `device_cgroup_rules: ["c 180:* rwm"]` (the usblp major) and `group_add: ["7"]` (the
`lp` group's write bit); `:ro` still permits writing an existing device node but refuses `mknod`.
The cgroup rule ADDS major 180 to Docker's default device whitelist (null, zero, full, random,
tty, …); a class that is neither a Docker default nor 180 (e.g. hidraw) is what gets denied. Pinned
by `scripts/deploy-image-env.test.ts`; built in #308.

## The print agent runs under its own AppArmor profile, and a `bluetoothctl` call that sends a bus message the profile does not list is refused

Docker's default AppArmor profile refuses the system bus, so under it `bluetoothctl` cannot reach
BlueZ: on the owner's box (2026-09-29) the bus refused the agent's first message, `Hello`, and the
agent listed no Bluetooth printers. `deploy/apparmor/waitron-print-agent` is Moby's `docker-default`
template plus bus rules for the messages `bluetoothctl list`, `devices Paired`, `scan on`, `scan off`,
pairing with a PIN through its interactive agent, and `remove` were seen to send and receive
against a stand-in BlueZ (`scripts/fake-bluez.py`), and for the `Disconnected` signals the owner's
printer sent after its pairing (the owner's box, 2026-09-29); every other bus message is refused, `trust` and
`disconnect` among them (probe run 36585218089 on a CI runner; `trust` again in 36617716323).
`bluetoothctl info` worked under these rules: probe run 36629179144, a CI runner against the
stand-in, asked it of the stand-in's four printers at once and each exited 0 printing its class and
icon; that run stopped before its refusal check, so whether `info` drew any refusal was not read.
`waitron.sh install` loads it where AppArmor is on and only then writes
`WAITRON_PRINT_AGENT_APPARMOR` to `.env`; `deploy/compose.yml` falls back to `docker-default`
without it. The order matters because Docker refuses to start a container naming a profile the host
has not loaded — measured 2026-09-29 on a GitHub runner (Ubuntu 24.04.5, Docker 28.0.4, AppArmor
parser 4.0.1), with both `docker run` and compose. Docker Desktop 29.3.0, which has no AppArmor,
ignored the option.

So a `bluetoothctl` call that sends a bus message the profile does not list — from a new command,
or an old one that starts sending it — is refused at the bus until the profile gains a rule for it. Nothing outside
image-smoke runs the agent under the profile, and on a pull request image-smoke runs only when an
image input changed — a path under `deploy/`, or a file image-smoke runs, such as
`scripts/fake-bluez.py` or the Bluetooth sender `apps/print-agent/src/rfcomm-send.py`
(`IMAGE_SMOKE_FILES` and `isImageInputPath`, `scripts/changed-scope.mjs`; the `image` job's `if:` in
`.github/workflows/ci.yml`), so a pull request that changes only other files under `apps/print-agent`
is not checked against the profile; on a push to `main` it also runs whenever code changed. Of the agent's
own `bluetoothctl` calls, image-smoke runs only the paired listing, by waiting for
`bluetooth.available` in the agent's `/status.json`; every other command it checks is written into
its Bluetooth steps, so a new call is checked only once a step runs it too. It also runs the
Bluetooth sender, `apps/print-agent/src/rfcomm-send.py`, invoked directly rather than through the
agent's `RfcommTransport`, and only as far as creating its socket, because the runner's kernel has
no Bluetooth; it fails when the helper does not exit 1 with its `rfcomm … [Errno` line, or when
that error is errno 13 (the profile refusing the socket). The addressed `sdptool` step checks the
installed command and socket refusal likewise; it does not discover a real printer’s channel. It pairs through its own
driver, `scripts/bluetoothctl-pair.mjs`, not the agent's Pair code, so a bus message the agent's Pair
starts sending is checked only once the driver sends it too. It reads the kernel log with the
kernel's printk rate limit switched off and requires at least one refusal logged during the step
with `member="Set"`, which the `trust` control sends, and fails on any other refusal. With
the limit on, the same
probe run logged one AppArmor line of the nine a pairing and two removes produced, so a clean read
proved nothing.
`scripts/deploy-image-env.test.ts` reads the profile as text and checks that every rule allowing bus
messages names its interface and members literally — no `*`, `?` or `[…]`, though a `{a,b}` list is
accepted — while paths may keep their globs; it does not notice a literal list that has grown. Built
in A129; the receipts are in the profile's header.

**The recovery page**

## The unauthenticated recovery page: curated title and action, the failed start's report and the log's last lines

The title, the lines under it and whether **Try again** stands there are fixed, chosen by the error
code from one table (`START_FAILURE_CAUSES`, `apps/server/src/start-failure-cause.ts`), in the
page's language. On a version that does not work, the lines also depend on which of the venue's boxes this is and, on a main box, on whether the host installs new versions by itself. Each request for the page asks the host at most once (`apps/server/src/start-failure-install.ts`). The rows and forms for **Recover from backup**, **Set up again**, **Discard this recovery**
and **Reset this box** warn about possible loss. A code the table does not hold gives "Waitron did not start".

Each way out the box allows is a row that opens a page of its own (`/?safe`, `/?go-back`,
`/?reset`, `/?discard`, `/?recover`, `/?set-up`, `/?setup`), over HTTPS only. For damaged data or settings, **Open setup**
asks for the administrator password when the box can read it. A readable venue with no
administrator password has no row. Only the last browser to open setup can use the two choices.
**Back** ends that permission. The box checks its role again before moving files. **Start in safe mode** stands only where the page names
no cause. On the page for wrong data, a spare or replaced box, or a spare taking over, shows **Try again** and no form, and refuses that form posted directly: the venue sells, or may sell, on another box. On all but the spare taking over, the title says that this is not the main box. Below come the steps to the spare box, or to another box for a live venue, where the
cause and the box's place in the pair call for them. The place is read once, from the closed databases
and the marks beside them, when the page is built (`apps/server/src/start-failure-box.ts`); files that
do not say, or a main box whose chart cannot be read, give both ways where the cause calls for steps to
another box, and only the first where it calls for the spare: "If another box is already set up
for this venue" and "If no other box is set up for this venue". A page over
a stuck program reads nothing and says nothing of another box. A box whose move to another box is
open says nothing of it until it has signed its filing away (`filing_relinquished`); from then on,
as on a replaced box, it says "This venue now sells on another box."

The page says “A report has been
sent to Waitron.” once Cloud has accepted a report of that failure
([how](cloud-connection.md#reports-of-failed-starts)). An open page asks for that sentence itself at
`GET /recovery-api/report-sent` (204 until then), three seconds after the last answer or its five-second
time-out. It opens `/` only as said below, because a visit to `/` restarts the five minutes after which the box
tries again. A cause that waits for another version has no such five minutes
([which causes](../../deploy/README.md#when-the-app-will-not-boot)). Each served page names its start
in `<meta name="waitron-start">`, and that address names
the start that answers in `X-Waitron-Recovery`. When the two differ, or the header is missing, the page
opens `/` in its own language, keeping `&report` if another failed start answers while Technical details
is open. Without that header, or when a new setup start answers (its identifier starts with `setup-`), it opens `/box-screen` if the box's screen answers, or keeps the restart
page's `recover` address if present. It asks again after a network
error or an answer of 500 or more that has no `X-Waitron-Waiting`. It stays while a password or the
reset word is typed, and once a reset is accepted, which has its own wait
(`apps/setup/src/screens/recovery-reset.ts`).

**Open setup** for damaged data or settings goes straight to setup.
The failed-start and interrupted setup pages also link to **Technical details** without sign-in.
**Back** returns to setup in the chosen language. The separate **Report a problem** dialog
saves browser activity. The box’s own setup screen still shows the code to scan.
**Try again** and a completed **Move** answer with a page titled
"The box is restarting" with a spinner, and after a minute "Restarting is taking longer than expected. Keep this page open: it continues automatically when the box is ready."
Until the program stops, `/` shows that page too. `POST /recovery-api/retry` answers `{"ok":true}` to a
request that does not accept `text/html`, such as `curl`'s. Choose **Technical details** at the bottom to see the error code,
failure time, free space, trigger names and up to 200 log lines, newest first. On another device
**Download details** saves `waitron-report.txt` (`GET /recovery-api/report`,
`apps/server/src/start-failure-report.ts`), in English only, with those, the version, why the last
start failed and the tail of `waitron.log`. Owner decision 2026-09-26: a box that failed during a migration showed `unknown` above
a tail from the previous, successful run, and the reason was only in `docker logs`, which the
operator cannot read. So every start counted as an attempt writes `server.boot_started` to
`waitron.log`, and a failed one writes `server.boot_failed` carrying its code and `detail` — the
error's name and message, the stack, each `caused by` in its cause chain up to five levels in all and an `AppError`'s params, through
`redactSecrets` (`runEntry`, `apps/server/src/node-entry.ts`). The report has the latest start's `detail` in full,
read from the whole file so the tail's line cap cannot cut it off, and only when no later start
began; in the tail each failure's `detail` is laid out on its own lines. A box the append-only
check stopped while trading (`refused` in `recovery.json`, `apps/server/src/append-only-watch.ts`)
is headed "Waitron stopped to protect this venue's invoices", and its report has "Stopped while running." where the count would be and no failed
start's detail, because the start before it did not fail. The trigger names that stopped it are
recorded with the refusal (`refusedTriggers`) and put under that line in the report, one line for each list
that holds a name: "Missing triggers:" and "Changed triggers:". `/recovery-api/status` reports
`refused`, not the names.

**A full disk at start** (A798-B slice 2). Every start through the box's entry point (`runEntry`,
`apps/server/src/node-entry.ts`; a direct `dist/server.js` start runs none of this, except that
boot itself empties scratch through `emptyScratch` in `apps/server/src/boot.ts`)
empties `<state>/scratch/`, including copies left by a killed backup, restore or setup check,
unless another process holds the venue folder's lock (the heartbeat fallback is in
conventions-data.md, "Every start empties scratch"). Every start deletes crash reports older
than a week; below 256 MiB free it also deletes rotated logs but the newest
(`apps/server/src/start-space.ts`). Then, under 8 MiB free (16 MiB after a start that failed on a full disk), it deletes the box's spare file (conventions-data.md, "The box's spare file"). If it is still below the 256 MiB floor, and it cannot write its count back unchanged
because the disk is full, it serves the page AT ONCE under `storage.disk_full`, and writes nothing.
The count was not raised, so where the report would say "Failed N times." it says "Level: recovery. This start was not counted: the
disk is full." The
page is headed "The box's disk is full" and has no **Try again**. That start writes no
`server.boot_started`, so the report's "Why the last start failed" shows the last counted start's failure, if it
failed. A start whose failure is classified `storage.disk_full`
deletes the same leftovers, whatever the free space, before it records the failure.

A start `runEntry` refuses before it begins (`setup.start_again_incomplete`,
`setup.start_again_files_found`, `setup.start_again_kept`,
`setup.start_again_move_unfinished`; `START_REFUSALS`, `apps/server/src/first-setup-entry.ts`; and
`go_live.swap_unfinished`, `apps/server/src/node-entry-moves.ts`) is
not counted either: its report's status line reads "Level: recovery.
This start was refused before it began, and was not counted.", and it writes `server.boot_started` and then
`server.boot_failed` with its code to `waitron.log`.

The reports of two of the recovery pages `runEntry` serves, the one served at once and the ordinary one, have the
free space just below the status line; the standalone refusal report has none, direct setup reads the free space,
and the full-disk refusal mentions the disk. If the folders are on separate disks, the page says
only that the box cannot move the files aside (`apps/server/src/recovery-start-again.test.ts`). The report reads the free space again
on every download and visit to Technical details, from the lower of the state and
venue folders, written by `formatBytes` (`packages/shared/src/bytes-format.ts`),
and reads "unknown" when the filesystem cannot say; each such read logs
`recovery.free_space_unreadable` to the process's standard output (`docker logs`; `bootThisProcess`,
`apps/server/src/node-entry.ts`), with `errno` null: `freeBytes` (`apps/server/src/free-bytes.ts`)
turns every failed read into null, so the line says the reading failed, not why. `/recovery-api/status` does not carry it. Anyone on the venue's network can now read the box's free space, as they can the log tail.

**A Start again cut off with files it did not create** (A1098). With A1042's Start again marker
(`first-setup-deleting.json`) on the box, `refusedAtStart` (`apps/server/src/first-setup-entry.ts`)
can refuse the start four ways:

- `setup.start_again_kept`, when a Keep is recorded for that marker (`assertStartAgainNotKept`).
  It is checked before the finisher runs, so a kept box stays on this page even if the found
  files are later removed by hand. The page says what was chosen and what reinstalling would
  lose, and has no form.
- `setup.start_again_move_unfinished`, when finishing a recorded Move that a cut stopped
  (`resumeStartAgainSetAside`) fails. Its page says that setting up the box again did not finish, and
  **Try again** finishes moving the files. A resume that fails with no Move recorded refuses
  `setup.start_again_incomplete`.
- `setup.start_again_files_found`, when A1042's finisher refuses `setup.start_again_incomplete` and
  `classifyStartAgainRefusal` surveys the box as a `choice`: found files, a setup record whose bytes
  are the marker's and that `parseFirstSetupState` accepts (`surveyStartAgainLeftovers`,
  `packages/provisioning/src/first-setup-start-again-leftovers.ts`).
- `setup.start_again_incomplete`, with the same title and **Try again**, for everything else: the
  setup record gone, changed or unparseable, a found link, device file or lock file, any other
  reason the finisher gives, or more than `START_AGAIN_ENTRY_LIMIT` found entries. When the finisher refused,
  `classifyStartAgainRefusal` hands back the finisher's own error, carrying the finisher's reason,
  such as `unlisted file: venue/venue.db`, and, unless the Start again marker was gone by the time
  the survey read it, the survey's reason as `explained`, which the start logs as `surveyReason` on
  `recovery.serving_refused_start`. A failed resume with no Move recorded is not surveyed, so its
  `surveyReason` is null.

For `setup.start_again_files_found`, **Recover from backup** and **Set up again** each open a
confirmation over TLS. Both submit Move with the interrupted setup administrator’s email and password.
**Stop** is the first submit button. It returns to the choices without recording a Keep or a Move,
even with a password filled in. The server still handles a submitted Keep. On HTTP the page offers
neither choice. A full disk during Move leaves both choices available over HTTPS. The password field works without scripts.
`POST /recovery-api/start-again` refuses an insecure or cross-origin request (403). After a Move
finishes or is recorded without finishing, the route answers 409 before either check.

The password is the setup record's administrator password (`ownerVerifier`). Every try is counted
in `<state>/first-setup-start-again-guesses.json` before the password is checked, so a restart does
not reset the count and a counter that cannot be written refuses the try without checking it
(`beginStartAgainGuess`, `packages/provisioning/src/first-setup-start-again-guesses.ts`). Five
wrong guesses are free; from the sixth on, the next try waits 1, 2, 4, 8, then 15 minutes, never
more than 15; one wrong guess is forgiven for each 15 minutes since the last; a stored wait is
never read as ending more than 15 minutes from now, so a clock set back cannot lengthen it; a
damaged counter reads as five wrong guesses (owner question Q5, built with its option A). A plain `waitron.sh reset` removes the
counter.

The confirmation form carries the file survey’s digest as `listed`,
and `chooseStartAgainLeftovers` (`packages/provisioning/src/first-setup-start-again-choose.ts`)
refuses `setup.start_again_files_changed` when the box's survey no longer has that digest, once
before counting the guess and once more under the venue lock after the password. The digest
covers each listed file's inode, size and modification time, and each listed folder's inode and
every entry under it by the same fields (`surveyStartAgainLeftovers`,
`packages/provisioning/src/first-setup-start-again-leftovers.ts`), not any file's contents: a
change that keeps a file's inode, size and time is not seen.

Each choice writes one record, never replaced and never deleted by the box:
`<state>/records/choices/<ms>-<attemptId>.json`, holding the choice, the
administrator the setup record names, the listed units and digest, and for a Move its set-aside
folders (`writeStartAgainChoice`,
`packages/provisioning/src/first-setup-start-again-choice.ts`). A Move puts the files under
`<state>/records/set-aside/<stem>/state/` and `…/venue/`
(`setAsideDestinations`, `packages/provisioning/src/first-setup-start-again-set-aside.ts`). Before
the record it makes those folders and renames an empty probe folder from each source root into
them; a probe that fails with `EXDEV` removes the empty folders it made and refuses
`setup.start_again_set_aside_unavailable`, and the files stay in place. Then it writes the record,
copies the key ring the box uses to `<state>/records/set-aside/<stem>/secrets.env`
(`keepRingCopy`: `<state>/secrets.env` as it is, when there is one; where the real environment sets
any `WAITRON_CREDENTIALS_KEY*` variable non-empty, the file's variables with the environment's in
their place, or the environment's alone with no `secrets.env`; the moved databases' sealed rows
open only with that ring, and a later join replaces the box's own), renames
the pieces (a database's main file last, never over anything) and runs
A1042's finisher. Any failure after the record is written refuses
`setup.start_again_move_unfinished`, keeping the cause as the error's `reason`: a Waitron
error's own reason (or its code), otherwise `move failed:` with the system error code and the path
the error names, written relative to its folder (`state/…` or `venue/…`) and left out when it lies
outside both; a failure before it (the probe, the list check, the guess counter, the password or
the record write, for example) keeps its own code. A plain `waitron.sh reset` keeps the choices and the set-aside folder, the key ring copy
included; `reset --all` removes them. Anyone who copies the set-aside folder off the box copies
that key ring too. Both destination folders are below the state folder's `records/set-aside/`.
A development venue on another filesystem is refused by the rename probe before anything moves.

After a Keep, the process serves the kept page on `GET /` (the `onKept` latch in `recoveryApp`,
drawn by `startAgainDraw`, `apps/server/src/recovery-surface.ts`); the next start reads the
recorded Keep from disk. After a Move, the answer shows the restart page. The report names
the set-aside folder while this process still serves it. The process restarts once the answer is
written or the connection closes, as **Try again** does. Until then, `GET /` shows the restart
page and every later `POST /recovery-api/start-again` answers 409 with that same page, so a
stale form cannot record a choice over the moved files. A Move refused
`setup.start_again_move_unfinished` answers 409 with that code's recovery page and no list or form,
does not restart, and the process keeps serving that page on `GET /`; every later `POST
/recovery-api/start-again` in that process answers 409 with the same page without choosing again,
so a stale form cannot record a second choice over the unfinished Move. After a Keep, a Move and
`setup.start_again_move_unfinished`, `/recovery-api/status` still reports
`setup.start_again_files_found` until the next start. The choice is logged
as `recovery.start_again_choice` after it takes effect, with the attempt id and number of found units.
For a Move, the line includes the folder name and goes to the report log too. A later report shows
it while the line remains in the visible log tail (`apps/server/src/first-setup-resolution.boot.test.ts`, both starts).
A failure the page answers with `notFinished` and `setup.start_again_move_unfinished` are logged `recovery.start_again_choice_failed`
with Waitron's error code (null when the error is not a Waitron error) and, when there is one, a
`reason`: the Waitron error's own reason, or else the system error code and the path the error
names, written and left out as above. The kept page, the move-unfinished page and the moved answer
are drawn before their line is logged, and a logger that throws is ignored there, so it neither
turns the answer into a 500 nor leaves `GET /` off it.

The case “never suggests deleting in the Start again choices or confirmation prompts” in
`apps/server/src/recovery-surface.test.ts` checks `START_AGAIN_PAGE_WORDS` in English, Spanish,
Catalan and Valencian. It misses words supplied by the shared form and rows. The causes' titles and lines, the page's other words and the kept page's action are read by the
separate case "never suggests wiping anything in any language", with narrower patterns, which skips
"This box has not been reset" and the kept page's title and does not read Galician or Basque.

The page omits the found files’ paths. The report names the set-aside folder after a Move. It includes the error CODE, `lastFailureAt`, the LOG TAIL,
the last failure's detail and the recorded trigger names, which
also pass through `redactSecrets`. None is escaped: the report is sent as `text/plain`, as an attachment, with
`X-Content-Type-Options: nosniff`. The failure count also comes from outside, read as a number, as does the free
space, and so does a recorded holder kind, which in the report only selects a fixed name from a
closed table.
`/recovery-api/status` returns the kind itself; the read of `recovery.json` keeps it only when it is one of `VENUE_HOLDER_KINDS`, and keeps the
trigger names only beside `refused` and only as two lists of strings. The
browser's `Accept-Language` also reaches the page, and only selects the language
`resolveLoginLocale` returns from the supported set (`apps/server/src/login-locale.ts`). The log
file's lines carry caught errors' own words and `AppError` params, and `redactSecrets` masks only a
password in a URL. Before the tail and the last failure's detail go into the report, `readLog` masks email-shaped text and replaces
with one `***` each set value of a variable `ENVIRONMENT_VARIABLES` marks `secret`, spelt raw,
JSON-escaped once or twice, or URL-encoded, merging matches that overlap or touch (`secretMask`,
`apps/server/src/recovery-secrets.ts`). `boxSecrets` reads those values from the process
environment and from the variables `secrets.env` and `backup.env` own (`BOX_FILE_VARIABLES`): no
secret variable belongs to `trading.env`, and a secret written into a file that does not own it is
not read, so not masked. It reads the files once before the page is built and again on every
report, and keeps every value it has read, so a key replaced after the page is built stays masked,
even before the first request. In place of the log, and of the failed start's detail, the report
says that they are hidden and that a settings file could not be read or a secret value is too short,
when a box file exists but cannot be read (one unreadable as the page
is built keeps the log hidden until the next start, since what it held then is unknown), or when a
set secret is shorter than eight characters, because masking every match of a four-digit PIN would
show where it is. Once the reader sees a node ID in the environment or settings, it also checks
the credential keys with `loadKeyRing` at that read and each later read. Setup also checks the
keys when sales may exist, even if the ID is missing. Before the first status read, direct setup
assumes sales are possible. After a counted failure with setup available, the first report checks for sales only if setup has
not yet checked, there is no ID and the keys cannot be read. A refusal outside setup has no such sales check. Nonempty environment
settings take precedence. If the keys are missing or invalid, both the page and the download hide
the log and the reason taken from it. The check cannot tell whether an absent optional `backup.env`
ever existed. With no log file the tail still reads "(no log yet)". A secret outside the inventory (such as the
credentials sealed in `venue_credentials`), one the box never loaded as a variable, a value replaced
before the page was built, or a spelling other than those four, is still kept out of the report only
by the convention that params never carry a secret (stated in the header of
`apps/server/src/errors.ts`). Built in #310 and extended in #695. Guards: `apps/server/src/recovery-secrets.test.ts`, weaker
than its name: it plants one value of a few shapes, only in the environment and the files that own
them, and checks only the four spellings; and the wiring cases that read the page and report each entry builds,
"serves the page and its report with every secret in its environment and state folder masked, …" in
`apps/server/src/node-entry.test.ts`, "serves it with every secret in its environment and state
folder masked" in `apps/server/src/node-entry.full-disk.test.ts` and "a refused start's page and report mask
every secret in its environment and state folder" (both modes) in
`apps/server/src/first-setup-resolution.boot.test.ts`, weaker than their names: each plants the
same fixed values as `apps/server/src/testing/planted-secrets.ts`, and none replaces a file while
the page is served.

**The tail is not only the failed start's lines** (A980 S10). It is the last 200 lines of the
current `waitron.log`, whichever process wrote them (`readLog`, `apps/server/src/start-failure-report.ts`).
Both the page and the server find the folder with `resolveLogDir`, so a refusal the running server
logged on Monday is still in the report after a start fails on Tuesday, until 200 newer lines or a
rotation push it out. That is kept on purpose, because those lines explain a stop the running server
saw, such as the trading watch's append-only refusal.

**People's names, emails and tax numbers in the tail are partly masked.** Every line the server's
logger writes (`createLogger`, `apps/server/src/logger.ts`) is serialised by `stringifyMasked`
(`apps/server/src/log-personal-data.ts`), which applies `maskPersonalData` only to a line holding a
key on `PERSONAL_LOG_KEYS` (or one plain JSON cannot serialise). `maskPersonalData` masks the
value of any key on `PERSONAL_LOG_KEYS`, at any depth, keeping the first and last character of each
piece around a fixed `***` (owner decision 2026-10-26, the S10 plan's decision 14): an email keeps them for the part before the `@`
and for the domain name, with the ending after the last dot (`m***r@e***e.test`); a name keeps them
for each word (`J***i P***g F***r`); a tax number keeps them for the whole value (`1***Z`). A piece
of three characters or fewer, and any value that is not a string, is `***` alone. A `null` or
absent value stays as it is, so "no person" still reads differently from "a person". The failed
start's report masks the same names in an `AppError`'s params (`paramsLine`,
`apps/server/src/node-entry.ts`). So a refused invitation's line reads
`{"email":"m***r@e***e.test",…,"event":"person.email_taken"}`, while the answer to the request still
carries the address to the person who typed it. The mask runs before the logger splits a line
between the container's output and the file, so `docker compose logs` shows the same masked values.
The dashboard’s Diagnostics log view reads the same files and applies the personal-field and URL
password masks to every returned row so the view also covers lines written before the masks were
added (`apps/server/src/diagnostics-api.ts`).

The receipt: before the change, the probe in the
[S10 plan](../superpowers/plans/2026-10-26-a980-s10-log-personal-data.md) found that each refusal it drove
that names a person wrote the name or email into stdout, the file and the page, and that an email
server's refusal did not, because Waitron reduces it to a code first. Its cases are now tests:
`apps/server/src/recovery-page-personal-data.test.ts` drives the real staff, profile and till routes
and the real error boundary into the real file, the captured stdout and the real page and report, each with a
control that the same tail shows the event's code and the masked value; it pins the invitation and profile
email paths as logging no address, with the relay's own reply shown holding it.
`apps/server/src/logger.test.ts` and the failed-start case in `apps/server/src/node-entry.test.ts`
pin the mask itself.

What stays visible, on purpose (the S10 plan's decisions 4 to 7 and 10):

- **The names of things**, even when staff type a person's name into one: a saved table's label, a
  device's name, the venue's name, an order's label. The one exception is a table's name for today,
  normally a booking's surname, which travels as `todayName` and is masked.
- **The venue's own legal name and tax number are masked**, because for a sole trader they are a
  person's name and DNI-based number. This is why `taxId` is a bare name on the list: it is the
  venue's. A new detail that names a person is named for whose it is (`guestName`,
  `customerTaxId`), because the list is flat across every code and a bare `name` cannot be masked
  without masking every thing's name.
- **Free text in the log is not searched**, though the report of a box that did not start also hides
  most text shaped like `name@domain.ending` there, not percent-encoded (`apps/server/src/start-failure-report.ts`). The logger's mask goes by key, never by anything shaped like an email
  address, which would also hide the user half of a URL that `redactSecrets` leaves visible.
- **Lines written before a box had the mask** stay until rotation pushes them out.

What the mask does not reach (decision 12): the frozen-process watchdog
(`packages/store/src/venue-liveness.ts`) writes its `venue.holder_frozen` line to standard error and
to `waitron.log` without a logger; its fields are ids, times and a stack of function names and
positions, which is a reading of the code, not a run. `console.warn` diagnostics reach only the
container's output. The command-line tools print an error's details on their own terminal.

The guard `scripts/personal-log-params.test.ts` fails when it finds a person-named field that has
neither a mask nor a documented exception. It also reports unreviewed registry types, unreadable
registry entries and unreadable spreads. The test header defines its limits.

- The guard judges names against a word list, so a generic key such as `to` passes. A documented
  exception for a code and key applies at every depth.
- The guard reads static keys in registry entries and inline log fields, including quoted keys.
  To find log calls it reads any call with a third argument written as an object and either a
  literal log level first or a quoted dotted name second. Other calls with that shape are read too.
- TypeScript supplies keys from spreads inside inline log fields and direct `AppError` details.
  It reads the keys of each union member. The four exceptions for opaque error-detail forwarding
  each name the file, code or event expression, and spread expression. The guard reviews a named
  registry type by name, including lowercase references.
- Computed property names, whole objects passed by reference, error subclasses and free text are
  outside the scan. The watchdog writes directly to the log.

### Safe mode (A2555)

The page omits **Start in safe mode** for a full disk, a refused start, a spare, a replaced box
or when no configured part can be paused. Sign in over HTTPS with an administrator’s email and
password or the master key. The box keeps the saved module settings.

**Choose what to turn on** requires **Manage boxes**. Online orders also select Waitron Cloud.
The Dashboard lists the paused parts. Tills name Cloud only when it is the only one paused.
The box keeps the working choice in `safe-mode.json` while it tries the new one. After a failed
trial it tries the previous choice once. A requested restart or another choice after startup
accepts the running choice before the two-minute check.

See `recovery-safe-mode.test.ts`, `boot.safe-mode.test.ts` and the trial cases in `node-entry.test.ts`.

### Wrong-environment recovery (A1501, 11 November 2026)

On `deployment.environment_mismatch`, **Recover from backup** and **Set up again** each open a
password page over HTTPS. **Stop** returns to the choices without recording one. A practice box
with live data shows the count of pending records when the fiscal outbox reports a positive count.
A spare (also while it takes over) or a replaced box has only **Try again**. If the host setting is wrong,
correct it. Then the box
tries again after five minutes without a page visit, report download or form submission. Over
HTTPS, an active administrator's password authorises setting the installed venue's files aside;
no sign-in session is written. The files and their old key ring stay in the set-aside folder.
Where they show, or cannot rule out, that another box took over, the box first writes its relinquishment
mark, so a later restore of its own backup still asks whether the other box is gone. A box with no `WAITRON_NODE_ID` writes none.
After either kind of Move, the browser that chose **Recover from backup** carries `?recover=backup`
through the restart. On an unclaimed box, Setup consumes it and opens **Join or recover an
existing venue**. **Set up again** opens ordinary setup.

The Move inventory derives from `STATE_LAYOUT` and `FIRST_SETUP_HOST_FILES`, keeping locks,
records, logs and spare files. An unjoined box keeps its TLS authority; a joined box sets that
authority aside too. The durable Move record is resumed before setup inspection. The server uses
the unchanged Start again guesses file under a fixed recovery UUID. Every password form on the
recovery page shares one wrong-password count, including across retries and restarts.

The entry/restart test runs three real refused boots before using the recovery page, then opens
first setup over HTTPS with the retained CA and previews an encrypted backup. The unfinished-Move page offers **Try again**, since each start resumes the recorded move. The preservation and interrupted-Move tests use
filesystem fault injection, not a physical power cut.

## Printed documents take the printer's own layout settings

A printed document never hard-codes a paper width or a QR size: it reads them from the printer it is
printing to (`paperWidth` and `resolution` on `printers`). Nothing is sent to a printer as text.
Every line is drawn on the server as a 1-bit picture and sent with `GS v 0`, one picture per line
(`EscBuilder`, `packages/printing/src/escpos.ts`): 30 dots tall, or 60 for a double-size line, which
draws each letter twice as wide and twice as tall on half as many columns (`textBandHeight` and
`drawTextBand`, `packages/printing/src/raster-text.ts`). A bold line draws each letter over itself
shifted one dot right, kept inside its 12-dot cell (`embolden`); a bold enlarged letter is thickened
to the right by as many dots as it is times larger, inside its own cell (`emboldenEnlarged`). Each
letter is a 12-dot-wide picture from a table derived from the font Iosevka Term Bold
(`packages/printing/src/glyphs.ts`, made by `packages/printing/scripts/build-glyph-table.mjs`; the
licence ships from `deploy/third-party/iosevka/`). Large letters are not the small ones enlarged:
the table also holds every character drawn from the font at twice the size, and the digits at 3 to 8
times for the collection number (`collectionNumberRaster`), so their edges are smooth (A2363).
A table's QR label (`apps/server/src/table-label.ts`) is the exception: each text on it, however many
lines it wraps to, is one picture drawn from Noto Sans Bold. It keeps every letter that font has,
replacing only the others as `prepareText` does, and the queue's preview shows it as a picture
without reading its text. Because every
letter is sent as a picture, what prints does not depend on the character tables a
printer holds. Outside the calibration ruler page, a line's picture is as wide as the printer's dots
across for its paper width and resolution, 360, 384, 512 or 576 (`textGrid`,
`packages/printing/src/layout.ts`, which says where
each number comes from; 576 is unmeasured), and its text sits on a grid of 30 columns on 58mm paper
and 42 on 80mm whatever the resolution, centred in the picture. Text is passed through `prepareText`
before it is measured, which turns a character the table cannot draw into a fixed replacement, the
same character without its accents, or `?`, and through `wrapText`/`labelAmountLines` before it is
printed, so one character is one column, or two on a double-size line. Receipts (the printer test page among them, through `formatReceipt`)
and category sales pages also set the printer's print area to the picture's width
(`printArea`, `GS L` and `GS W`). The calibration ruler page
(`apps/server/src/test-page.ts`) is the exception to both: whatever the printer, it sets a print
area of 576 dots and draws its captions 360 dots wide. Whether a job made of pictures still needs a
print area has not been measured. The fiscal QR is a raster image too, its dot size chosen per
receipt by `chooseQrDots` for the largest fitting size at most 40mm, reaching 30mm where the grid
and paper allow it, including its blank border when checking the paper width — never the printer's
own built-in QR command, which cannot be sized this way. The feed, the cut and the drawer pulse are
printer commands, not pictures.

The print preview shows the job's own pictures, and the text it reports is read back from them
(`apps/server/src/print-job-preview.ts`, through `readRasterText` in
`packages/printing/src/raster-text.ts`, which matches each 12-dot cell against the glyph table and
its bold form, and each whole cell of an enlarged line against the pictures at that size, refusing a
line with ink outside its cells; a receipt's dividing line, a bar 2 dots thick across the
text grid (`drawRuleBand`), reads as a dash in every column). A
test reads a payload's printed text the same way, with `printedLines`
(`apps/server/src/testing/decode-ticket.ts`), which fails the test when the preview stops at an
unsupported command or is cut short instead of hiding the rest of the ticket.
When characters look identical on paper, the reader returns the first match in the table.
For example, a no-break space reads as a space, and at normal size an en dash reads as a hyphen; at
double size those two dashes differ and each reads as itself.
A full line of em dashes reads back as em dashes because its bar sits one dot below the
centred dividing line. Built in #367; the QR size rule and the calibration wizard in
#689; text drawn as pictures, and the wizard's character step removed, in C107 (2026-10-01).

## Resolve live content and receipt snapshots separately

Live menu text uses enabled content languages and their configured default. Stored order and
sale descriptions contain receipt-language keys, so that filter can hide every recorded name when
receipt and content languages differ. Snapshot displays may fall back to a stored nonblank value;
they never rewrite the record. Regression: `packages/shared/src/content-languages.test.ts`,
“keeps a receipt-only name visible when the content default is absent”.

### Country names need the receipt language even when the browser lacks its locale data

A successful `Intl.DisplayNames` constructor does not establish that it used the requested
language. A963's Chromium 156 probe returned no supported locale for `gl-ES` or `eu-ES` and
resolved their French country name to English; Node returned Galician and Basque names. The
country registry carries pinned CLDR translations for those two languages, with its licence in
`deploy/third-party/unicode-cldr/`. The till displays the country text supplied by the server's
receipt layout.

## The Waitron machine is box and servidor

The owner's words (2026-11-22): “we've been using server or box interchangably, i think we need to
change all references to use "box"”, then “box in english, servidor in spanish, not equipo”. The rule,
with the Servers page and the spare box, is in DESIGN.md:
[Device, box and printer names](../../DESIGN.md#device-box-and-printer-names).

Each guard below reads named string tables or rendered pages, and each is weaker than its name.

- `apps/till/src/i18n/box-word.test.ts` reads English only: `en` in the till's `strings.ts`,
  `helpEn` in `help-strings.ts`, and every `en` string nested in `CODE_TABLES` in `codes.ts`. It
  refuses "server" or "servers" in any case, and allows "mail server" and "the Servers page".
- `apps/dashboard/src/i18n/box-word.test.ts` reads English and Spanish: `en` and `es` in the
  dashboard's `strings.ts`; `CODE_MESSAGES` and `SET_MENU_FIELDS` in `codes.ts`; `ALERT_MESSAGES`
  (with each entry's `items`, `one` and `variants`) and `ALERT_WORDS` in `alert-messages.ts`; and
  each kind of sentence `diskStopMessage` in `disk-stop-words.ts` builds. In English it allows
  "mail server", "SMTP server" and "time server" (singular or plural, spaced or hyphenated), "the
  Servers page", and the two entries whose whole value is the page's title (`nav.servers`,
  `servers.title`). In Spanish it refuses "equipo" or "equipos" except in the entries it lists,
  each of which may hold its listed phrases meaning a staff team, a piece of equipment or the
  computer a printer is plugged into, once each; another "equipo" added to one of those entries is
  still refused.
- `packages/fiscal-verifactu/src/dashboard/box-word.test.ts` reads English and Spanish:
  `AEAT_CERTIFICATE_STRINGS` and `AEAT_CERTIFICATE_CODE_MESSAGES` in `strings.ts`,
  `CONFLICT_RECOVERY_STRINGS` in `conflict-recovery-strings.ts`, `EXPORT_GUIDE_STRINGS` in
  `export-guides.ts`, `AGENCY_TEST_STRINGS` in `agency-test.ts` and `GO_LIVE_CAUSE_STRINGS` in
  `go-live-cause.ts`. In English it allows "time server" (singular or plural, spaced or
  hyphenated), "the Servers page" and the `{server}` placeholder; in Spanish it refuses every
  "equipo" or "equipos".
- `apps/server/src/i18n/box-word.test.ts` reads English and Spanish: every export of every file in
  `apps/server/src/i18n/` and `packages/ui-core/src/email/i18n/`, walking nested objects and arrays and calling each function export once
  with placeholder arguments (a function that throws on them is skipped unread, and only the branch
  those arguments reach is read); and the visible text
  of the trust page (`renderTrustPage`, eight combinations of its inputs) and of the setup
  placeholder page in `setup-api.ts`. A value shaped like an error code is skipped. In English it allows "mail
  server", "SMTP server" and "time server" (singular or plural, spaced or hyphenated), "the Servers
  page", and an entry whose whole value is "Servers" (the guide frame's link name); in Spanish it
  allows "todo el equipo" (a Windows computer a certificate is installed on). It does not read the
  page builders' other inline words (`waiting-page.ts`, `restricted-page.ts`,
  `start-clock-waiting.ts` and the recovery page draw theirs from the tables), the guide pages'
  bodies, log lines or command-line output such as `restore-command.ts`'s.
- `packages/fiscal-verifactu/src/setup/box-word.browser.test.ts` reads English and Spanish:
  `checkVenueStrings`, `clockWaitStrings`, `firstHourStrings`, `recoveryHourStrings`,
  `promotionWords`, `fiscalSetupStrings`, and
  `MASTER_KEY_FIELD_WORDS` (`@waitron/recovery-pack`), every word of the master-key field. In
  English it allows "time server"; in Spanish it refuses every "equipo". It does not read words
  written inside a component, the series register PDF's inline sentences, or the
  offline custody tool.
- `apps/server/src/guide-box-word.test.ts` reads English and Spanish: the text of every user guide
  page in `apps/server/src/guide/en/` and `apps/server/src/guide/es/`. In English it allows "mail
  server", "email server", "SMTP server" and "time server" (singular or plural, across a line
  break or hyphenated), "the Servers page" or "its Servers page" (with or without the page name in
  bold), `**System → Servers**`, the `# Servers` title, `servers.md` link targets and `{#id}`
  anchors; a bold `**Servers**` with no "page" after it is refused. In Spanish it refuses "equipo"
  or "equipos" except the phrases it lists per page, each meaning a staff team or a piece of
  equipment and each allowed once; a phrase the page no longer holds fails the run. It does not
  read "caja" (a till, and in places the box), nor any other way of naming the box.
- `apps/setup/src/i18n/box-word.test.ts` reads English and Spanish: `en` and `es` in setup's
  `strings.ts`, and the `en` and `es` tables of `initialOwnerStrings` and `initialSetupStrings`. In
  English it allows "mail server" (singular or plural), every "Servers page" (a link's name, "the
  Servers page", "the main box's Servers page") and the menu paths "System → Servers" and "System, then Servers"; "Open
  Servers" with no "page" is refused. In Spanish it refuses every "equipo". It does not read words
  written inline in setup's screens.
- `packages/recovery-pack/src/i18n/box-word.test.ts` reads English and Spanish: `PACK_WORDS` and
  `PART_WORDS` in `pack-words.ts`, nested tables included, calling each function once with sample
  arguments, so only the branch those arguments reach is read. It refuses "server" in English and
  "equipo" in Spanish with no exceptions.
- The box-word case in `apps/print-agent/src/setup-page.test.ts` reads English only: the visible
  text of the print agent's setup page before joining, locked by its environment, unable to reach
  the box, refused by the box, out of touch, printing, on the venue's spare, and the answer to a
  setup request while locked. It refuses "server" with no exceptions. It does not read the agent's
  logs or other output.
- The box-word case in `scripts/box/installer-presentation.test.mjs` reads English and Spanish:
  every value of `INSTALLER_WORDS` in `scripts/box/i18n/installer.mjs`, refusing "server" in
  English and "equipo" in Spanish with no exceptions. It does not read the box scripts' other
  output.

**The spare box's name.** "servidor de reserva" on the Dashboard: watcher, 2026-12-24; the English
name and the
other surfaces: lane B, A2380. Three guards above also check that name, in all five
languages: the dashboard's in `catalogues`, `CODE_MESSAGES`, `ALERT_MESSAGES` and `ALERT_WORDS`, the
server's in the texts its box check reads, and the guide's in every page. They refuse only "servidor
en espera", "servidor de recanvi" and "standby" (the dashboard's looks for "standby" in English
only), so any other wrong name passes.

Apart from the rendered pages and the function calls named above, none of them reads words written
inline in a screen, a component or any other message function (setup's screens, the sentences `codes.ts`'s `codeMessage` builds inline among them), emails other than
those in `apps/server/src/i18n/`, another module's dashboard strings (`packages/*/src/dashboard/strings.ts`
other than fiscal-verifactu's), or the name tables in the dashboard's `domain.ts`. None of them reads Spanish "caja", so a "caja"
meaning the box passes every guard.

## Backup location and Point of Sale

The owner's words (2026-12-02, on #4933): “what do we mean by your "bucket". that's quite a techy
term. could we replace it with "backup location" or "your backup"? Till -> Point of Sale”. The
owner answered "yes" to the watcher's reading, recorded in the A1796 plan
(`docs/superpowers/plans/2026-12-03-a1796-plain-backup-and-pos-words.md`); its word table settles
the Spanish and Catalan forms.

On 2026-12-12 (A2024), the owner chose `/app/` and "Waitron" for the device app. The install
manifest, page title, and offline page use "Waitron". Setup and guides keep the existing Point of
Sale labels, including links beside Dashboard.

The bucket case in each guard below reads named string tables or pages, and each is weaker than its
name.

- `apps/setup/src/i18n/box-word.test.ts` reads the tables its box check reads, plus the `ca-ES`
  and `ca-ES-valencia` catalogues in setup's `strings.ts`, `initialOwnerCa`,
  `initialOwnerValencia`, `initialSetupCa` and `initialSetupValencia`. It refuses the whole words
  "bucket", "buckets", "contenidor" and "contenidors", in any case, and allows only "bucket name",
  "nombre del bucket" and "nom del contenidor".
- `apps/dashboard/src/i18n/box-word.test.ts` reads the English and Spanish tables its box check
  reads. It refuses "bucket" anywhere, inside a longer word too, and allows `{…}` placeholders,
  "bucket name" or "bucket names", and "nombre(s) de(l) bucket(s)" with or without "los". It reads
  no Catalan or Valencian.
- `apps/server/src/i18n/box-word.test.ts` reads the texts its box check reads. It refuses the whole
  words "bucket" and "buckets" and allows only "bucket name" and "nombre del bucket".
- `apps/server/src/guide-box-word.test.ts` reads every English and Spanish guide page. It refuses a
  line holding "bucket" anywhere, inside a longer word too, and allows "bucket name" and "nombre del
  bucket" (also across a line break), `{#id}` anchors and link targets.
- `packages/recovery-pack/src/i18n/box-word.test.ts` reads `PACK_WORDS` and `PART_WORDS` in English
  and Spanish, as its box check does. It refuses the whole words "bucket" and "buckets" and allows
  only "bucket name" and "nombre del bucket".

Each allowed phrase must be whole, so "bucket namespace" is refused. Each guard has a case showing
that "bucket namespace", and a sentence holding the field's name and another "bucket", are still
refused. None of them reads words written inline in a setup or dashboard screen or component.

## The till's screen of tables is Tables and Mesas

The owner's words (2026-12-07, on the question raised by #5444):
"Fix the floors table confusion then land", then, asked which single name the till should use for
its screen of tables, "Tables / Mesas". The dashboard's **Floor plans** page keeps its name, and
zones keep their own names.

Each guard below reads named string tables or pages, and each is weaker than its name.

- `apps/till/src/i18n/tables-word.test.ts` reads `en` and `es` in the till's `strings.ts`, `helpEn`
  and `helpEs` in `help-strings.ts`, and every `en` or `es` string nested in `CODE_TABLES` in
  `codes.ts`. It refuses the whole words "floor" and "floors" in English and "sala" and "salas" in
  Spanish, in any case, and allows only "se prepare la sala", which names the room. It pins the
  Back label (`tab.floor`), the title, a table zone's **Kind** in **Zones on this device**, and
  both "Back to Tables" labels (`action.back_to_floor`, `drawer_close.back_to_floor`) to the new
  words. It does not look for Spanish "plano", which also names a table layout, and it refuses
  "Floor plans", the dashboard page's name, in a till string.
- The screen-of-tables case in `apps/server/src/guide-box-word.test.ts` reads every English and
  Spanish guide page and refuses only the old bold label, `**Floor**` in English and `**Sala**` in
  Spanish; the old name written in plain text passes.

Neither reads words written inline in a till screen or component, nor the sentences `codes.ts`'s
message functions build inline, nor the dashboard's or another module's strings.

## Unsaved changes: shared close interception, owner-provided draft comparisons

Use the shared registry for staged modal, page and credential input, including the supervisor's
keypad PIN. Sign-in screens register nothing (design-system.md, "Protect an edited dialog
before closing it"). The Staffing block window has its own draft inside the season or special day
(see `staffing-season-painter.unsaved.test.ts`). The application shells share one confirmation and accepted-history adapter. Use `beforeClose`
with a scoped ui-core coordinator request and `requestClose(reason)`
for voluntary dismissal. An explicit Cancel uses `"cancel"` and restores its selected drafts
without asking. Close, Back, Skip and switching actions use `"navigation"`; Escape and an existing
backdrop action still ask. Commit the exact submitted snapshot after a successful write, before
refreshing. Use `closeAfter("saved" | "security")` for success or forced teardown; forced exits
also invalidate the coordinator's pending decision and clear sensitive owner values.

Keep `beforeClose` stable for each editor identity. A Discard restore rerenders the form;
`WtDialog.requestClose` rejects an approval if its guard changed while awaiting the answer.
The adjustment-reason modal's Keep/Discard browser cases first failed at retained editors with
an inline guard, then passed with one guard captured per editor (2026-10-06).

The dialog tests exercise real Escape, repeated requests, reopening, disconnect/reconnect and
late native close reports. Closing and reopening twice before queued reports were delivered
produced two `wt-close` events in the new consecutive-opening test before the report-generation
check. The confirmation tests cover Keep/Discard, silent abort, keyboard focus, tokens and axe in
both themes; the integration suite exercises a retained edited field at phone and desktop widths
with EN/ES copy. Those shared-component checks do not establish protection in an unwired app form.

A leave request scoped to a screen sees a nested editor only through the registry's parent
relationship. The table-order line picker receives its screen as `draftParent` through the basket.
On 2026-10-18, the enclosing-leave case in
`apps/till/src/screens/till-table-order-screen.preview-unsaved.test.ts` found no question for a
staged note before that link was added. Removing the picker's parent registration in an
independently installed checkout failed the same assertion; restoring it passed the suite.

Each connected application shell owns one `LeaveController`; resolve its coordinator from a
contributed form with `leaveCoordinatorFor(element)` (`@waitron/ui`). A disconnected shell
releases its drafts and pending confirmation. A forced session exit calls `forceReset()` before
tearing down the session's forms; an asynchronous logout may call it after disconnect as well.
A renderer answer is tied to the question it rendered, so a removed renderer cannot answer a
later question. Behavioral cases: `packages/ui/src/leave-controller.test.ts`, and the application
renderer/security cases in each shell's suite.

The Unit form compares its trimmed translated request body, preserving translations it does not
show and invalid precision input. A Related Unit registers under its Product, and its successful
write commits the child before the Product accepts the new unit id. The Units screen commits
before its lookup refresh. Behavioral cases: `product-forms.unsaved.test.ts` and
`unit-owners.unsaved.test.ts` under `apps/dashboard/src/`. Category colour selection submits
immediately and remains exempt.

_Historical implementation checkpoints, 2026-10-06: the modal receipts below describe the
tree when measured. Their pending-rollout wording is superseded by the dated owner audit;
whole-branch review and current-head CI still decide delivery._

On the W69 implementation branch, extras/options list forms register their normalized submitted
values and ordered rows. Their Product-related forms name the Product as their parent; the option
label names its list. List writes commit before a refresh or attaching a new list to the Product.
A label save commits that child before updating the list draft. Focused cases are in
`apps/dashboard/src/widgets/modifier-forms.unsaved.test.ts` and
`apps/dashboard/src/screens/modifier-owners.unsaved.test.ts`; other audited owners remain pending.

Menu and section metadata forms use that registry on the W69 branch. Their snapshots contain the
trimmed internal name and translations, image id and colour. Refusals retain the draft; successful
menu and section writes commit before closing and refreshing. The Section owns the image picker's
ancestry so a scoped leave can see staged image-name edits. Focused browser cases:
`apps/dashboard/src/widgets/section-details-form.unsaved.test.ts` and
`apps/dashboard/src/screens/menu-details.unsaved.test.ts`. Other modal owners and page navigation
remain part of the rollout.

On the W69 branch, Add-to-menus and section Add products register their selected ID sets.
Search/category filters do not author a write and stay exempt. Section additions commit before
closing and refreshing; each accepted placement is removed from its pending destinations, so a
partial refusal retains only the failed choices. Keep the placement dialog's own close event
available to its screen's focus return; nested close events cannot dismiss that owner. Cases:
`apps/dashboard/src/widgets/menu-selections.unsaved.test.ts` and the existing Menu/Menu
screen suites. Other audited owners remain pending.


_2026-10-06: W93 #1287 retired named layout dialogs and their screen-level W69 hooks.
The following receipt describes the earlier tree. The retained member-list widget has no production
screen consumer after W93; Device Home Page display writes remain exempt, with success/refusal
cases in `apps/dashboard/src/screens/menu-details.unsaved.test.ts`._

_2026-10-07: A299 deleted that member-list widget and `member-replacement.unsaved.test.ts` with it,
so the member replacement the receipt below describes no longer exists._

Member replacement and layout names also use the registry on the W69 branch. A replacement's
Cancel requests leave for its pending choice; a layout name's Cancel/native Escape requests leave
for its trimmed name. Successful acceptance commits the submitted value; newer input remains
compared with that value. Include menu still writes on selection and is exempt. Focused receipts
(2026-10-06): `pnpm --filter @waitron/dashboard exec vitest run
src/widgets/member-replacement.unsaved.test.ts src/screens/menu-layout.unsaved.test.ts` ran
21 cases in Chromium, including immediate Include menu success/refusal and late layout results. Deleting the
replacement Cancel request, either change notification, either submitted-value commit, replacement
identity disposal or the layout dialog gate in an installed disposable candidate made its selected
assertion fail; restoring the candidate ran all 19 cases successfully.

A completion belonging to a departed layout still releases its write's busy state before ignoring
the stale form result. The two departed-layout cases reproduced a stuck busy flag when that
release followed the identity check; each failed at the new view's disabled editor. Moving only
that release before the check made both pass, and each installed-candidate deletion failed again.

### Register retained scopes before reconciling a fresh snapshot

**2026-10-13, A506-5:** the real week is read-only and both cases below were deleted with its per-date editors; the account is historical.

**2026-10-13, A506-7:** the real week is gone, and `opening-hours-date.unsaved.test.ts` with it.

**2026-10-13, A506-8:** the zone week editor is gone too, and `opening-hours-zone-week.unsaved.test.ts`
with it. The season painter judges a refresh by its saved baseline, not its draft scope; its case is "keeps an edited day when a fresh
model arrives before the painter, put back on the page, has updated" in `season-painter.unsaved.test.ts`.

**2026-10-14, A506-9:** the day editor (`opening-hours-day`) and the special day dialog are gone, and
`opening-hours-day.unsaved.test.ts` and `special-day-dialog.unsaved.test.ts` with them. The
special-day painter that replaces both judges a refresh, and the clock revision a save sends, by its
saved baseline, not its draft scope; its cases are "keeps an edited day when a fresh model arrives
before the painter, put back on the page, has updated", "keeps an edited day when another manager's
change to the stored day lands while the painter is off the page" and "an edited day keeps the clock
revision it was painted under when a fresh model arrives while the painter is off the page" in
`special-day-painter.unsaved.test.ts`.

On A366 slice 2 Task 22 (2026-10-09), both real-week editors disposed their per-date scopes on
removal. A fresh department or zone object supplied before reconnect's first update then looked
clean, because the scopes had not been registered again. Reconciliation replaced the staged
ranges before the new scopes could protect them.

The two `keeps a real-date draft when a fresh snapshot is supplied before reconnect scopes
register` cases in `opening-hours-date.unsaved.test.ts` and
`opening-hours-zone-week.unsaved.test.ts`, under `packages/venue-service/src/dashboard/`, first
failed at the retained end time: the department returned 16:00 and the zone 14:00 instead of the
staged 17:00. Registering scopes from the retained baselines before checking the incoming source
made both pass. Reconciliation registers again after a clean reseed so a newly own-hours date
gets its own scope. The dirty comparison remains `saveActionState(scope)`; no separate comparison
or cached dirty flag decides whether a snapshot may replace the draft.

### Staff drafts commit independently of invitation commands

On the W69 branch, Add/Edit staff register their normalized submitted details. Edit additionally
compares role and status. A same-person summary refresh leaves the draft in place; replacement
with another person disposes its scope and pending question. Cancel/native Escape use the shared
leave request, and a pending write disables dismissal. A successful details write commits its
submitted snapshot before refresh; newer input remains compared against that snapshot. An
invitation resend does not save the details and leaves an edited form open.

Focused receipt (2026-10-06): `pnpm --filter @waitron/dashboard exec vitest run
src/widgets/person-edit.unsaved.test.ts src/screens/staff-edit.unsaved.test.ts` ran 20 cases in
Chromium, including staff reset/suspend command exemptions. The full staff family ran 163 cases
across 10 files. In an installed disposable candidate, deleting the Cancel route, Escape gate,
change notifications, submitted commit, newer-input check, host busy binding, save identity check,
refusal identity check or resend identity check made its selected assertion fail. Restoring the
candidate ran the 20 cases successfully. Late successful/refused save or resend results for a
different person do not mark or commit the currently edited person's form in these cases.

The current Staff screen's reset/suspend dialogs contain no credential-entry fields. The audit's
earlier staff credential-subform description is superseded; Profile owns its password/PIN/TOTP
inputs. Its modal forms are wired on W69; the page/navigation rollout remains pending.

Profile registers each detail/credential editor after its defaults. It commits the submitted
snapshot before refresh and retains later delivered input. An authenticator's setup registers at its
code window; recovery-code output needs no scope, nor does an action that starts with no window. A successful Google proof disposes its scope
before redirect, and disconnect clears sensitive input/output and invalidates in-flight replies.
Focused command: `pnpm --filter @waitron/dashboard exec vitest run
src/screens/profile-screen.unsaved.test.ts src/screens/profile-screen.test.ts`. Outer Profile
navigation remains separate Task 5 work.


### Guarded history writes and forced draft teardown (W69, 2026-10-07)

Every app-owned history write uses the shared navigation guard when one exists. A direct
`replaceState` changes the browser URL without changing the guard's accepted URL; a later
`UrlStateController.write` can restore a query parameter that the direct write removed.
Query removal travels with the controller's path replacement in one guarded write. A direct
`pushState` copying the current state also copies its position tag; route links therefore use
`navigationGuardFor(window)?.write(...)` and reserve direct history writes for their unguarded
fallback. Unknown positions start a new epoch before old indices can imply a traversal distance.

`forceReset()` retires draft handles. A sensitive form retained across that boundary must rebuild
or register a new scope before accepting fresh input. Regression
receipts are in the dated W69 audit; `navigation-guard.test.ts`, `url-state.unsaved.test.ts`, the
menu/login shell cases and the venue-operations Hours case exercise these behaviors.


### Preserve the selection when normalising a typed decimal

Keep the native selection when converting a decimal mark during input. On 2026-10-07, A284's
real-Chromium EN/ES caret cases in `packages/ui-core/src/components/wt-input.test.ts` and
`packages/ui/src/components/wt-price-input.test.ts` failed with position 5 where 3 was expected,
after typing the other mark in the middle of `12.50`. The commands were
`pnpm --filter @waitron/ui-core exec vitest run src/components/wt-input.test.ts -t caret` and
`pnpm --filter @waitron/ui exec vitest run src/components/wt-price-input.test.ts -t caret`.
The shared `readDecimalInput` now saves the selection, writes the displayed string and restores
that selection before the component's redraw. The focused suites then passed 86 and 106 tests.


### Classify numeric fields through their checks and wire conversion

Before leaving a numeric field outside decimal support, try a fraction through its submission.
On 2026-10-07, `device-profiles-screen.ts` labelled its timeout state as whole minutes, but the
native-input positive control submitted 150 seconds for 2.5 minutes. In the same run,
`pnpm --filter @waitron/dashboard exec vitest run src/screens/device-profiles-screen.test.ts -t 'decimal input inactivity'`
reported four failures and one pass: comma entry, Spanish display and ambiguous-text refusal
failed, while English dot entry submitted 150 seconds. Decimal mode and the shared parser now
handle the field; the full screen family passed 138 cases, including its unchanged blank and
non-numeric clearing checks. The numeric minute state and seconds conversion are retained; bad
numeric text is a separate draft field, included in snapshots, restoration and the form's checks.


### Currency measurements and resize notifications (A407)

When a measured sign changes a field's padding and width together inside its resize observer,
a surrounding table can resize during that delivery. A407 separates these updates: padding
reserves sign space immediately, while field-width growth waits for an animation frame. Initial
measurements are batched in a microtask, with every width read before any field is written.
The EN/ES watched-container cases in `packages/ui/src/components/wt-price-input.test.ts`
failed against main `c7624e1b4396fe6123cdbe26487b3b06134e6bc0` on Chromium's
"ResizeObserver loop completed with undelivered notifications" message.

The 2026-10-08 instrumented phone-price experiment observed a currency callback increase its
field from 141.4375 to 150.109375 px and a subsequent scroll-area notification reduce its height
by 17 px in that delivery. It does not establish that either size was painted or that a permanent
loop existed. The earlier eight-suite menu/Preview/prices/navigation run passed 630 cases
without that warning; its EN/ES light/dark screenshots were inspected at measured 390/1280 px.
These results covered those fixtures, not every resize observer.

The first review found that waiting two frames hid a spacing regression. A later native observer
saw a newly revealed sign measure 8.671875 px while its reserved padding still held 0; the same
probe passed against the original implementation. The revised EN/ES tests check actual sign and
input-content geometry at the first visible delivery and after increasing the font. A separate
mount test intercepts real geometry reads and detects a width write between rows' measurements.
It failed with 38 interleaved reads before batching. The focused revised UI/axe command passed
155 cases. The retained timing probe at 400 fields recorded 23/23/19.2 ms after batching,
compared with 103.9/88.4/66.6 ms for the first candidate and 18.2/14.3/14.2 ms for the original
code in earlier runs. These local mounting measurements do not establish a real menu's delay.

Removing immediate padding failed four first-delivery hidden/font checks; interleaving initial
measurements and writes failed the row-mount check. Removing the stale-target guard failed the
currency-removal check on an uncaught null-parent write. Removing both frame cancellation and
the target/connection guard failed the disconnect check: reserved width changed from 8.671875
to 24.5625 px after removal. Restoring the candidate passed 119 price-field cases. The combined
disconnect control does not prove each safeguard independently; neither does it establish that
every queued callback in every component is cancelled. The revised review ran 396 seconds and confirmed warning removal in two additional watched-wrapper
arrangements. Its scaled-ancestor/currency-part-padding probes found initial geometry different
from the later observer content box. No matching app/package TypeScript/CSS consumer was found
with `rg -n 'part\(currency\)|transform:\s*scale|zoom:' apps packages --glob '*.ts' --glob '*.css'`.
The initial measurement assumes no inline sign padding/borders or ancestor scaling; a consumer
adding those styles needs a consistent measurement box. A consumer overriding the amount to
`width:auto`, or moving a field during notification, still produced warnings on both base and
candidate in the review probes. This fix's warning-free receipts do not cover those arrangements.
A407 landed as #1432 on 2026-10-08, after the normal push gate and final-head CI, licence
and CodeQL workflows completed successfully. The measurement limits above remain.


### A toolbar without search keeps its trailing controls together

The A462 whole-branch review (2026-10-10) measured Preview's Expand all at 448–540 px in a 1000 px toolbar. Both the retained end group and an empty search group had an automatic leading margin, so they split the free space. The base-file control put the button back at the trailing edge. The final shared table keeps an empty search group out of flex layout, preserving its slot for later assignment; a chooser without search sits beside the end controls rather than taking another automatic margin. The four no-search trailing-control cases in `packages/ui/src/components/wt-data-table.test.ts` check phone/desktop with and without a chooser; the Preview visual cases check its actual trailing edge.

### A committed drawer claim gets one delivery attempt

Documents can retry after a failed send or an expired claim, accepting a duplicate when a
completion report is lost. A drawer pulse cannot use that policy: a rejected write may already
have opened it. `claimPrintJobs` hands out one job per pull and admits a drawer only while it is
queued. Before handing out a job, it ends queued drawer commands that have waited 30 seconds,
including those on disabled printers. A drawer claim with no result after the 60-second lease ends
with an explicit unknown outcome. Neither can be resent or reclaimed; attempts and claim ownership
are retained, and a late result is ignored once the claim has ended. These checks run on the next
claim pass, not on queue reads, and cannot recall a payload already handed to an agent. A failed
drawer report retains its actual failed-attempt count. If another opening is needed, request it
through the normal permission and audit path. The claim must commit before transport.

D1's 2026-11-08 notice uses the latest drawer job for the device's assigned drawer, through the
equipment read. It hides while the printer is inactive or no longer has a drawer. Its manual-open
button uses the existing permission and supervisor path, refreshes after success and refuses a
second in-flight request. The notice waits for an agent's next claim pass to settle an aged job;
the read does not settle it. `device-equipment-api.test.ts` runs real expiry and audit paths and
the unavailable/usable transitions. Its query-plan case checks a fixed SQL shape, not the source
query: `(printer_id, kind)` avoids sorting printer history. The supplemental review measured the
old read at 127.59 ms over 200,000 synthetic jobs; dropping the new index fails the plan case.

A517's real-store cases in `packages/printing/src/runtime.aged-batch.test.ts` reproduced duplicate
unsent document and drawer tails after aging the tail's claim, and duplicate drawer pulses after
a lost report or uncertain send. The remote-agent cases in `apps/server/src/print-api.test.ts`
exercise the real client, agent loop and mounted routes while the first transport waits behind a
promise gate. They compare emitted bytes, not just claim counts. No suite here measures the
throughput of a physical printer.

The single-job default runs the agent's inventory and pull cycle for every job. It prevents a
leased but unsent tail without a heartbeat or a new send-admission protocol. It costs more cycles
than a batch; physical throughput remains unmeasured. Failed tickets keep creation order within
their printer, while eligible work at other printers can pass that printer's failed queue.
Invoice receipts keep their separate eligibility checks in both the pull and that ordering.


## Root instruction receipts retained on 2026-10-14

These excerpts retain the measurements, mechanisms and guard limits from the root
`CLAUDE.md` before A583 moved their detail here. They do not change the rules.

### Cash-drawer guard coverage

Guards, weaker than the rule: the
drawer cases in `apps/server/src/receipt-print.test.ts`, `apps/server/src/till-api.receipt.test.ts`
and `apps/server/src/bill-payments-api.test.ts`, the `device.cash_not_allowed` cases in
`apps/server/src/till-api.fiscal-sale-paths.test.ts` and `bill-payments-api.test.ts`, the cash
refund case in `apps/server/src/till-api.profile-actions.test.ts`, the calibration case in
`apps/server/src/print-api.test.ts` and the drawer resend refusal in
`packages/printing/src/outbox.test.ts` — each holds only the routes or functions it names, and
nothing stops a new route queuing a `drawer` job without `drawerPrinter` or taking cash without
`assertTakesCash`.


## A clock refusal belongs to its signed-in orientation

A clocking refusal can describe one person's admission or open shift. Keep the disabled clock
state only for that signed-in orientation; a new successful sign-in starts a fresh own-state read
when the boot flag and profile action permit it. The server checks that person's admission again.

Measured2026-10-14 in real Chromium: `pnpm --filter @waitron/till exec vitest run
src/till-app.clock.test.ts -t 'a clock refusal for one person' --reporter=verbose` first failed
because the next admitted person's Clock in page was missing. Resetting the refusal flag during
sign-in made that case pass; it also checks the next person's successful clock entry.
The separate module/profile-disabled cases retain their no-request assertions.

## Check a phone screen's content width after opening its detail

A document can keep the viewport's width while a scrolling panel clips wider content. Check the
visible fields and actions against their containing panel, with a long selected name. The attendance
screen's phone cases in `apps/dashboard/src/screens/attendance-corrections-screen.test.ts` cover this
shape. Its single-column grids use `minmax(0, 1fr)` so the selected worker's name cannot impose an
intrinsic minimum on the whole column.

Measured during A10-4 visual qualification on 2026-10-15: a 390-pixel viewport kept a 390-pixel
document, while the day screen's 310-pixel container held a 426-pixel column. The long-name cases
failed in both themes, then passed after changing the grid tracks. A short-name fixture passed
before the fix and did not reproduce this case. The command was `pnpm --filter @waitron/dashboard
exec vitest run src/screens/attendance-corrections-screen.test.ts -t 'phone content width'`.


## Keep a comma-separated CSS selector group together

Before inserting a rule, read the whole selector group. A new italic rule in A668-3 split the
existing product/variant cell group and accidentally included the product cell. The allergen badge
tests passed while a new probe measured an italic product name. The cell group retains its shared
`display: block` rule.

Measured 2026-10-16, with the test name used then: `pnpm --filter @waitron/dashboard exec vitest run
src/widgets/product-list.test.ts -t 'shows inherited allergen badges'` failed three cases with
`italic` instead of `normal` before the selector correction. The assertion lived in
`apps/dashboard/src/widgets/product-list.test.ts`, under **A668 effective allergen cells**.

A1570 replaced the italic badge with muted ink. The renamed “uses muted ink for inherited allergen
badges” test checks that the badge uses the muted token and the product name uses its own colour.

## Kitchen paper reads its language at render time

Kitchen frames and collection-number captions use `readKitchenLanguage(tx)`, reading the saved
content default in the rendering transaction. The saved default's whole tag, then each shorter
form of it, selects the first language `KITCHEN_TICKET_WORDS` has wording for, ignoring case;
anything else, or no saved setting, selects English. The reader returns a matching supported
regional locale, preferring the taxpayer's country when there is more than one match. Lists use
that full locale; wording tables still select by language. The three common kitchen rendering roots read once
before their item and printer loops; whole-portion corrections share the language and items read
for notice folding. The collection path reads after its policy and printer gates.
They need no browser refresh or server restart. A language save enqueues nothing.

A fresh kitchen ticket from the till uses current frame words, the published allergens of each
dish and extra and the matching frozen allergy translation while keeping recorded names and
instructions. Print queue lays out a saved document for the chosen roll, even when the roll
changed on the original printer. It keeps the language and details saved with the job.
See `apps/server/src/print-job-reprint.ts` and `print-job-document.ts`.

Unit-map selection keeps
`cfg.locale`, the venue's display language (`readVenueLocale`); payment-slip words, dates and amounts use the sale's receipt language, or, before there is a sale, the order's, else the venue's receipt language. Boundary
checks live in `kitchen-print.language.test.ts` and `kitchen-language.boundaries.test.ts`.

## What an open till keeps current

A signed-in till keeps two things it has read, and asks `/api/menu-state` every 15 seconds
(`POLL_MS`, `apps/till/src/state/menu-state-poll.ts`), for the counter's zone and the zone of the table whose
order is on screen once it has opened (`#menuPoll`'s `zones`), whether either moved. A held menu of any other zone is checked only when a
table in it opens. The poll starts at
sign-in (`enterSignedIn`, `apps/till/src/till-startup.ts`).

**Each zone's menu.** `TillMenuOffers` (`apps/till/src/state/till-menu-offers.ts`) keeps the menu of
every zone the till has read. A table in a zone already held shows that menu at once and sends one
`/api/menu-state` check for the zone (`TillTableOpening.openTable`,
`apps/till/src/state/till-table-opening.ts`). The answer goes to
`TillMenuOffers.onMenuState`, which reads the whole menu again only when the
published versions, the service state or `liveFields` moved; `unavailable` (sold-out dishes and
options) is applied in place. `liveFields` digests the current course and reporting category
of each dish, variant and extras item, plus deleted modifier-list identities
(`liveFieldsDigest`, `packages/menu/src/menu-document.ts`); without it a dish moved to another
course would not be noticed. The held menus are forgotten on every start (`boot`, which a server
switch runs again) and when the till is given a new `api`. Two limits:

- A held menu's sold-out marks are as of its last full read until the check sent at the open
  answers, or, if that check fails, until a later poll does.
- Its department name is not checked; it changes only at the next full read of that zone.

Pinned by `apps/till/src/till-app-open-table.test.ts`, under "A768 a held zone's menu" and "A768 a
moved course or category is read again", and on the server by "menuState and listZoneOffers name
the same live fields, and both move when a dish changes course"
(`packages/venue-service/src/operations.test.ts`).

**The start read.** `GET /api/till` answers `completeTillSetup` (`apps/server/src/till-setup.ts`) plus
`servers` and `membership`, and `setupRevision`, a hash of every field but those two (`setupRevisionOf`).
`/api/menu-state` names the same revision. When a poll names one the till has not applied,
`noteSetupRevision` reads `/api/till` again and `applyVenueSetup` applies the venue's values.
A signed-in till whose menu check has no zone to ask about, and a kitchen screen in device mode,
read `/api/till` itself every 15 seconds (`followSetup`) and apply it the same way when its
revision moved. Kitchen displays also check setup on changes in the menu subscription group.
A box of another kind of venue than the page's first setup read gave refuses the read
(`session.venue_changed`), and the page reloads at once, even with an order open or a request out.
The venue's values are:
receipt languages and invoice language, venue name and tax id, onboarding intent,
courses, card provider, card readers and the default reader, tips, the simplified-invoice
limit and full invoices, the area's takeaway VAT rates, and an open Cloud emergency entrance's address. Those entrance facts are retained across failed reads and sign-out, and cleared on a server change; the PIN-screen poll does not refresh setup. Every read of the setup is numbered when sent, and an answer is skipped
once a read sent after it has been applied, or has answered with the revision already applied. A draft line keeps the course it was given, name
included, after a refresh deletes that course. `themeHash`, the hash `/api/theme` answers for
the theme in use, is in the answer and moves `setupRevision` when the theme in use changes, is
saved with new choices, or one of its logo's images is reframed or replaced in the library.
`applyVenueSetup` hands `themeHash` to `followVenueTheme`
(`packages/ui/src/venue-theme.ts`), which fetches `/api/theme` and replaces the venue's sheet when
it differs from the one applied, and each poll asks again once, however many zones it reads, so
a failed fetch is retried on the next poll; pinned by "A841 the till follows the theme in use" in
`apps/till/src/till-app-setup-refresh.test.ts`. A handheld's or cash register's bar (`till-shell`) and the sign-in
screen (`till-lock-screen`) name the logo, as its alt text, by the start read's venue name
(`issuer.venueName`), and take the logo itself from the venue theme state (`VenueLogoController`,
`packages/ui/src/venue-theme.ts`), so it follows `themeHash` as the colours do. The till fetches `/api/theme` from the server its
`ServerRouter` currently follows (`apps/till/src/main.ts`), so after a move the next `themeHash` it
is handed that differs from the applied one fetches the new server's theme; pinned by
`apps/till/src/main.theme-server.test.ts`. The logo addresses in that answer are paths
(`/media/renditions/…`, `apps/server/src/venue-theme.ts`); the till hands its `ServerRouter`'s
current server to `setMediaServer` (`packages/ui/src/media-server.ts`) at start and on every
`server-changed`, and `wt-venue-logo`, the menu's pictures (`liveMediaImage`, `watchMediaImage`) and
the receipt preview's logo prefix a `/media/…` path with it, so they load from the server the till
follows; pinned by `apps/till/src/main.media-server.test.ts` (the lookup and a picture after a
move), `packages/ui/src/live-media-image.test.ts`, `packages/ui/src/components/wt-venue-logo.test.ts`
and `apps/till/src/screens/till-ticket-view.presentation.test.ts`. The dashboard never sets it, so its
paths stay on the page's own server.

The till's setup read picks up tips from the payments settings and the active practice provider
from the running server. The setup revision covers both. The simplified-invoice limit comes from
the fiscal backend at boot (`apps/server/src/boot.ts`), and the onboarding intent is the mode the
box settled on at its start: the one its database records, or its configuration's where the database
records none (`resolveMode`, `apps/server/src/deployment-guard.ts`).

- `servers`: the till refreshes box addresses at start and with each minute’s content language read.
  The router keeps the page address and the current box even if the list omits them
  (`ServerRouter.setServers`, `apps/till/src/api/server-router.ts`). Each entry's `standing`
  names the main server and the spare for the main-server strip. A till shows it after 20 seconds
  of observed main silence when it has a named spare or an open Cloud entrance. Cloud is offered
  to everyone, including locked and device-mode screens; spare permissions stay separate.

Fixed until the till starts again (a reload, or a server switch, which runs `boot` again):

- `locale`: the venue's display language, read when the server starts (`readVenueLocale`,
  `apps/server/src/boot.ts`). The till falls back to it where nobody has chosen a language and the
  browser matches no other: "The dashboard and the till match the browser's `Accept-Language`" above.
  A kitchen screen keeps its own pick in `waitron.kitchenDisplayLanguage.<deviceId>`, used while the
  till still offers it.
- `membership`: the server's signed chart. The router keeps the newest it was given
  (`ServerRouter.offerChart`) and posts it to a server answering an older term or none; a newer
  chart reaches an open till only when it starts again.
- A kitchen screen in device mode keeps its start profile. A station's bump mode is read from
  each order when the queue refreshes on a live change or every 15 seconds (`REFRESH_MS`, `apps/till/src/screens/till-station-screen.ts`).

On a signed-in till, the setup revision and device-zone reads both queue profile changes. The
latest answer takes effect once the till has no order open, its order requests have settled and
its edits are clear. This updates the idle timeout, clock controls and available screens. If a read
finishes after sign-out, the profile is ready for the next sign-in.
The starting screen is used at sign-in after the till receives the change. The server refuses a
layout change to an assigned profile with `device_profile.in_use`.

A changed zone's payment timing reaches the till through the device-zone read. New and unsaved
counter baskets use that timing after any payment or send in progress settles. Park and held-order
reads return the saved order's mode. If the first save returns Pay before preparation during Send,
the till keeps the saved basket and offers Pay.

Pinned by `apps/till/src/till-app-setup-refresh.test.ts` ("A768 the till follows the venue's setup
revision"): courses reach an open table, the
same revision reads nothing, a failed read is tried again, and an older read never undoes a newer
one across a poll, a profile switch, a change of zones and a server switch.
That suite checks the default reader beside a profile switch. The other values listed above ride on
the same assignment in `applyVenueSetup`.
The same suite checks live profile timing and counter payment controls.
The Equipment poll also picks up a replaced profile reader for **Pay**. Run the
"offers the changed profile default" case in `apps/till/src/till-app-device-management.test.ts`.
On the server, `apps/server/src/till-api.setup-revision.test.ts` checks that the revision matches on both
reads, stays while nothing changes, and moves when a course is added or renamed, the profile's default
reader changes, the theme in use is switched or saved with new choices, or its light logo is reframed.

Nothing guards a new field: a new `/api/till` field moves the revision, but reaches an open till
only once someone adds it to `applyVenueSetup`.

**A name's language.** The `lang` on a till's product button names and bill line names is the venue's default content
language, which is not part of the start read: the till reads the content languages at start and
again 60 s after each read ends, answered or not (`refreshContentLanguages`, `apps/till/src/state/till-languages.ts`), and the
menu browser and the basket redraw on a change (`ContentLanguageController`), so the `lang` follows
within about a minute. On a bill line's name, a word of 8 letters or more can be hyphenated by that language's rules
(`hyphens: auto` with `hyphenate-limit-chars: 8 auto auto`); a shorter one never is, so a short word
that fits a line stays whole. A menu tile's name is never hyphenated or broken inside a word; a word
too long for its line ends in "…". On a bill line, the limit keeps its rule only for words under 8 letters: Chromium can still
hyphenate a longer word at a line's end even when it would fit whole on the next line, which is how
"asado" broke before the limit. Chromium does not hyphenate English (measured in the tests' HeadlessChrome 156 on macOS: `en` and `en-GB` left a
long word overflowing a narrow box, where `es`, `de` and `fr` broke it with a hyphen). A table
order's draft arrangement slots its own name into the basket's `lead-<n>`
(`apps/till/src/screens/till-table-order-screen.ts`), and that name carries no `lang`.

**Notices.** The till's staff notices (the strip under its top bar, see
[design-system.md](design-system.md#the-notice-strip-till)) come with every read of `GET
/api/device/equipment`: the equipment poll's, every 15 seconds from sign-in (`POLL_MS`,
`apps/till/src/state/equipment-poll.ts`), and every other read of the device's equipment. Every read
except the PIN screen's goes through `#readDeviceEquipment`
(`apps/till/src/screens/till-device-equipment.ts`). It numbers each read when it is sent. Its notices
apply while the app still has the same `operatorSession` and it has applied none from a later request.
Its notices apply even when an equipment
change overtook its equipment. A read that fails changes nothing. The answer's `noticesUnavailable`
names the owners whose check failed on the box; the till keeps what each of those owners last said
and drops every other owner's old notices (`nextNotices`, `apps/till/src/state/staff-notices.ts`),
then orders them errors, warnings, then the rest, in the box's order within each. The box's order is
its own source (`box`), the enabled modules', then the per-device printer source (`printers`,
`deviceSources` in `apps/server/src/device-api.ts`), which reads the box's printers in trouble
at most once per ten seconds for every device together, and names a printer as `printer.jobs_waiting`
while it is stuck (no later document on it has printed), and as `printer.ticket_failed` once a later
document has printed but a document it gave up on has no printed reprint or resend: a kitchen printer for
every device, another only for the
devices whose receipts, payment slips or full invoices resolve to it (`printerStaffNoticeSource`,
`apps/server/src/box-staff-notices.ts`), and the device's own clock (`device-clock`,
`deviceClockNoticeSource`), which names `clock.device_wrong` while the box's time service is
synchronised and that device's latest fresh reading (at most five minutes old, with no step of
the box's wall clock since) is more than a minute from the box's; the time service is asked
before the first source's write-lock turn. Last comes what Cloud told the box (`box-cloud`,
`sellsElsewhereNoticeSource`), which names `venue.sells_elsewhere` while the box's saved Cloud
connection says that the venue went live on another box; that is also read before the first source's
write-lock turn. Logging out clears the till's notices (`#endOperatorSession`), so nothing
carries from one session to the next. A kitchen display in device mode signs no one in, runs no
equipment poll and draws no strip. Pinned by `apps/till/src/till-app.notices.test.ts`, under "the
staff notices an open till keeps", and `apps/till/src/state/staff-notices.test.ts`. The printer source is pinned by
`apps/server/src/box-staff-notices.test.ts` and `apps/server/src/device-equipment-api.test.ts`.
At the PIN screen a second `EquipmentPoll` (`#pinScreenPoll`) reads every 15 seconds with nobody
signed in, not through `#readDeviceEquipment`. When this device reports `kds` at sign-in and no
login is in progress, the till reads its setup and identity again to open Station, Pass or View
only. A failed setup, identity or board read can retry at the next poll. The live connection being up
does not by itself trigger another immediate attempt. `waitingStartNotice`
(`apps/till/src/state/staff-notices.ts`) keeps only a well-formed `clock.unconfirmed` from
`box-clock`, and keeps it while `box-clock` is unavailable; it is drawn as one line without its
action, and cleared on `device.unauthorized`, at sign-in and at boot. The same poll keeps the box's
`storage.disk_full` and `storage.space_low` notices through `nextNotices`, including an unavailable
box source, and draws their words above the waiting-start line. A full disk adds "Tell a manager".
It keeps `venue.sells_elsewhere` from `box-cloud` the same way, and draws it below that line.
These lines are also cleared when the device is refused or the PIN poll stops. Pinned under "a till or
handheld at the PIN screen" in `apps/till/src/till-app.notices.test.ts`.

**A notice code's words.** The till words a notice by its `code` (`staffNoticeText`,
`apps/till/src/i18n/staff-notices.ts`) from `staff_notice.<code>` in
`apps/till/src/i18n/strings.ts`, in English and Spanish. It words only the codes it names, so a
code it does not name is drawn as "The box needs attention" in its own tone. `scripts/staff-notice-codes.test.ts` requires, for every code a
source sends, words in both languages in the strings file and a wording from `staffNoticeText` in
both languages other than that one. It is weaker than its name:

- It reads text: only a double-quoted `code: "…"` literal is found, so a code built at runtime or
  spelled with another quote escapes it.
- It reads only the files it lists (`apps/server/src/box-staff-notices.ts` and
  `packages/fiscal-verifactu/src/staff-notices.ts`); a source in another file, such as a new
  module's, is seen by nothing until that file is added to the list.
- It asks `staffNoticeText` with one set of params (a count of 2, none held, a printer named
  "Kitchen" and a time), so a branch that words some params as unknown is checked only for those.

**Pay's automatic reads.** Opening Pay for an open bill reads the device's equipment again on a
phone or a till. Opening a presented bill's sheet does so on a handheld. A handheld watches the
cards its Pay window sent until it shows their outcomes or the window closes. It reads the bill
when the live connection becomes ready or drops, and on `bill_payments` changes. The connection
counts as lost after thirty seconds without a signal from the box. Its five-second
tick reads while the connection is down or after a failed or discarded balance or receipt read.
The tick skips a read already in flight. A live change can queue one more behind it.
`apps/till/src/till-app-handheld-pay.test.ts`, `till-app-handheld-pay-presented.test.ts` and
`till-app-handheld-pay-unanswered-card.test.ts` check the open-time equipment read, the live
payment read and the fallback. `apps/till/src/till-app-till-device-sheet.test.ts` checks the
open-time equipment read on a till.
Neither read counts as activity for the idle logout: the till notes activity only from a
`pointerdown` on the app or a `keydown` that reaches the document (one a component stops does
not count) (`#onInteraction`,
`apps/till/src/till-app.ts`). Pinned by
two cases under "the sheet's automatic re-reads never keep the till signed in" in the same file:
"the 5-second re-reads of a pending card run on, and the till still logs out on time" and "the
equipment read when the sheet opens does not move the logout past the tap that opened it". Each
failed when its read was made to call `#onInteraction` (2026-10-20). Neither read is passive on
the server: both GETs (`/api/working-orders/:id/payments`, `/api/device/equipment`) record the
device's last-seen time when a minute has passed (`requireSession`, `apps/server/src/till-session.ts`;
`readDeviceProof`, `apps/server/src/device-session.ts`), which is all `passive: true` skips. Nothing on the server
ends a till session for want of requests — a session row holds only `opened_at` and `ended_at`, and
every writer of `ended_at` is a logout, a device or profile change, or a credential change (read
2026-10-20, not tested) — so neither read keeps a session open there.


## Public secure-connection repair

`connection-bootstrap.ts` mounts `/setup/connection` and the empty-body
`POST /setup-api/connection/repair`, followed by an explicit empty-body
`POST /setup-api/connection/continue`. A damaged retained box certificate admits only the public
connection app and the `/legal/*` pages on the main HTTP port and enabled landing port. The
protected recovery app, Retry, setup inspection and private setup actions stay off that fallback.
Normal discovery and landing apps mirror the connection guide; their CA downloads parse the public
certificate and check its signing authority, validity and box constraints before offering it.
Resolution discovery uses the same public-CA check. An operator TLS choice refuses box repair. On a
spare (a joining spare's start and a mirror's starts), both writes answer `connection.refused` to a
request not proven to come from the box itself (`requestProvenFromBox`,
`apps/server/src/request-from-box.ts`), and the page shows that request no repair button; the
recovery page's connection app (`recovery-listener.ts`) has no such check.

The resolution screen opens the guide in a separate tab without passing its draft, owner token or
password. The page sends no body and omits credentials. Its fixed EN/ES messages distinguish
retained trust from a new trust installation; retained trust does not instruct you to remove the old
certificate. The original `/setup/trust` help remains available. Repair leaves standalone HTTP alive for public CA download and reload. Reconnect triggers the
post-flush handoff only after the installation guidance. The canonical public certificate travels in
the repair result and healthy page reload, so the page retains its download as a Blob when that
port becomes HTTPS. A failed direct handoff exposes Reconnect on a fresh public page, even though
the repaired files are already healthy.

`connection-bootstrap-page.test.ts` exercises the rendered script in Chromium, including refusal,
retry, pending requests and both trust outcomes. `connection-bootstrap.entry.test.ts` binds actual
HTTP and CA-verified HTTPS listeners. `box-tls-repair.process.test.ts` interrupts child processes
after archive-file sync and the manifest, candidate and active-file renames, then resumes in a new
process; it also runs two competing repair processes. These process interruptions do not simulate
power loss or prove the storage device honours a flush. The Origin check does not authenticate an
HTTP peer or prevent an arbitrary network client from requesting this public transport operation.


Public CA downloads serialize the parsed certificate, rather than returning its source file.
A valid certificate followed by a private key passed parsing and signature checks while the raw
file download still included the key. The six surface/newline cases named "downloads only public
certificate bytes" in `connection-bootstrap.test.ts` reproduce that boundary; they cover bootstrap,
discovery and landing aliases with LF and CRLF PEM files. They do not audit every other PEM reader.


Startup checks certificate validity and fixed hostnames without requiring every current network
address. The repair action still includes current addresses. The "network address changes" real
entry case checks that the hostname-valid saved pair continues serving verified HTTPS. The
"reserved authority after" cases interrupt completion, then change the address or expire only the
saved leaf; resumption signs a new leaf with the reserved CA rather than leaving an unfinished
repair permanently refused. An expired or unusable reserved CA still refuses.


## Receipt originals and marked copies

By default, `enqueueOriginalReceipt` keeps the existing original job for F1 and F2, including
failed jobs. When `close-reopened` is asked to print an unchanged reopened bill on a till that can print, a full invoice or its correction can get a new original job after exhausting its print attempts.
An active attempt blocks it (`invoice-delivery.ts`, `reserveInvoiceDelivery`).
A till that may not print receipts, or has no receipt printer, closes the bill too: it queues no copy and lists
the bill's earlier documents still owed as not delivered (`closeAndPrintReopenedBill`, `apps/server/src/bill-reopen-close.ts`).
After successful delivery, Print queues a marked copy
(`reopened-bill-money.test.ts`, “prints the full invoice after reopening”).
When the receipt helper resolves no printer, it adds no job. Deleting an original's printer
retains that original's history.
With a sale ID, `POST /api/sales/:id/reprint` also prints the original of a receipt recorded as not
delivered, whose original's email failed or whose print gave up, even after stopping halfway, while `owesFirstPaper`
(`apps/server/src/owed-receipts.ts`) holds for it, but not for an unpaid bill staff recorded as left whose print gave up. The bill's Reprint, `close-reopened`'s Print and the dashboard's Orders do the
same through `reprintsAsOriginal`, but not for a full invoice, nor for an unpaid bill unless its print
gave up and no staff recorded it as left unpaid. When an email of the original ended unknown, it
prints a marked copy instead, except for a full invoice, and so does the till's own first print.
When an emergency switch brings back a replacement receipt with its original paper marked
`sent`, **Print again** marks the next print as a copy. A failed or uncertain print alone
leaves the original due (`return-both-corrected.test.ts`, “a receipt replacement printed on the old box”
and “prints an original replacement when the paper delivery is unknown”).
If the new box already held the replacement when staff printed it on the old box, the return
skips its delivery history (`handover-return.ts`, `held`). Staff can get a second original.
If the new box copied the replacement while it was waiting to print, it can also print
that second original automatically.
The printer-job action makes a marked copy of a completed original on an active receipt printer.
An original that printed or has an active retry blocks another original retry. Exhausted attempts
without one of those reservations may retry on their retained printer or another active printer,
unless an email of the sale is on its way, or its original was sent by email or, except for a full
invoice, may have arrived.
The retry is laid out again from the sale and still unmarked (`reprintJobOn`,
`apps/server/src/print-job-reprint.ts`). An original still waiting on a disabled printer, or on a
USB or Bluetooth printer no agent sees, may be moved to another printer the same way; the move ends it on its own printer
in the transaction that queues the reprint.
An email of the original ends such a print too, at a disabled printer or when it was asked for over
a minute ago and was never handed to an agent or a try of it failed, halfway or not
(`originalsEmailMayEnd`, `apps/server/src/owed-receipts.ts`). If that email then fails, a receipt's next `/reprint` is the original.
For a receipt that stands, `/reprint` on another printer moves such a print there, still as the original.
A kitchen ticket alone carries a mark (`mayHavePrinted`, `claimPrintJobs`) that it may have printed.

For retries, the dashboard combines `canResendPrintJob`, or a waiting job's `stuck`, with a
sale-wide reservation read in `print-jobs-routes.ts` that skips the job itself. For a completed thermal
original, Reprint is a copy request. An outstanding full-invoice delivery can refuse it with
`invoice_delivery.active`. The physical-delivery limit the owner accepted is in
[the fiscal backlog](../backlog/fiscal.md#uncertain-receipt-delivery).

| Source, checked 2026-10-22 | Source words | Applied here |
| --- | --- | --- |
| [RD 1619/2012, art. 14.1](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a14) | “Los empresarios y profesionales o sujetos pasivos sólo podrán expedir un original de cada factura.” | An active original blocks a second original. An exhausted print job can be retried. Explicit copies retain their duplicate designation. A retry after an uncertain print stays the original (owner, 30 December 2026: "No, stay with the original"). |

Receipt: the receipt-original and completed-ancestor cases in `receipt-print.test.ts`,
`invoice-print-api.test.ts`, `bill-payments-api.test.ts` and printing’s `outbox.test.ts`
were run on 2026-10-22. The focused
original-request control first failed with three originals where one was expected; the management
control first offered resend for a completed original.


## Root receipt excerpts moved on 2026-10-23

These passages retain the root instruction receipts moved by A1026. They are excerpts
from `CLAUDE.md` at `0285925d8c0ff55c1e4b86423a0471e78ab6e9b8`, not new measurements.

### A screen does not draw its own form field

Cost: a native dropdown cannot take the approved look (A178).

### Before treating a numeric field as whole numbers, follow its checks and wire conversion and try a fraction

Cost: A284 almost skipped a logout timer because its comment said whole minutes

### Normalising a field while typing preserves the native selection

Cost: A284's decimal-mark conversion moved the cursor to the end during a middle edit.

### A new dashboard dialog or page holding staged input takes a draft scope from `draftScopeFor` (which resolves `leaveCoordinatorFor`) and has a `*.unsaved.test.ts`

Cost: W98's Menu timetable screen reached review without one.

### A replay reports the original transaction facts; side effects are gated separately

Cost: cash change returned as zero on a retry, because displaying change was treated as dispensing it.

### Compare saved selections by values — not by JSON key order, not by the order they were sent, and not by the order they were OFFERED in either

Cost: a quantity-only held-order edit deleted every line and re-priced the dish.

### A one-off reload beside a live subscription never replaces a snapshot whose read was sent after the reload's, and both paths apply the same replacement checks

Cost: A413's reopening read hid a newer ask and left its replaced Pair dialog open.

### A value the till takes from its start read either refreshes through `setupRevision` or is listed as fixed until reload

Cost: courses stayed missing from an open table until a reload (A768).

### A device's profile and the signed-in person must both allow what a till does

Cost: W97's per-task review found a bill refund route checking no action.

### Markup a screen hands to `wt-data-table` as a cell is styled with `part=`/`::part()`, never a CSS class

Cost: the categories screen's swatches and thumbnails never rendered, through review and a green suite.

### Text in the brand colour reads `--wt-color-primary-text`; `--wt-color-primary` paints fills, lines and icons

Cost: Waitron's own blue read 4.33:1 as text on its light page, under 4.5:1 (A841).

### A narrower roll in a wider receipt printer needs an explicit print area before native centring

Cost: a shifted, clipped 58mm receipt.

### The print agent runs under `deploy/apparmor/waitron-print-agent`, named through `WAITRON_PRINT_AGENT_APPARMOR` only after `waitron.sh` has loaded it; a `bluetoothctl` call that sends a bus message the profile does not list is refused until the profile gains a rule for it

Cost: the agent silently listed no Bluetooth printers on the owner's box.


## Root detail moved on 2026-10-26

These excerpts retain the supporting detail and full guard limits from `CLAUDE.md` at
`fa3e76787188a08a8367477202cb03e5840d1b7d` before A1114 shortened the root entries.
They are source excerpts, not new experiments or changes to the rules.

### New or changed forms use the shared UI contract in [design-system.md](design-system.md) → Forms.

_On 2026-12-06 the owner changed the bottom-message rule below. See [Forms](design-system.md#forms)._

**New or changed forms use the shared UI contract in [design-system.md](design-system.md) → Forms.**
Required fields visibly marked; an invalid submission explains itself beside every bad field and in
one localized message at the bottom of the form, on its own line above the buttons, and the action
stays disabled until the fields are fixed — no summary at the top. A refusal from a request never
disables the action by itself, and one that names a shown field says so under that field (owner,
2026-09-29). A form that saves opens with its action quiet and disabled until its draft changes,
through `draftScopeFor` and `saveActionState` plus an early return in its save handler (owner,
2026-10-07, A331); the forms that follow it are listed in backlog A331, and nothing guards it
across screens. A button that is not a save is drawn quiet while it waits for a choice, a
selection or a load, or while its row's own state rules it out, and in its own colour once it can
act or while its own request is sent (owner, 2026-10-08, A416 and A427); its exceptions are in design-system.md → Forms, and nothing guards it
across screens. A field's hint is its placeholder. A short explanation is a hint, not a "?"
button (owner, 2026-10-03); nothing guards that across screens (backlog A237). Every input has a
semantic `name`, never a generated widget id. The owner's other dated decisions, and the sign-in
exception, are in [conventions-ui.md](conventions-ui.md).

### The user guides live in `apps/server/src/guide/<language>/`, and the box serves them at `/help/<language>/<page>`.

See [The user guides](#the-user-guides) for the five languages as of 22 December 2026.

**The user guides live in `apps/server/src/guide/<language>/`, and the box serves them at
`/help/<language>/<page>`.** A change to a screen updates its guide in English and, where a twin
exists, Spanish; every section heading carries a `{#id}` both languages share, and a link from the
dashboard goes through `apps/dashboard/src/help-guide.ts`, one from the till through
`apps/till/src/help-guide.ts`. Guards: `apps/server/src/guide-content.test.ts`
and `scripts/guide-links.test.ts`, both weaker than their names — the first checks that the guides
render and that their ids, links and twins' ids match, never that a guide or its twin says what
the screen does or was updated with it; the second's check that only `help-guide.ts` writes a
guide path reads only `apps/dashboard/src` and `apps/till/src`, as text. See
[conventions-ui.md](conventions-ui.md).

On 4 December 2026 the shared browser helper and its check superseded the guide path check
described here. See [the current guide-link check](#how-the-dashboard-links-a-guide).

### A login's refusal never says whether the account exists

**A login's refusal never says whether the account exists** (owner, 2026-09-30): an unknown,
suspended or pending account, a wrong password, PIN or code and, on a till's PIN sign-in, a person
the device's profile does not admit all answer one code
(`password.invalid` or `pin.invalid`) after the same hashing work, shown as one sentence, marking
no field on a sign-in form — only a missing or malformed value is marked there; identity's
refusals carry the real cause as a log-only `reason`. One owner-approved exception:
`passkey.not_registered`. Guards: the one-answer cases in identity's login suites and the route
suites [conventions-ui.md](conventions-ui.md) names, weaker than the set looks — a new sign-in route is seen by none.

### A device's profile and the signed-in person must both allow what a till does.

**A device's profile and the signed-in person must both allow what a till does.** A till route
that orders, takes a payment, prepares, hands over, prints or opens the drawer checks the
profile's action beside the person's permission, except the actionless routes classified in
`apps/server/src/till-api.profile-actions.test.ts`; the profile's
zones bound where it serves, and its admission list who may sign in. A new till route adds an inventory row, a zone-map row in
`apps/server/src/till-api.profile-zones.test.ts`, and a refusing case. The inventory checks missing
and foreign proof where declared; it does not verify every action label, successful path or zone
rule. It covers only its till/device/schedule mounts and ignores `ALL` registrations; other APIs,
including theme, node, box and backup, are outside it. The zone map remains a comment.

### A `wt-data-table` row-menu column is keyed `actions` and declared `pinned: "end"`

**A `wt-data-table` row-menu column is keyed `actions` and declared `pinned: "end"`**, so the
menu stays on a phone's screen (owner decision, A155). Guard: `scripts/pinned-actions-column.test.ts`,
weaker than its name — it knows a menu column only by the literal `key: "actions"`, so every
object with that key is held to the rule and a data column must take another key. See
[design-system.md](design-system.md).

### Phone rows in dashboard lists

**Use `wt-data-table`’s `phoneRow` for dashboard phone lists.** See the
[table inputs](design-system.md#remembered-searchable-filterable-tables) for the summary, column
chooser and `layoutHiddenColumns`.

### Every colour, spacing, radius and font reads a `--wt-*` token

**Every colour, spacing, radius and font reads a `--wt-*` token**, and the name read must be
declared. No hex, no named colours, no `rem`/`em`. Guards: `packages/ui/src/no-hardcoded-chrome.test.ts`
(scans `packages/ui` alone; the rule covers any component or view),
`scripts/no-hardcoded-chrome-views.test.ts`, weaker than its name — values in the `css` tags of the
dashboard, the till, the customer menu and modules' dashboard screens only, no `px` ([limits](#no-hardcoded-chrome)) — and
`scripts/style-token-names.test.ts`, weaker than its name — it reads text and matches a read
against declarations anywhere in the tree.

### Printing never opens the cash drawer, and a device opens it only when its profile allows it.

For cash refunds, a till with both cash and drawer rights and no assigned drawer offers **Cash from**. It lists drawers only, and asks nothing when no till uses a drawer. The bill's Refund and Find a bill also ask nothing when the cash never entered a drawer or a waiter's float. The box is then sent `none`. The chosen drawer takes the full deduction. Waitron queues one opening even when its printer is switched off, as on Dashboard. An assigned drawer with a switched-off printer records the deduction without queuing an opening. See the split refund cases in `apps/server/src/bill-refunds.card.test.ts` and the deposit case in `apps/server/src/give-back-advances.test.ts`.

**Printing never opens the cash drawer, and a device opens it only when its profile allows it.** A
cash payment, or a card hand-keyed on a machine Waitron does not talk to, enqueues a separate
audited `drawer` job; receipt jobs are `document` jobs and contain no drawer command. A card on a
connected machine opens nothing. A device opens the drawer of its own drawer choice, else its
profile's default drawer, not by following its receipt printer, and only when its profile has
`open-cash-drawer` and that printer is active and has a drawer (`drawerPrinter` and
`resolveDrawerPrinter`, `apps/server/src/receipt-print.ts`). `take-cash` decides whether a device
takes cash at all (`assertTakesCash`, `apps/server/src/device-session.ts`, refusing
`device.cash_not_allowed`). The manual open needs a session on an active device with
`open-cash-drawer` in its profile. It opens the same
drawer the automatic paths would; the one exception is the dashboard's "Test open drawer"
calibration. Drawer jobs cannot be manually resent. Guards, weaker than the rule: the drawer, cash, refund, calibration and resend suites
listed in the detail cover only named routes or functions; nothing stops a new route queuing a
`drawer` job without `drawerPrinter` or taking cash without `assertTakesCash`. Detail:
[conventions-ui.md](conventions-ui.md#a-device-opens-the-drawer-when-its-profile-allows-it-a-handheld-does-what-a-till-does).

### Each surface shows ONE of a product's three names — staff, customer-facing or kitchen — and a fixture gives the three DIFFERENT text

**Each surface shows ONE of a product's three names — staff, customer-facing or kitchen — and a
fixture gives the three DIFFERENT text**, or the test passes whether the surface reads the right
name or the wrong one. Which surface reads which: [products.md](products.md).

### Dashboard subscription names travel with their server sources.

**Dashboard subscription names travel with their server sources.** A rejected subscription closes
the whole tab's stream, so a misspelled name breaks other screens too. Guard:
`scripts/live-subscriptions.test.ts`, weaker than its name: it checks declared names against the
server's resources and refuses a non-empty inline `dependencies: [` by reading text; it misses
missing SQL dependencies, disabled-module combinations and a list passed in by variable.


## Root receipts moved on 2026-10-31

These excerpts retain the root instruction receipts from `CLAUDE.md` at
`a8ce834d69f298f7e062aaf1cd8b587e62be0171`. They are not new measurements.

### Former postal address field guard

The owner moved suggestions into the street field on 25 November 2026: “i don't think we need a
separate find the address field. the user just starts typing the street name and address, and if
address find is enabled then it finds it automatically”. [Current address fields](design-system.md#addresses).

The 31 October receipt described a separate search field above the address. Its text-scanning
guard checked the presence of the tag in app screens. The street-field revision removes that guard.

## Root receipts moved on 2026-11-02

These excerpts retain the root instruction receipts from `CLAUDE.md` at
`1d03a7c42142478f6ecabc834f08ffd58bd04d07`. They are not new measurements.

### A screen change updates its guide

See [The user guides](#the-user-guides) for the five languages as of 22 December 2026.

- **A screen change updates its guide in English and, where a twin exists, Spanish.**
  Every section heading carries a shared `{#id}`; dashboard/till links use each app's `help-guide.ts`. Guides live in
  `apps/server/src/guide/<language>/`, served at `/help/<language>/<page>`.
  Guards: `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`, weaker than their
  names: render/link/id checks and scoped text scans, not accuracy or proof the guide was updated.

### Every staff-notice code is worded by the till

- **Every staff-notice code a source sends is worded by the till's `staffNoticeText`**
  (`apps/till/src/i18n/staff-notices.ts`, from `staff_notice.<code>` in English and Spanish); a
  code it does not name is drawn as "The server needs attention". Guard:
  `scripts/staff-notice-codes.test.ts`, weaker than its name — it reads `code: "…"` literals as
  text, in source files it lists by hand. See [conventions-ui.md](conventions-ui.md).

### A module adds a Calendar view through calendarViews

- **A module adds a Calendar view through `calendarViews` on its `DashboardContribution`, never by
  venue-service importing it, and never names its address words in `apps/dashboard/src/navigation.ts`**,
  whose `keepUnlisted` already keeps them. Nothing guards the second half. See
  [conventions-ui.md](conventions-ui.md).

### The dashboard banner

- **The dashboard banner is persistent identity chrome** — top of the page, full width, the taxpayer's
  legal name. The account menu sits at the trailing edge only when a session exists.

### The hardware transport seam

- **The hardware transport seam is `@waitron/print-agent`, and it is database-free.** It imports no
  other package in this repo, and `@waitron/printing` depends on IT, never the reverse. The guard is
  the `import-x/no-restricted-paths` zone in `eslint.config.js`, not the empty `dependencies` block.

## Root receipts moved on 2026-11-06

These excerpts retain the root instruction receipts from `CLAUDE.md` at
`59be31e3b72b2db0bc5e26f47a1ef305ea052d4c`. They are not new measurements.

### The recovery page's fixed strings, log tail and password form

For the Move answer since 29 December 2026, see [the restart page](#the-unauthenticated-recovery-page-curated-title-and-action-the-failed-starts-report-and-the-logs-last-lines).

- **The unauthenticated recovery page's title and action are fixed strings chosen by the error
  code (after a Start again Move, the restart page takes their place); its log
  tail is the file's last lines, whichever start or running server wrote them, written through
  `redactSecrets` and the personal-data mask (except the frozen-process watchdog's own line, which
  goes through neither), and HTML-escaped** (owner decision 2026-09-26; the
  tail's span and the personal-data mask are A980 S10's defaults, open to the owner).
  `redactSecrets` masks only a password in a URL, which is why no code's
  params and no logged message may carry a secret. The form for `setup.start_again_files_found` takes
  the administrator’s email and password over HTTPS only (cost if not: a password sent in plain text on the
  venue's network); its Move choice is the owner's one exception to never suggesting a removal
  (A1098). Guard: the never-delete cases in
  `apps/server/src/recovery-surface.test.ts`, weaker than their name: they read the text tables,
  not the page.

2026-11-24: the personal-data mask is the owner's, who asked on 26 October for it to be partial; the
tail's span was kept by the watcher, not asked.

2026-12-05 (A1877): the page now also masks the set values of the variables the environment
inventory marks secret, within the limits stated above beside the strings that reach the page; the
rule's current wording is in `.claude/rules/data.md`.

2026-12-28 (A2555): the code, times, free space, trigger names, last failure and log tail are now in
the text file the page's **Report a problem** saves, not on the page, and are not HTML-escaped there;
the masks above apply to that file.

2026-12-29 (A2594, owner 07:53) replaces the download-only decision for recovery. The box's own
screen also opens `/?report`. The page escapes masked log text as HTML. The separate automatic
start report includes the error code, version, time and count. Anyone who can reach the recovery page can read the masked log without signing in. The automatic report omits the log.

### Which drawer opens, and who may open it

- **Printing never opens the drawer. Cash and hand-keyed card enqueue separate audited `drawer`
  jobs; documents contain no drawer commands and connected-card payments open nothing.** Device drawer
  choice precedes profile default, never follows receipt printer; require active printer with drawer
  and profile `open-cash-drawer`. On a device, taking cash separately requires `take-cash` through `assertTakesCash`.
  Manual open needs a signed-in session on an active device and uses that same
  drawer. Dashboard calibration, cash refunds from a selected drawer, and booking cash or a reopened
  bill's cash taken into a selected drawer can open it without a device. Never manually resend drawer jobs.
  Guards, weaker than the rule: named drawer/cash/refund/calibration/resend suites only; new routes unguarded. [Detail](conventions-ui.md).

## Root receipts moved on 2026-11-09

These supporting fragments are from `CLAUDE.md` at
`c7ca274eeb1426f64a825164ee3411630545efcd`. The headings identify their unchanged root entries.

### Native form field guard

> , and holds
> the files it allows by name only to a line count.

### Device profile guard

> , not every action
> label or zone check. The zone map remains a comment.

## Root receipts moved on 2026-11-11

These excerpts are from `CLAUDE.md` at `62a38292d2cd628ec2bae8eff3fa6bfba47e95bb`; they are not new
measurements. Each heading names a root entry that still names its guard and says the guard is
weaker than its name or the rule; the excerpt is the original sentence, which says what the guard
does not see.

### A device's profile and the signed-in person must both allow a till action; profile zones bound service and its admission list bounds sign-in

> The inventory guard is weaker than its name: only its till/device/schedule mounts, and
> device-proof refusals.

## Root receipts moved on 2026-11-21

These excerpts are from `CLAUDE.md` at `b652ee03b58e6af7aed01e7cbb2381308815c76f`; they are not new
measurements. Each heading names the root entry the excerpt was cut from; the entry keeps its rule,
guard and pointer.

### Markup a screen hands to `wt-data-table` as a cell is styled with `part=`/`::part()`, never a CSS class

> weaker than its name: reads each file's text alone, so imported helpers and styles, inherited
> methods and `class=${…}` escape it.

### Every colour, spacing, radius and font reads a declared `--wt-*` token; no hex, named colours, `rem` or `em`

> `scripts/style-token-names.test.ts`, weaker than its name: text match against declarations anywhere.

## Root receipts moved on 2026-11-24

These excerpts are from `CLAUDE.md` at `ce8d3f6f1474733a701ab982996caa898d00b243`. The headings identify the original entries.

### Dashboard draft scopes

> **A new dashboard dialog or page holding staged input takes a draft scope from `draftScopeFor` (which resolves `leaveCoordinatorFor`) and has a `*.unsaved.test.ts`.** Nothing checks it across screens.

### Field refusals

> `product.invalid` names a `field`; `content.translation_required` names only a LANGUAGE.

### Print-agent confinement

> Guards, weaker than their names: image-smoke (no Bluetooth on the runner) and `scripts/deploy-image-env.test.ts` (reads the profile as TEXT).
