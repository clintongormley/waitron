# A2037: one look for each kind of error

**Status:** approved by the owner, 13 December 2026. It replaces where A1976 put a refusal (the
floating red box above a form's or screen's buttons) and keeps its box for places with no buttons.
What a refusal _says_ is unchanged (`CLAUDE.md` §3: what failed, never what to do; unknown cause
"Request unsuccessful, please try again.").

## Why

The owner, 13 December 2026: "we seem to be mixing up our error message style. for some errors we
get the floating red box, for some we get an inline red box, and for some we get this red text.
some of this has been my doing, where I've opted for the floating red box where maybe i shouldn't
have, eg failed PIN logins".

The sweep below (13 December, `main` at e62dbf3c9a) found seven looks, not three: the floating
box, the in-page pale red panel, a thin red line, solid red bands with white text, red-outlined
boxes, pop-ups with a red edge, and about 35 errors in plain body-colour text that nobody would
notice. The same refusal is drawn differently on the till and the Dashboard, and differently from
one till screen to the next.

## The rule

| What happened | How it shows |
| --- | --- |
| **One field's value is wrong** | Unchanged: regular red text under that field and its red bottom line (DESIGN.md › Inputs, "Error"). |
| **A wrong PIN** (any PIN keypad) | The dots fill red and shake; "Wrong PIN." in bold red takes the prompt's place. No box, nothing to dismiss. |
| **Something the person pressed was refused, where there is a row of buttons** (every form, window, sheet, sign-in step and setup or box page; the till's order screen) | **The red line**, restyled: the warning sign, then the sentence in bold red, directly above the buttons. |
| **Something was refused where there is no row of buttons** (a list's row action, an item that no longer exists, the floor map, the kitchen boards, the Counter's list, a save refused after its window closed) | **The floating red box**, as A1912 built it for lists. |
| **Content could not load** | Unchanged: the shared failed-load panel with Try again (DESIGN.md › Couldn't load). |
| **The box's own state** (cannot reach the box, staff notices, alerts, a stopped box) | Unchanged: the notice strip, the alerts bell and pop-up, the stop screen. Never red text or the box. |
| **Success or information** | The plain pop-up (`wt-toast`), thin border, no stripe. |

The test for line or box is the place, not the message: "This item is no longer on this bill." in
Pay is a line, because Pay has buttons; "This product has been deleted" from a list's ⋮ menu is the
box, because the list has none.

### The red line

- **Look:** the warning sign (the shared `dangerPanelIcon`'s triangle, 20 px), 8 px gap, then the
  sentence in bold (`--wt-font-weight-bold`) at 16 px, line height 1.35, in `--wt-color-danger` in
  both themes; `text-wrap: pretty`. 16 px between the last field (or content) and the line, and
  12 px between the line and the buttons. The same size on the till, the Dashboard, setup and box
  pages.
- **Drawn once:** by the shared `formMessage` and `wt-form-actions`' `error`
  (`packages/ui-core/src/components/wt-form-actions.ts`), so every form changes together. Box pages
  rendered as strings (`apps/server`) take the same look from their shared form styles
  (`apps/server/src/guide-pages.ts`).
- **The long-form summary** ("2 fields are not valid.", `.claude/rules/ui.md`, Forms) is this line too.
- **Stays** until the person's next change or press; read out as an alert (`role="alert"`).
- **It takes room:** where the buttons are fixed to the bottom of a window or screen, the content
  above gives up the line's height and the buttons do not move; on a full-page form the buttons move
  down by its height. No space is reserved in advance (owner accepted, 13 Dec).

### A wrong PIN

- The four (or more) dots fill `--wt-color-danger` and shake sideways for about 300 ms; with reduced
  motion they only turn red.
- "Wrong PIN." in bold `--wt-color-danger` replaces "Enter your PIN" in the same place and size, so
  nothing moves and the keys stay where they were.
- "Too many wrong PINs." and its countdown use the same line.
- The first digit of the next try clears the red and brings back the prompt.
- Everywhere a PIN is typed: till sign-in (`till-lock-screen.ts`), the kitchen's PIN window, the
  manager's approval PIN in its window, step and sheet (`supervisor-override-dialog.ts`), setting
  someone's PIN (`till-manager-pin.ts`) and changing your own (`till-own-account-editor.ts`).

### The floating red box

Unchanged from DESIGN.md › Refusal line, "A Dashboard list's refusal": pale red, the warning sign,
the sentence, ✕; under a list's headings, or above the till's bar or the floor's paging dots where
that is the only foot; never in the page's flow; until ✕, the next action, or its cause going away.

## Retired

Each of these becomes one of the looks above:

- the floating box above a form's, window's or order screen's buttons (A1976 PR 1, #5709, and PR
  2a, #5884), and the till's `setFootMessageDrawing` override and `footer-message-as-line`;
  _2026-12-13 (#5780): and `wt-form-actions`' `message-as-line`, which the till's Refund window sets._
- solid red bands with white text (`errorNotice` in `apps/till/src/widgets/page-notices.ts`, the
  pass and station screens, the PIN roster's load failure);
- red-outlined boxes (`.finish-refusal`, `.unserved`, `.pay-notice.error`, the Dashboard login's
  session notice);
- pop-ups with a red edge (`wt-toast tone="error"`), the late-save red strip
  (`dashboard-app.ts`), and `wt-step-sheet message-tone="danger"`;
- red lines a screen draws for itself (`p.error`, `.refusal`, `.alert`) and plain body-colour
  `role="alert"` lines;
- `wt-data-table`'s `errorMessage` (a red line in place of the table), which becomes its
  `readError` panel;
- `wt-form-error-summary`, which nothing in production uses.

## What changes in built and queued work

- **A1976 (lane B):** #5709's order screen and #5884's windows go back to the line, now restyled.
  PR 2b and 2c (Paid, the sheets, windows with their own red line, refusals raised while a window
  is open) become "move onto the shared line". PR 3 keeps the box for the floor map, the boards,
  the Counter's list and the Dashboard's pop-up refusals, and drops the red stripe. Its words (the
  two permission sentences, "Wrong PIN.", "You are not logged in.") are unchanged.
- **A2015 (lane N, #5885):** the approval PIN takes the wrong-PIN look above, in place of the strip
  above its buttons.
- **A1912 (lane I, #5931 and after):** unchanged in aim: every hand-made red line moves onto the
  shared `formMessage` or `wt-form-actions` `error`, and its guard stops new ones. That is what
  carries the restyle to every form.
- **A2010 cut 2 (#5902, landed):** nothing of its own; its code refusal takes the line from the
  shared piece.

## The sweep

The full inventory of every place that shows an error, by file and line, is
[2026-12-13-a2037-error-inventory.md](2026-12-13-a2037-error-inventory.md) (read-only scan of `main`
at e62dbf3c9a, 13 Dec). It goes stale as lanes land; re-run the greps it names before each part.

Suggested parts, each its own PR:

1. **The shared line** (`wt-form-actions`, `formMessage`, the server pages' form styles): the new
   look; the till's override removed, so its windows and order screen draw the line; the A1976 box
   kept only where no buttons exist. Pictures: till window, order screen, Dashboard form, setup page,
   both themes, 390 px and wide.
2. **PIN keypads:** red dots, shake, prompt replaced (lane N's #5885 may carry it for the approval
   PIN).
3. **Till screens outside the shared pieces:** solid bands, red-outlined boxes, step sheets, own red
   lines, plain `role="alert"` lines (inventory §2) onto the line, or the box where there are no
   buttons.
4. **Dashboard and packages:** own red lines, plain lines, red-edged pop-ups and the late-save
   strip (inventory §3 and §5): onto the line, the box (list and screen actions with no buttons) or
   the failed-load panel (load failures drawn as red text, `wt-data-table errorMessage`).
5. **Setup and box pages** (inventory §4), and delete `wt-form-error-summary`.

A guard, proved by deletion, fails a new `wt-toast tone="error"`, a new own red line, or a box
drawn above a button row.

## Pictures

`~/waitron-campaign-shared/mockups/2026-12-13-one-error-look/` (drawn, never committed):
`e1b-wrong-pin-red-dots-390-{light,dark}` (approved: the wrong PIN), `e3-form-line-390-{dark,light}`
(approved: the restyled line), `t-r4-pay-window-refused-line-*` and `t-r5-sheet-refused-line-*`
(approved: till windows), `t-r2-pay-refused-line-*` (approved: order screen). Set aside: `e1-*`
(the box over a keypad), `e2-*` (the box on a form), and the `t-r*` pictures without `-line`
(today's box).

## Owner's words (13 December 2026, verbatim)

- "my concern with (eg) the bad pin messages being just small red text is that maybe they're easy to
  miss"
- On the box over the PIN keys: "hang on. i'm changing my mind, this is an extra keypress for every
  time you miskey your pin, which you could do many times every day. bad idea. i think wrong pins
  should be a dots-turn-red and shake , and a red text message instead"; to the drawing: "Yes, as
  drawn (Recommended)".
- On the box for forms: "i think for forms we keep the red line. my concern was that the red line
  was looking a bit insignificant and hard to spot. in the "wrong pin" example, that is obvious and
  works well. so maybe it's just that the red line needs some styling. and the floating red box can
  be for things like "couldn't load", "{x} no longer exists""; to the restyled line: "Yes, as drawn
  (Recommended)".
- Till windows, after comparing both: "Red line, like every form (Recommended)".
- The order screen: "Red line (Recommended)".
