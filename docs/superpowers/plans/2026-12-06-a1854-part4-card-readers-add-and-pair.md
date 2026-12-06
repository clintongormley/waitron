# A1854 Part 4 — Card readers: adding and pairing (plan)

Status: cleared by the watcher 2026-12-06 05:56 with two changes, folded in below (Q1 (a): Add
another reader saves the ticks, listed in the PR as a case r12 did not decide; Q2 (a): two PRs, 4a
then 4b). A fresh read said CHANGE with no Critical; its eight points are folded in below. Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), Part 4
and "The words" (frames `r10.png`, `r11.png`, `r12.png` in
`~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`; the owner answered "Yes, as
drawn (Recommended)" to frame questions 7 and 8). Parts 1–3 landed as #5270, #5273, #5285, #5307,
#5311 and #5318. Not fiscal; no migration; no server change; no money path, sign-in or permission
change: the light review path.

**What a manager can do when this lands:** add a reader already on their SumUp account from a list
that says plainly which readers are new, which were deleted earlier and which are already in
Waitron, with one teal Add; pair a new Solo in a shorter dialog that keeps its fields in view while
it waits, with Back to the list; and, once a reader is in, see "{name} is paired" with a tick, choose
which device profiles take card payments on it, and press Done or Add another reader.

## What is there today

- **The add list** is `payments-screen.ts` `#renderDiscovery()` (lines 2286–2385): heading "Add a
  card reader" (`payments.discovery_heading`), intro "Already connected to your {provider}
  account:", then one `.discovery-row` per reader. A new reader (`status: "available"`) has a
  `wt-input` Name and an Add whose variant comes from `saveActionState(…, {savableAtOpen: true})`,
  so every new row's Add is teal. A deleted one (`"disabled"`) and an added one (`"added"`) show
  "{name} · Saved name and print settings" / "{name} · Already added". Every row then shows a raw
  `model · serial` line ("solo · 110…"). Under the rows, "A reader that isn't listed above needs
  pairing:"; footer Cancel and Pair a new reader. Loading, failed and empty are one paragraph each.
- **The pair dialog** is `packages/payments-sumup/src/dashboard/sumup-add-reader.ts`: heading "Add a
  SumUp reader", the steps paragraph, Reader name and Pairing code. While waiting (`phase:
  "pairing"`) the fields disappear and the body shows the steps, "Waiting for the reader to
  confirm…" and, as its own line, "{time} left", hidden once the time reaches zero (polling goes on
  past the code's five minutes when status reads time out: `sumup-add-reader.ts:345-350`, test
  `sumup-add-reader.test.ts:469-485`); Pair shows its loading spinner. Its Cancel already
  goes back to the add list (`payments-screen.ts:2243-2250`, `onClose` reopens discovery).
- **The profile step** is the shared `apps/dashboard/src/widgets/equipment-profile-picker.ts`, used
  by Card readers (`payments-screen.ts:960-974`, after a pair or an Add that created or restored a
  reader) and by Printers (`printers-screen.ts:1991`, `:5212`). Heading "Which device profiles can
  use it?", the reader's name, native checkboxes (pre-ticked when the reader was created, not when
  restored: `selectEligible`), "Card payments are off" under a greyed profile, footer "Leave
  unassigned" / "Save profiles" (Save needs at least one tick). Saving calls
  `PUT /management-api/payments/readers/:id/profiles`, which ADDS the reader to the ticked profiles
  (`apps/server/src/payments-readers-routes.ts:165-187`, `appendReaderToProfiles`).
- `apps/dashboard/src/widgets/reader-details-dialog.ts:20` already turns `solo` into "SumUp Solo"
  for Details.
- `payments-screen.ts` is 2,660 lines of its 2,750 cap (`scripts/product-file-size-limits.json:12`).

## PR 4a — the add list and the pair dialog (r10, r11)

### Task 1 — the add list (r10)

The discovery dialog's rows stay in `payments-screen.ts` unless the build passes the 2,750-line
cap; only then do the row render function and its styles move to
`apps/dashboard/src/widgets/reader-discovery-list.ts` (the screen keeps state, drafts and `#adopt`).

- Intro becomes a bold group label "On your {provider} account" (`payments.discovery_intro`).
  **Sizes:** the frames' 15 px and 13 px have no token (`packages/ui-core/src/tokens/structure.css:21-24`:
  sm 12 px, md 14 px, lg 18 px); the label is bold at the dialog's body size and every muted
  "13 px" line in this plan is `--wt-font-size-md`, both listed as differences from the frames.
- **Not in Waitron yet** (`available`): the Name `wt-input` with Add at its right, aligned to the
  field; under the field, muted:
  "{model} · serial {serial} · not in Waitron yet". Parts missing from SumUp's answer are left out
  (no "serial" with no number).
- **Deleted earlier** (`disabled`): bold name · "serial {serial}" on one line; under it muted
  "Deleted earlier. Adding it brings back its name and slip setting."; Add at the right.
- **Already in Waitron** (`added`): the whole row muted, bold name · "serial {serial}", "Already in
  Waitron" under it, no button.
- Rows are divided by a 1 px `--wt-color-border` line.
- **Only one teal Add (F19):** the first row whose status is not `added` gets a primary Add; every
  other Add is secondary. Disabled rules unchanged (busy, or that row's name empty after a try).
  After that row is added, the next addable row's Add becomes teal.
- The model shows as its product name through one shared helper: move `modelName` out of
  `reader-details-dialog.ts` into `apps/dashboard/src/widgets/reader-model.ts` and use it in both.
- Empty: "No readers on your {provider} account yet." Failed: "Couldn't check which readers are on
  your {provider} account." Loading: "Checking your {provider} account…" (the word "connected" goes
  from all three; spec: "with 'already connected' read as 'on your SumUp account'").
- Under the rows, muted: "Not listed? A reader that has never been paired needs its code: press
  Pair a new reader." Footer unchanged: Cancel left, secondary Pair a new reader right.

### Task 2 — the pair dialog (r11)

In `sumup-add-reader.ts` and its strings:

- Heading "Pair a new SumUp reader"; steps "On the Solo, open Settings, then Pairing, and type the
  code it shows. Pairing switches off standalone use: afterwards it only takes payments sent from
  Waitron." in body colour (today muted).
- Field label "Name" (today "Reader name").
- **While waiting** the two fields stay in view, disabled, with their typed values; under them one
  line: a `wt-spinner` then "Waiting for the reader to confirm… {time} left" (one string with a
  `{time}` placeholder, muted, tabular numbers), the timeout line staying where it is today. At
  zero the line reads "Waiting for the reader to confirm…" alone (today's string, kept), and
  today's zero test stays. Pair is
  disabled (not its loading spinner: the spinner now sits on the waiting line). Expired and failed
  keep today's messages and Try again.
- Cancel becomes **Back** (same action: back to the add list).
- **Stripe's dialog is not touched** (no frame draws it; "Pair" names only the Solo's code, and a
  Stripe reader is registered, not paired). Listed in the PR as a decision.

### Task 3 — words (spec, "The words")

| Key | English | Spanish |
| --- | --- | --- |
| `payments.discovery_intro` | On your {provider} account | En tu cuenta de {provider} |
| `payments.discovery_empty` | No readers on your {provider} account yet. | (guide form) |
| `payments.discovery_failed` | Couldn't check which readers are on your {provider} account. | (guide form) |
| `payments.discovery_loading` | Checking your {provider} account… | (guide form) |
| `payments.reader_not_in_waitron` (new) | not in Waitron yet | (guide form) |
| `payments.reader_serial` (new) | serial {serial} | n.º de serie {serial} |
| `payments.reader_retained` | Deleted earlier. Adding it brings back its name and slip setting. | (guide form) |
| `payments.already_added` | Already in Waitron | Ya está en Waitron |
| `payments.pair_hint` | Not listed? A reader that has never been paired needs its code: press Pair a new reader. | (guide form, "Emparejar un lector nuevo") |
| `payments.pair_new` | Pair a new reader | Emparejar un lector nuevo (was "Vincular…") |
| `payments.reader_unpaired` | Unpaired | Sin emparejar (was "Sin vincular") |
| `payments.sumup.add_reader_heading` | Pair a new SumUp reader | Emparejar un lector SumUp nuevo |
| `payments.sumup.reader_name` | Name | Nombre |
| `payments.sumup.pairing_steps` | (above) | (guide form) |
| `payments.sumup.pairing_in_progress` | Waiting for the reader to confirm… (unchanged, used at zero) | unchanged |
| `payments.sumup.pairing_time_left` | Waiting for the reader to confirm… {time} left | (guide form) |
| `payments.sumup.cancel` → `payments.sumup.back` | Back | Volver (2026-12-06, finish-branch: every dashboard Back says "Volver", `action.back`) |

"(guide form)": the implementer translates in the voice of the neighbouring Spanish strings and the
"Emparejar" family the SumUp dialog and Devices already use. Catalan and Valencian: the dashboard's
only `payments.*` strings there are in `strings/devices.ts:271-281`; `payments.reader_unpaired`'s
Catalan "Desaparellat" already uses the pairing family and stays.

### Task 4 — guide

`apps/server/src/guide/en/printers.md:151-168` and `es/printers.md`'s twin: "add a reader from its
list or pair a new one" stays; :168's "shows its saved name and print settings" becomes "says
Deleted earlier" and "Otherwise, pair it using the provider's normal steps." is cut (it tells the
reader what to do instead and Pair a new reader is on the dialog). Spanish `es/printers.md:165`'s
"vincula uno nuevo" becomes "empareja uno nuevo". PR 4b changes :154-155 and :168's "choose
**Save profiles**" (Spanish :182).

### Tests (PR 4a)

**Which layer tests what:** the "SumUp Solo" name helper once, in `reader-model.test.ts`; the add
list and Details only check that they show its result. The rows, the one-teal rule and the hint in
`payments-screen.test.ts`; the pair dialog's waiting state and Back in `sumup-add-reader.test.ts`.

- `payments-screen.test.ts` (the discovery cases live there; `rg reader-discovery`): one case per
  row kind checking its text (product name, serial, the status line) and button; the
  one-teal rule over three addable rows (first primary, others secondary; after the first is added
  the second is primary); a row with no serial shows no "serial".
- `sumup-add-reader.test.ts`: while waiting, both fields are present and disabled with their values,
  the waiting line holds the countdown, Pair is disabled; Back goes back (today's Cancel test,
  renamed data-test only).
- **Changed test checks** (each listed in the PR): every assertion on the old words above, and the
  `pairing-progress` / `countdown` checks that read two lines now reading one. The countdown
  assertions keep their values.
- The "next Add turns teal" case edits another row's name first, so the list stays open after the
  first Add (`payments-screen.ts:996-1001`).
- Delete controls (H4): make every Add primary and the one-teal test fails; hide the fields while
  waiting and the waiting test fails. One sentence each in the PR.

## PR 4b — the paired step (r12)

### Task 5 — "{name} is paired"

A reader-only look for the shared picker, selected by `kind === "reader"`. **Printers keep today's
step unchanged:** lane E's A1776 Part 5 replaces Printers' profile step with "What will it print?"
(`docs/superpowers/specs/2026-12-01-printers-page-design.md` §21), after which the picker is
Card readers' alone. Changing Printers' step here would change a screen nobody asked to change
just before it is replaced.

- `wt-dialog` gains a `heading-icon` slot inside its heading row, before the `h2` (shared piece;
  test in `packages/ui` that a slotted icon sits before the heading and the dialog is still named
  by the heading). The picker slots a 24 px success tick (`wt-icon` `check`, painted
  `--wt-color-success`, `aria-hidden`).
- Heading "{name} is paired" (`equipment_profiles.reader_paired`); the name paragraph goes.
- "Which device profiles take card payments on it?" (`equipment_profiles.reader_heading`) as the
  first body line.
- Rows 44 px (`--wt-tap-min`), native checkboxes drawn 20 px, listed as a difference from the
  spec's "shared checkbox row". The shared tick list (#5266, `packages/ui/src/tick-list.ts`) is not
  used: it always draws a search box, a select-all row and dividers between rows, and r12 shows
  none of them. A greyed profile's reason on a muted line
  under its name, inside the row: "Card payments are off in this profile"
  (`equipment_profiles.reader_unavailable`), no divider between rows.
- Muted `--wt-font-size-md` line: "You can change this later in Device profiles."
- Footer: secondary **Add another reader** left, teal **Done** right. **Done** saves the ticks when
  at least one is ticked, then closes; with none ticked it closes without a request (the route only
  adds, and a reader just created or restored is on no profile: CLAUDE.md §3's restore rule clears
  its assignments). Done is always enabled and teal: finishing the step is valid ticked or not.
  **Add another reader** does the same as Done, then asks the screen for the add list (Q1).
  A failed save keeps the step open with the refusal over the buttons, as today.
- **Closing with no ticks** (Done or Add another reader) commits the empty ticks to the step's
  draft scope and closes through `closeAfter("saved")`, like a save, so the unsaved-changes guard
  (`equipment-profile-picker.ts:127-132`) never asks about the pre-ticks it unticked.
- **Add another reader is the screen's action, not the picker's:** the picker sends an
  `equipment-profiles-add-another` event after its save; `payments-screen` keeps the provider id
  with the assignment and, if the add list for that provider is still open underneath (another row's
  name was edited: `payments-screen.ts:996-1001`), only closes the step and returns to it, so the
  edited names are kept; otherwise it opens the list with `#onAddReader(providerId)`.
- **Profiles failed to load:** the footer keeps today's Try again in Done's place, with Add another
  reader beside it.
- Escape / the close button keep today's behaviour (close without saving; changed ticks ask the
  unsaved-changes question).
- With several readers paired in one go (`#pairedReaders`), Add another reader after the last one
  opens the list; before it, the next reader's step shows, as Done does today.

### Words (PR 4b)

| Key | English | Spanish |
| --- | --- | --- |
| `equipment_profiles.reader_paired` (new) | {name} is paired | {name} está emparejado |
| `equipment_profiles.reader_heading` | Which device profiles take card payments on it? | ¿Qué perfiles de dispositivo cobran con tarjeta en él? |
| `equipment_profiles.reader_unavailable` | Card payments are off in this profile | Los pagos con tarjeta están desactivados en este perfil |
| `equipment_profiles.reader_later` (new) | You can change this later in Device profiles. | Puedes cambiarlo más adelante en Perfiles de dispositivo. |
| `equipment_profiles.add_another_reader` (new) | Add another reader | Añadir otro lector |
| Done | `action.done` (exists) | |

Spanish checked by the implementer against the neighbouring strings; "Perfiles de dispositivo"
must match the Spanish navigation label. **Catalan and Valencian:** the picker's words exist in both
(`apps/dashboard/src/i18n/strings/printers.ts:406-415`, `:583`); the changed and new reader-step
keys get Catalan and Valencian in the voice of their neighbours, so the step never mixes old words
with English fallbacks.

Guide: `printers.md:154-155` (EN) and its Spanish twin say: tick the profiles that take card
payments on it and choose **Done**; untick them all to leave it on none.

### Tests (PR 4b)

**Which layer tests what:** the dialog's heading-icon slot in `packages/ui`; Done, Done with nothing
ticked (no request, no unsaved-changes question) and a refused save in the picker's own test; Add
another reader returning to the list and keeping a typed name in `payments-screen.test.ts`. The
cases below name the file that owns each.

- `equipment-profile-picker.unsaved.test.ts` and the reader step cases in `payments-screen.test.ts`:
  heading text and tick; Done with ticks calls `assignReaderProfiles` with them and closes; Done with
  none ticked makes no request and closes; Add another reader saves then opens the add list; a
  refused save stays open with the message; a printer's step still reads "Which device profiles can
  use it?" with Leave unassigned and Save profiles (unchanged, in `printers-screen.test.ts`).
- Untick all, Done: no unsaved-changes question appears and no request is made.
- Add another reader with another row's name edited in the still-open list: the step closes and
  the list shows the edited name; with the list closed, the list opens for the same provider.
- Changed test checks: the reader cases that press Leave unassigned / Save profiles move to Done
  (untick all + Done replaces Leave unassigned), in `payments-screen.test.ts` and
  `payment-readers.unsaved.test.ts`. Listed in the PR.
- Delete controls: drop the "no ticks, no request" branch and its test fails; drop the save from Add
  another reader and its test fails.
- A new `apps/dashboard/src/widgets/equipment-profile-picker.a11y.test.ts` covers the paired step
  (loaded, a greyed profile, failed load) in both themes; none covers the picker today.

Pictures for each PR: its frames at 1280 wide, light and dark, beside r10/r11/r12, and each dialog
at 390 wide, with the differences listed.

## Size (estimates, lines added)

| PR | Production | Tests | Docs |
| --- | --- | --- | --- |
| 4a | ~70: list rows 35, pair dialog 20, strings 30 (EN/ES), minus ~15 replaced | ~90 added, ~25 changed | guide EN/ES ~6, backlog, this plan |
| 4b | ~95: picker 45, screen add-another 15, wt-dialog slot 5, strings 30 (EN/ES/CA/VA) | ~80 added, ~15 changed | guide EN/ES ~4, backlog |

## Questions

- **Q1 — does Add another reader save the ticks?** r12 says Done saves; it does not say what Add
  another reader does with them. (a) **recommended:** it saves them too, then opens the list: the
  ticks are pre-set for a new reader, and dropping them silently would leave it on no profile; (b)
  it discards them, like today's Leave unassigned.
- **Q2 — two PRs:** 4a (the list and the pair dialog, r10 and r11, with the Spanish "Emparejar"
  words) and 4b (the paired step, r12, with the shared dialog's icon slot). Each works alone. (a)
  **recommended:** two; (b) one.
