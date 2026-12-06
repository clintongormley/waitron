# A1854 Part 3 — Card readers: the first visit (plan)

Status: CLEARED by the watcher 2026-12-06 03:56 (lane A questions.md) with three changes, folded
in below; Q1 (a), Q2 (b). A fresh read said CHANGE with no Critical, and its six points are folded
in too. Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), Part 3
(frame `r9.png` in `~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`; the owner's
answer to frame question 6 was "Yes, as drawn (Recommended)"). Parts 1 and 2a landed as #5270,
#5273, #5285, #5307 and #5311. Not fiscal; no migration; no server change; no money path, sign-in
or permission change: the light review path.

**What a manager can do when this lands:** on a venue with no card provider connected, open Card
readers and see one box that says card readers need a card provider, with a teal **Connect a card
provider** button that opens the card providers page (and comes back to Card readers, as today's
link does); once a provider is connected and there are no readers, see "No card readers yet." with
Add a card reader beside the title. The provider-choice dialog no longer has a link that leaves it.

## What is there today

- `payments-screen.ts` `#renderAddReader()` (lines 2126–2141): once the provider list has loaded
  and none is connected, the title row shows a plain link, "Configure card providers"
  (`modules.configure_providers`, `data-test=configure-providers`), to
  `CARD_PROVIDERS_FROM_READERS_PATH` (`modules-screen.ts:41`). While the provider list is loading
  or has failed, the title row shows a disabled Add reader button and no link.
- The reader table always draws; with no readers its shared empty box (`wt-data-table`'s
  `tableMessage`, `packages/ui/src/components/wt-data-table-message.ts:74-111`: bordered, surface
  background, centred) says "No card readers yet." (`payments.readers_empty`).
- `#renderProviderChoice()` (2143–2180) ends with the same link, inside the dialog (F31).
- Refresh already went in Part 1.

**A real case the frame does not draw: readers listed, no provider connected.** Disconnecting a
provider needs its readers switched off, not removed (docs/backlog/payments.md:441-450, owner
2026-10-10), and a reader whose removal SumUp refused stays listed, switched off; "Disconnect, then
Remove" is the recorded way out. So a venue can have readers in the list and no provider
connected, and the list must still show them, or Remove is out of reach. Today's
`payments-screen.tabs.test.ts:59-88` already pins this case (the table and the link, with and
without readers). See Q1.

## Task 1 — the "connect a card provider" box (one PR)

New `apps/dashboard/src/screens/card-provider-needed.ts` (the screen file is 2,597 of its 2,750-line
cap): a render function and its styles.

- Shown only when the provider list has loaded (not pending, not failed), no provider is
  `connected`, AND the reader list has loaded (not pending, not failed) with no readers. A reader
  list still loading or failed keeps the table with its loading shapes or its error and Try again,
  so the box never hides a failed read. It takes the table's place: the `wt-data-table` is not
  drawn, and nor is the reader-from-profile note.
- The box is the shared `wt-card` (`packages/ui/src/components/wt-card.ts`, listed in
  `docs/developers/shared-pieces.md`), max width 720 px (`45rem`), content left-aligned. Its
  radius (`--wt-radius-lg`) and padding (`--wt-space-4`, 16 px) differ from the frame's 28 px; they
  are kept as the shared card draws them and listed as differences from r9.
  - `<h2>` "Connect your card provider first" (`payments.connect_provider_title`), bold at
    `--wt-font-size-lg` (1.125rem, 18 px). The page's own `h2 { font-size:
    var(--wt-font-size-md) }` (`payments-screen.ts:232`) is overridden for this heading.
  - one paragraph (`payments.connect_provider_body`; wording in Q2);
  - a primary `wt-button`, **Connect a card provider** (`payments.connect_provider`,
    `data-test=connect-provider`), whose click goes to `CARD_PROVIDERS_FROM_READERS_PATH` inside
    the app as `floor-plan-editor.ts:516-518` does: `navigationGuardFor(window)?.write(url)`,
    falling back to `location.assign` only with no guard. That keeps the dashboard's in-app
    navigation and its unsaved-changes guard, as today's `<a href>` does through
    `captureAppLinks` (`dashboard-app.ts:1379`). `wt-button` has no `href`, and no shared
    link-drawn-as-a-button style exists (search of `packages/ui/src` and `apps/dashboard/src`).
- The title row has no Add a card reader in this state. While the provider list is pending or
  failed, today's disabled Add reader stays (no box, no claim that nothing is connected; the test
  at `payments-screen.tabs.test.ts:205-232` keeps passing unchanged apart from the data-test name).
- The box is a real region: `<wt-card role="region" aria-labelledby="<heading id>">`, or a
  `<section aria-labelledby=…>` around the `wt-card` if `wt-card`'s host does not take a role
  (axe rejects `aria-labelledby` on an element with no role), so the region reads as one thing
  (watcher change 1).
- `dashboard-payments-settings` (tips, until Part 5) and Other card machines still draw underneath.

**Readers listed, no provider connected** (Q1 (a), the watcher 03:56; a state r9 does not draw,
shown in the PR's pictures and listed as such): the table draws as today; the
title row's link becomes a **secondary** Connect a card provider button in Add a card reader's
place (same click). No box.

## Task 2 — a provider connected, no readers

The table's shared empty box already draws "No card readers yet." bordered on the surface colour,
with Add a card reader in the title row (Part 2a). Q2 (b) keeps r9's second sentence, "Press Add a
card reader to pair your first one." (`payments.readers_empty_hint`), in normal weight: it goes in
through the table's `empty-action` slot, not a new box. Frame r9 draws the box left-aligned; the
shared box is centred on every page that uses it, so this keeps the shared box and lists the
difference.

## Task 3 — the provider-choice dialog loses its link (F31)

Delete the `<p><a …>` from `#renderProviderChoice()`. The test at
`payments-screen.tabs.test.ts:168-203` asserts the link's address
(`choice.querySelector("a")?.getAttribute("href")`); this is a check the spec deliberately changes,
so it becomes `expect(choice.querySelector("a")).toBeNull()` and the test's name loses "and keeps
provider setup in that choice" (listed under "Changed test checks" in the PR).
With Task 1's button replacing the title-row link, nothing reads `modules.configure_providers`
any more (`rg configure_providers` outside tests: only `payments-screen.ts:2132`, `:2169` and its
two definitions in `packages/dashboard-modules/src/i18n/module-labels.ts:49`, `:91`), so both
definitions are deleted; the implementer runs `packages/dashboard-modules`' tests for any that pin
the label list.

## Words (English and Spanish; this page has no Catalan or Valencian strings: the dashboard's only four `payments.*` ones, `strings/devices.ts:271-281`, are not these)

| Key | English | Spanish |
| --- | --- | --- |
| `payments.connect_provider_title` | Connect your card provider first | Conecta primero tu proveedor de tarjetas |
| `payments.connect_provider_body` | Card readers take card payments at the till. Connect your SumUp or Stripe account, then come back here to add your readers. | (translation guide's form) |
| `payments.readers_empty_hint` | Press Add a card reader to pair your first one. | (translation guide's form) |
| `payments.connect_provider` | Connect a card provider | Conectar un proveedor de tarjetas |

The Spanish follows `modules.configure_providers`'s "proveedores de tarjeta"/the dashboard's
"proveedor de tarjetas" (`payments.choose_provider`: "Elige un proveedor de tarjetas"); the
implementer checks both against the Spanish translation guide and uses the guide's form.

## Guide

`apps/server/src/guide/en/printers.md:153` ("choose **Configure card providers** to set one up
first") and `es/printers.md:166` name the link that goes; they name **Connect a card provider** /
**Conectar un proveedor de tarjetas** instead. Part 6 moves this section to its own page later.

## Tests (in `payments-screen.tabs.test.ts`, where the provider cases already live)

Which layer tests what (watcher change 2): `wt-card`'s look and the table empty box's look are
tested in `packages/ui`; the unsaved-changes guard is tested in `dashboard-app`. This screen's tests
check only which state shows and where the button goes.

- No provider connected, no readers: the box is there with its heading, body and button; no
  `wt-data-table`; no Add a card reader; Other card machines still drawn. Pressing the button calls
  `navigationGuardFor(window)!.write` with
  `/modules/view/card-providers/state/all/return-to/card-readers` (spied as
  `dashboard-app.unsaved-changes.test.ts:1349` does).
- No provider connected, reader list pending, then failed: no box; the table's loading shapes,
  then its error with Try again.
- No provider connected, readers listed: the table with its rows, no box, the secondary Connect a
  card provider in the title row, no Add.
- **Changed test checks** (each listed in the PR): `tabs.test.ts:51-88` is one table-driven test
  over readers-listed and no-readers rows. Its no-readers row (`{readers: [], providers: []}`)
  becomes the box state and moves to the new box test, because three of its checks pin today's
  behaviour the spec changes: the table's label (`:76`), "no `h2`" (`:79`; the box adds one) and
  the link (`:83`). Its readers-listed row keeps its checks, the link one now the secondary button.
  `tabs.test.ts:161`, `:226` and `:230` (`configure-providers` absent) take the new data-test name,
  or they would pass without checking anything.
- A provider connected, no readers: no box; the table's "No card readers yet."; Add a card reader.
- Provider list pending, then failed: no box and no Connect button at either point (today's test,
  data-test name only).
- `payments-screen.test.ts:1134-1142` ("offers provider setup when no payment provider is
  connected") moves onto the button; `:307`'s "no link" stays as "no Connect button".
- Delete controls (H4): remove the "no readers" part of the box's condition and the "readers
  listed" test fails; remove the providers' "loaded and not failing" part and the provider
  pending/failed test fails; write the readers' part as `(this.readers ?? []).length === 0` and the
  reader pending/failed test fails. One sentence each in the PR.
- The a11y suite (`payments-screen.a11y.test.ts`) gains the first-visit state.

Pictures: the two states of r9 at 1280 wide, light and dark, and the box at 390 wide, beside the
frame with the differences listed.

## Size (estimates, lines added)

| Production | Tests | Test support | Docs |
| ---------- | ----- | ------------ | ---- |
| ~80: box file 50, screen 20, strings 10 (minus the dialog link 1, minus today's link 4) | ~85 added, ~20 changed | none | ~10 (guide EN/ES, the A1854 entry in `docs/backlog.md`:676, this plan) |

## Questions

Answers (the watcher, 2026-12-06 03:56): **Q1 (a)**, the table as today with a grey Connect a card
provider in Add's place, shown in the PR's pictures as a state r9 did not draw; **Q2 (b)**, keep
both sentences as drawn (the owner approved r9 word for word; the 5 Dec rule is about refusals).

- **Q1 — readers listed, no provider connected** (not drawn in r9). Read literally, the spec would
  hide the readers, and Remove with them. (a) **recommended:** the table as today, with a
  secondary Connect a card provider in the title row in Add's place, and no box: a venue here has
  usually just disconnected on purpose to remove a reader, and a "first" heading above its readers
  would misdescribe that; (b) the approved box above the table, closer to the wording the owner
  approved; (c) the box in place of the table, hiding the readers (Remove out of reach after a
  Disconnect, so not offered as a real choice).
- **Q2 — the two instruction sentences.** r9's body ends "Connect your SumUp or Stripe account,
  then come back here to add your readers." and its no-readers line is "Press Add a card reader to
  pair your first one." The owner approved both word for word on 4 Dec, and the owner's 5 Dec rule
  is written about refusals, which these are not; so (a) applies the rule beyond its stated scope.
  For it: both tell the person what to do next while the button beside each already names the act,
  and the watcher's 5 Dec 13:28 answer to Part 1's Q2 took the same line for two confirmation
  lines. (a) **recommended:** body "Card
  readers take card payments at the till." only, and "No card readers yet." alone; both listed as
  differences from r9 with the reason; (b) as drawn.
