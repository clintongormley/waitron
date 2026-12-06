# A1854 Part 3 — Card readers: the first visit (plan)

Status: written 2026-12-06 for the watcher's approval. Spec:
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

- Shown when the provider list has loaded (not pending, not failed), no provider is `connected`,
  and the reader list has loaded with no readers. It takes the table's place: the `wt-data-table`
  is not drawn, and nor is the reader-from-profile note.
- A bordered surface box (`--wt-color-border`, `--wt-radius-md`, `--wt-color-surface`), max width
  720 px (`45rem`), padding `--wt-space-6` (24 px; the frame's 28 px is not a token, and the table's
  own empty box uses `--wt-space-6`), content left-aligned:
  - `<h2>` "Connect your card provider first" (`payments.connect_provider_title`), 18 px bold
    (`--wt-font-size-lg` if that is 18 px; the implementer checks the token);
  - one paragraph (`payments.connect_provider_body`; wording in Q2);
  - a primary `wt-button`, **Connect a card provider** (`payments.connect_provider`,
    `data-test=connect-provider`), whose click goes to `CARD_PROVIDERS_FROM_READERS_PATH` with
    `location.assign`, as other dashboard screens leave for another page
    (`floor-plan-editor.ts:518`). `wt-button` has no `href`, and no shared link-drawn-as-a-button
    style exists (grep of `packages/ui/src` and `apps/dashboard/src`), so a button that navigates
    is the cheapest honest choice; if the implementer finds a shared one, it uses that.
- The title row has no Add a card reader in this state. While the provider list is pending or
  failed, today's disabled Add reader stays (no box, no claim that nothing is connected; the test
  at `payments-screen.tabs.test.ts:205-232` keeps passing unchanged apart from the data-test name).
- The heading takes the box's `aria-labelledby`, so the region reads as one thing.
- `dashboard-payments-settings` (tips, until Part 5) and Other card machines still draw underneath.

**Readers listed, no provider connected** (Q1's recommendation): the table draws as today; the
title row's link becomes a **secondary** Connect a card provider button in Add a card reader's
place (same click). No box.

## Task 2 — a provider connected, no readers

No code beyond Task 1's condition: the table's shared empty box already draws "No card readers
yet." bordered on the surface colour, with Add a card reader in the title row (Part 2a). Frame r9
draws it left-aligned with a second sentence in normal weight; the shared box is centred on every
page that uses it, so this keeps the shared box and lists the difference (Q2 covers the sentence).
If Q2's answer keeps the sentence, it goes in through the table's `empty-action` slot, not a new
box.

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

## Words (English and Spanish; the dashboard has no Catalan or Valencian `payments.*` strings)

| Key | English | Spanish |
| --- | --- | --- |
| `payments.connect_provider_title` | Connect your card provider first | Conecta primero tu proveedor de tarjetas |
| `payments.connect_provider_body` | per Q2 | per Q2 |
| `payments.connect_provider` | Connect a card provider | Conectar un proveedor de tarjetas |

The Spanish follows `modules.configure_providers`'s "proveedores de tarjeta"/the dashboard's
"proveedor de tarjetas" (`payments.choose_provider`: "Elige un proveedor de tarjetas"); the
implementer checks both against the Spanish translation guide and uses the guide's form.

## Guide

`apps/server/src/guide/en/printers.md:153` ("choose **Configure card providers** to set one up
first") and `es/printers.md:166` name the link that goes; they name **Connect a card provider** /
**Conectar un proveedor de tarjetas** instead. Part 6 moves this section to its own page later.

## Tests (in `payments-screen.tabs.test.ts`, where the provider cases already live)

- No provider connected, no readers: the box is there with its heading, body and button; no
  `wt-data-table`; no Add a card reader; Other card machines still drawn. Pressing the button calls
  `location.assign` with `/modules/view/card-providers/state/all/return-to/card-readers` (stub
  `location.assign` with `vi.spyOn`; if jsdom/browser mode will not allow it, the click handler
  takes an injectable navigate, as the implementer finds simplest).
- No provider connected, readers listed: the table with its rows, no box, the secondary Connect a
  card provider in the title row, no Add. (This is today's `tabs.test.ts:59-88` case with the link
  assertion changed to the button: a deliberately changed check, listed in the PR.)
- A provider connected, no readers: no box; the table's "No card readers yet."; Add a card reader.
- Provider list pending, then failed: no box and no Connect button at either point (today's test,
  data-test name only).
- `payments-screen.test.ts:1134-1142` ("offers provider setup when no payment provider is
  connected") moves onto the button; `:307`'s "no link" stays as "no Connect button".
- Delete controls (H4): remove the "no readers" part of the box's condition and the "readers
  listed" test fails; remove the "loaded and not failing" part and the pending/failed test fails.
  One sentence each in the PR.
- The a11y suite (`payments-screen.a11y.test.ts`) gains the first-visit state.

Pictures: the two states of r9 at 1280 wide, light and dark, and the box at 390 wide, beside the
frame with the differences listed.

## Size (estimates, lines added)

| Production | Tests | Test support | Docs |
| ---------- | ----- | ------------ | ---- |
| ~70: box file 50, screen 15, strings 6 (minus the dialog link 1, minus today's link 4) | ~70 added, ~15 changed | none | ~10 (guide EN/ES, backlog entry, this plan) |

## Questions

- **Q1 — readers listed, no provider connected** (not drawn in r9). (a) **recommended:** the table
  as today, with a secondary Connect a card provider in the title row in Add's place, and no box;
  (b) the box above the table; (c) the box in place of the table, hiding the readers (Remove would
  then be out of reach after a Disconnect, so not offered as a real choice).
- **Q2 — the two instruction sentences, under the owner's 5 Dec rule.** r9's body ends "Connect
  your SumUp or Stripe account, then come back here to add your readers." and its no-readers line
  is "Press Add a card reader to pair your first one." Neither is a refusal, but both tell the
  person what to do next, and the button beside each already names the act (the watcher's 13:28
  answer to Part 1's Q2 took the same line for confirmations). (a) **recommended:** body "Card
  readers take card payments at the till." only, and "No card readers yet." alone; both listed as
  differences from r9 with the reason; (b) as drawn.
