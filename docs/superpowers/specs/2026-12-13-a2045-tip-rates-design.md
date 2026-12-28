# Each venue sets its own suggested tips, and one tap on a tip finishes (A2045)

Status: approved by the owner, 13 December 2026, frame by frame (answers quoted below). Written for
the building lane, its plan reader and the design-review lane.

Frames: `~/waitron-campaign-shared/mockups/2026-12-13-tip-rates/frames-light.png` (its source,
`frames.html`, sits beside it). Frames are named S1–S3 (the dashboard) and G1–G5 (the guest's
screens) below and on the sheet. They are light only and drawn in plain HTML, not the product's
components: build them with the pieces named under "Reuse", in both themes.

## Why

Today every venue offers its guests 5, 10 and 15%, fixed in the till's code. The owner wants each
venue's owner to choose their own suggested tips, or offer none. While reviewing the guest's tip
screen the owner also asked for fewer taps: choosing a percentage should be enough, without a
further Done.

## The owner's decisions (13 Dec 2026)

1. How many suggested tips a venue may set: **"1 to 3"**.
2. How the owner sets them: option A, **three boxes, one left empty to offer fewer** (not a list
   with ✕ and an Add link).
3. "on the tip screen, you only need the Done button (or similar) for a custom amount, otherwise
   clicking any other button should be enough".
4. "I prefer displaying the amount they're paying in a large font at the top, like in 'A guest's
   share (split bill), held sideways'."
5. "In the custom amount, just have a small Back link instead of 'Back to the percentages'."
6. Starting from the bill: the bill keeps "Leave a tip?" and "No tip"; "The leave a tip button
   takes them to the tip page, and maybe that has a Back button instead of No tip?" Approved as
   drawn in round 3 ("y").
7. The calls below marked "proposed, not objected to" were put to the owner in the conversation and
   left standing.

Turning tips off already exists and does not change: the "Offer tips at the till" switch on the
Payments card.

## What exists today

- The rates: `GUEST_TIP_PERCENTS = [5, 10, 15]` in `apps/till/src/state/guest-tip.ts`, typed as
  `GuestTipPercent` and used by `agreed-tip.ts`, `guest-tip-steps.ts`, `guest-share.ts`,
  `bill-pay-guest.ts` and `bill-pay-share-guest.ts`. No setting stores them and the card reader is
  never sent any.
- The switch: `tipsEnabled` in the payments settings document (`packages/payments/src/settings.ts`,
  `PAYMENTS_SETTINGS`), shown on Dashboard → Venue settings → Venue tab → Payments card
  (`apps/dashboard/src/screens/venue-payments-panel.ts`), saved through
  `PUT /management-api/payments/settings` (`apps/server/src/payments-provider-settings-routes.ts`).
  It reaches the till in the till's setup answer (`apps/server/src/till-setup.ts`, read in
  `#applyVenueSetup` in `apps/till/src/till-app.ts`).
- The guest's tip steps (`apps/till/src/widgets/guest-bill.ts`, `guest-tip-steps.ts`):
  - the bill, with "Leave a tip?" and "No tip";
  - the tip step, where a tile is chosen and then Done (off until a choice) hands it over, with
    "Back to the bill";
  - Other amount's keypad step, with Done and "Back to the percentages".
  - A guest's share (split bill or Items) shows its tiles on its first screen, with "No tip" and
    Done. It may open with the table's agreed tip already chosen.
- On the waiter's Pay, a tip the guest chose shows as "Bill €73.20 + tip €7.32" with Remove tip.

## Reuse

- **The percentage boxes:** `wt-price-input` with `fixed-unit`, `unit="%"` and the decimal locale,
  as the department settings' estimated margin and the VAT rate fields use it
  (`docs/developers/shared-pieces.md`). Do not draw a new percentage field.
- **The card, the switch and its hint, and Save:** what the Payments card already uses
  (`settingsCard`, `switchWithHint`, `wt-form-actions`, the draft scope).
- **The guest's tip page:** the guest's share step's layout (`guest-share.ts`): the venue, a
  heading, one line under it and the amount in large type, upright above the tiles and held
  sideways on the left half. Upright, it takes the share's existing rules for a crowded phone
  (tiles from 64 to 56 px, then the venue's name goes and the tiles shrink to as little as 44 px).
  Do not draw a second version of that layout.
- **The tiles:** `guestTipChoices` and `wt-choice-tile`, as today.
- **The small Back link:** `wt-button variant="ghost"`, as the till's other small text actions use
  it.
- **Percentages in words:** `formatPercent` (`packages/shared/src/percent-format.ts`), so a rate
  shows as "10%" in English and "10 %" in Spanish.

## The design

### The setting (frames S1–S3)

On the Payments card, under the "Offer tips at the till" switch and its hint, and only while the
switch is on:

- A label, **"Suggested tips"**, over a row of three percentage boxes, left-aligned under the
  switch's words (S1).
- Under the boxes, one line of hint: **"Up to three. Leave a box empty to offer fewer. Guests can
  always choose Other amount."**
- The switch's hint keeps today's words ("Staff can add a tip when taking a payment at the till.").
- The card's Save stays where it is and saves the switch and the rates together. With the switch
  off, Save leaves the stored rates as they were, whatever the hidden boxes hold, and checks only
  the switch.
- With the switch off, the label, boxes and hint are hidden (S2). The rates are kept, so turning the
  switch back on shows the venue's own rates again.
- On a phone the three boxes stay in one row (each is narrow); the builder checks this at 360 px.

What Save refuses, each shown in red under the boxes with the offending box outlined in red (S3),
the screen otherwise left as it was:

- two boxes holding the same rate: **"Each suggested tip must be different."**
- every box empty while the switch is on: **"Enter at least one suggested tip."**
- a rate of 0% or less, or over 100%: **"A suggested tip must be more than 0% and at most
  100%."**

These are checked on the server too: the dashboard's checks are a convenience, not the rule.

Calls made while drawing, proposed and not objected to:

- **New venues start with 5, 10 and 15%.** A venue whose saved settings have no rates yet reads as
  5, 10 and 15% (the same way the document already fills in `tipsEnabled` and `otherCardMachines`
  when they are absent).
- **Rates are saved smallest first, with empty boxes dropped**, so "15, empty, 10" saves as 10 and
  15, and the dashboard shows them back in that order.
- **A rate may have decimals** (such as 12.5%), because the shared percentage field allows them. At
  most two decimal places.

### Where the rates live (proposed: the one sensible way)

The rates join the switch in the payments settings document, as `tipRates`: a list of one to three
rates, each a decimal string with a dot, such as "12.5".

- They travel with the switch: in `transfers`, so an exported venue carries its rates; in the
  management answer and save beside `tipsEnabled`, under the same revision; and in the till's setup
  answer beside `tipsEnabled`.
- The settings document is the only place the rule "one to three, different, more than 0 and at
  most 100" lives. The settings save refuses anything else.
- The other places considered, and why not: a setting per device profile (the owner asked for the
  venue's owner to set them for the venue); fixed rates per country pack
  (the point is that each venue chooses).

### The till reads the venue's rates

- The guest's tiles show the venue's rates, smallest first, each over its amount, then Other amount
  in a full-width row, as today. One or two rates need no new layout: upright each rate is its own
  row; held sideways the rates share their row in equal columns (G4 shows two).
- `GUEST_TIP_PERCENTS` and the fixed `GuestTipPercent` type go. A chosen rate is whatever rate the
  venue offered.
- A rate that comes to €0.00 on a small bill is not offered, as today.
- **While the bill's total, or a guest's share, is still being read, the tiles show without
  amounts and are off** (drawn as switched off and announced as unavailable), and come on when the
  amounts arrive. Today they show without amounts and Done stays off; with Done gone, a tile that
  ignored a tap would leave the guest guessing. (My call, from the builder check.)
- Saved rates reach an open till by themselves: the till re-reads its setup whenever its setup
  answer changes (`setupRevisionOf`, `apps/server/src/till-setup.ts`), so adding the rates to that
  answer is enough.
- **A table's agreed tip keeps the rate the guest chose**, even if the owner changes the rates while
  that bill is open. The next guest's share opens with that rate highlighted, and shows it as a tile
  if it is no longer among the venue's rates (the builder's call how, as long as tapping it accepts
  it).

### The guest's screens (frames G1–G5)

The guest's words in this section are approved as drawn. Translations are listed under "Words".

- **Skip** keeps showing only where it does today: on the bill (G1) and on a guest's share (G5),
  never on the tip page or Other amount's keypad (`guest-bill.ts`, the header's `step` test).
- **G1. The bill: unchanged.** Tapping "Leave a tip?" opens the tip page. "No tip" finishes with no
  tip.
- **G2. The tip page, upright.** It now looks like a guest's share:
  - the venue's name;
  - the heading **"Your bill"**, with the table ("Table 4") on the line under it;
  - the bill's total in large type, centred;
  - the small caption **"Leave a tip?"** above the tiles;
  - one tile per rate, each with its percentage over its amount;
  - then the full-width tile **"Other amount"**.

  At the bottom there is only a small teal **"Back"** link, centred, in the bottom bar where the
  buttons were. Back returns to the bill, which is where "No tip" is.

  **Tapping a rate finishes:** it hands that tip straight to the waiter's Pay, as Done does today.
  There is no Done on this page. A guest who tapped the wrong rate is corrected with Remove tip on
  Pay, as today.
- **G3. Other amount.** No change, except that "Back to the percentages" becomes the same small
  teal "Back" link, centred under Done. Done still finishes in one step, and Back returns to the
  tip page.
- **G4. The tip page, held sideways.** A guest's share's sideways layout:
  - the left half holds the venue, "Your bill", the table and the total in large type;
  - the right half holds "Leave a tip?" over the rates across, with "Other amount" in a full-width
    row under them;
  - the small "Back" link sits in the bottom bar.
- **G5. A guest's share.** Its bottom bar keeps only **"No tip"**: Done goes, because a share has
  no bill page before it to offer No tip on. Tapping a rate finishes that guest's share. When the
  table agreed a tip earlier, that tile shows highlighted, and tapping it accepts it. If the agreed
  tip was a typed amount, "Other amount" shows highlighted with its amount. Tapping it opens the
  keypad already filled in, where Done accepts it.
  _2026-12-28: A2277. On Split equally, a share opens with a tip highlighted only after **Change**.
  Dishes are unchanged._

Because a tile now finishes rather than selects, a tile on G2, G4 and G5 is announced to a screen
reader as a button that hands over that tip, not as a choice that becomes selected. The highlighted
agreed tile on G5 is the one tile still drawn as chosen.

### Words

Dashboard (English; Spanish; the builder adds Catalan and Valencian in the file's existing style):

| Where | English | Spanish |
| --- | --- | --- |
| Label | Suggested tips | Propinas sugeridas |
| Hint | Up to three. Leave a box empty to offer fewer. Guests can always choose Other amount. | Hasta tres. Deja una casilla vacía para ofrecer menos. Los clientes siempre pueden elegir Otro importe. |
| Refusal | Each suggested tip must be different. | Cada propina sugerida debe ser distinta. |
| Refusal | Enter at least one suggested tip. | Introduce al menos una propina sugerida. |
| Refusal | A suggested tip must be more than 0% and at most 100%. | Una propina sugerida debe ser mayor que el 0 % y como máximo del 100 %. |

The guest's labels (`packages/country-es/src/guest-bill-labels.ts`, every language there):

| Label | English | Spanish | Catalan | Valencian | Galician | Basque |
| --- | --- | --- | --- | --- | --- | --- |
| Tip page heading (new) | Your bill | Su cuenta | El seu compte | El seu compte | A súa conta | Zure kontua |
| Back (replaces `tipBack` and `customBack`) | Back | Volver | Tornar | Tornar | Volver | Itzuli |

The Spanish hint's «Otro importe» must match the guest's own label for Other amount.

## Goals, non-goals, anti-goals

- **Goals:** each venue sets one to three suggested tips; a guest finishes with one tap on a rate;
  the guest sees what they are paying in large type while choosing.
- **Non-goals:** sending rates to the card reader (it is sent none today); suggested tips on the
  waiter's own tip field on Pay, which stays a typed amount; cash tips, which stay outside Waitron.
- **Anti-goals:** a second layout for the tip page beside the share's; a new percentage field; a
  guest screen that shows "No tip" twice in a row.

## Left to the builder

- The exact error codes for the three refusals (named for the concept, registered as the code
  rules require), and the till's handling of a setup answer that carries no rates (it cannot, once
  the server fills the default, but the type should say so).
- How a rate the venue no longer offers is shown on G5 (above).
- The ghost Back link's exact spacing in the bottom bar, matched to the pictures.

## Records this change makes stale

The implementing PR updates, in the same change:

- `docs/backlog.md`: the Tips row of the summary table ("tip choices on card bill payments …") and
  A742's "The guest's 5, 10 or 15% card tip" wording.
- `docs/backlog/payments.md`, wherever it names the fixed rates.
- `DESIGN.md` is lane P's to edit: the PR carries a `Design rule change:` line for the Payment entry
  ("the three percentages", Done on the tip step and the share, "Back to the bill"), and for Venue
  settings' Tips card, naming these frames.
- The till's and dashboard's guides, wherever they describe the tip step or the Tips card.
