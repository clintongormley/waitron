# A1854 Part 1 — Card readers: what's broken (plan)

Status: cleared by the watcher 2026-12-05 13:28 (lane A questions.md): two PRs; Q1 (c), "Pair again…"
left out of Part 1 and the owner's answer goes into Part 4; Q2, both recommendations taken. A fresh
read (CHANGE, no Critical) is folded in. Spec: [2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md),
Part 1 (frames r3–r8 in `~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`). Not
fiscal; no migration, no server change, no risk trigger: light review path.

**Two pull requests**, each landing on its own (the fresh read put the whole of Part 1 at about
+450/−150 product lines, over a small item):

- **1a** (`feat/a1854-1-card-readers-fixes`): Tasks 1–3 — the list's loading and failure, the
  Delete dialog, the row menu.
- **1b** (a new branch after 1a lands): Tasks 4–5 — Details and Unpair, moved out of the shared
  editor.

**What a manager can do when both land:** see that the reader list is loading or failed to load,
with Try again that really reloads it; confirm a delete that names the reader, be told when it is
done, and, when a payment blocks it, try again from the same dialog; read a reader's details in
plain words and ask SumUp again from the dialog; see before unpairing which tills stop taking cards
on that reader.

## Lines the 5 December refusal rule changes

The owner's rule of 5 December (CLAUDE.md §3, lane rule 4) came a day after the spec. These lines
change; everything else in Part 1 is built as drawn.

| Where | Spec or today's line | Built as |
| ----- | -------------------- | -------- |
| r3 | "The box didn't answer. Check this computer's connection, then try again." | "The box didn't answer." for `connection.failed` and `connection.timed_out` (today's messages for both add what to do, `apps/dashboard/src/i18n/codes.ts:278-288`); any other code its own words where the dashboard has them, otherwise "Request unsuccessful, please try again.", all in the first sentence's language (the screen has no Catalan words yet). Try again stays as a button. |
| r4 | "Waitron couldn't reach this reader through SumUp. Check it's switched on, charged and within Wi-Fi or Bluetooth range, then press Check again." | "Waitron couldn't reach this reader through SumUp." Check again stays as a button. |
| r7 | "Finish or cancel that payment on {device}, then press Try again." | Dropped. "It's in the middle of a payment on {device}, so it can't be deleted yet." and Try again stay. |
| Delete, today | "…stays registered at {provider}. Remove it there too." / "…Remove it there too if you no longer use it." (`payments.delete_kept_at_provider`, `payments.delete_stays_at_provider`) | The "Remove it there too…" sentences go; "…the reader stays registered at {provider}." stays. |
| r6 | "Its payment history is kept. To use it again, add it with Add a card reader and choose it on its devices again." | **Q2.** Recommended: "Its payment history is kept. Adding it again doesn't bring back where it was used." (a consequence, true per CLAUDE.md §3, A1484: "its assignments stay cleared") |
| r8 | Body "…can't take payments from Waitron until you pair it again." and muted "To pair it again you'll need a new code from the reader: open Settings, then Pairing, on the Solo." | **Q2.** Recommended: body "{name} stays in this list, but can't take payments from Waitron. On its own it works as a standalone {provider} reader."; the muted line dropped. Both r8 lines suggest pairing again brings back this entry, which it does not (Q1). |

r6 and r8 are confirmations, not refusals, so the rule's letter may not cover them; the owner's "A
lot of my changes consist in removing that second sentence" suggests it does.

## Q1 — "Pair again…" would leave the old reader behind

Pairing with a code always inserts a NEW `card_readers` row (`apps/server/src/payments-readers-routes.ts:145-153`),
and CLAUDE.md §3 (owner, 2026-11-10, A1484) says "a new provider reference gets a new id". Unpair
sets only `disabledAt` and `unpairedAt` (`apps/server/src/card-reader-delete.ts:238-247`), so the
devices and profiles that chose the old row keep pointing at it. "Pair again…" as drawn would show
two "Old Solo" rows, and the tills that used the old one would still point at the dead row. (If
SumUp ever returned the old reference, the unique index `card_readers_provider_ref_key` would
refuse the pairing instead.)

- (a) Let a code pairing started from "Pair again…" take over the unpaired row: same id, name and
  device choices, new provider reference. Changes the A1484 rule; a server change; owner decision.
- (b) Pair a new reader with the name filled in; the old row stays (duplicate, tills lose it).
- (c) **Recommended now:** leave "Pair again…" out of Part 1. The owner answers (a) or (b), and it
  goes into Part 4 with the pairing dialog it opens.

## Tasks

Each task: failing test first, focused tests per task, one implementer each
(`subagent_type: "implementer"`). `apps/dashboard/src/screens/payments-screen.ts` is at 2,684 of
its 2,750-line cap (`scripts/product-file-size-limits.json:12`); the cap is never raised.

### PR 1a

1. **`wt-delete-dialog` (packages/ui).**
   (a) The kept-history line (`.irreversible`) in normal weight for every caller (spec Part 1; the
   same change A1851 Part 4 asks for Devices, lane D; whoever lands second keeps it). About 30
   callers; only `wt-delete-dialog.test.ts:746` checks a weight (a refusal line's).
   _2026-12-07 (A1930): reversed; `.irreversible` is bold again and the kept line is the plain `note`._
   (b) A full-copy option that names the target in the heading only, with no separate bold name
   line. (The summary form already names it in the heading but has one group, not the two r6 draws.)
   (c) An optional `refused(impact)` copy hook: when it returns `{ heading, lines }`, the dialog
   shows that heading and those lines as paragraphs, and its footer is Cancel plus a primary Try
   again that sends `wt-delete-retry`; no disabled Delete. When it returns nothing, today's refusal
   list and disabled Delete stay. (`closeOnly` with `blocked-detail` cannot do this: its heading is
   fixed and its second button is secondary, `wt-delete-dialog.ts:333-389`.)
   Tests: `wt-delete-dialog.test.ts` cases for each, a deletion control for (c), and the new state
   in its `*.a11y.test.ts` in both themes.
2. **Reader delete words and the toast (dashboard).** `readerDeleteCopy` takes the reader's name
   and provider: heading "Delete {name}?" (the name from the readers list until the impact
   arrives), "At {provider}" over "It's unpaired from your {provider} account", "Where it's used
   now" over today's chosen/default lines, the kept line (Q2), the shortened provider lines (table).
   `refused` answers only when `reader.payment_in_progress` is the impact's ONLY refusal: heading
   "{name} is taking a payment", line "It's in the middle of a payment on {device}, so it can't be
   deleted yet." (unnamed: "It's in the middle of a payment, so it can't be deleted yet."). With
   another refusal beside it, today's list shows both (a defensive path: the impact read sets
   `acceptRegistrationKept`, so today it never adds `reader.provider_disconnected`,
   `card-reader-delete.ts:53,102`). The impact
   read is live, so the dialog also leaves the refused state by itself; Try again is the backstop.
   A payment starting between the read and the Delete press keeps today's send refusal (an unlikely
   race, left as is). After a successful delete, a `wt-toast` "{name} deleted" (the shared piece,
   used as `product-list-action-feedback.ts` uses it). English and Spanish strings. Tests:
   `reader-delete-copy.test.ts`, `payments-screen.delete.test.ts`.
3. **Loading, a failed load, no Refresh, the menu (dashboard).** (2026-12-05, after review: built
   on `wt-data-table`'s `.loading` and `.readError` instead of the boxes below, because
   `scripts/read-error-retry.test.ts` refuses a hand-made retry notice and the owner chose grey
   shapes and the shared notice for every dashboard page on 2026-12-02.) While the readers list has not
   arrived: a bordered box, spinner and muted "Checking card readers…" in the table's place. When
   `listReaders` fails: a danger-tinted box with bold "Couldn't load your card readers." and the
   cause line (table above), and a secondary Try again that reruns the whole `#load` (a rerun reads
   again: the failed watch is released, `query-controller.ts:30`, and its cache entry dropped,
   `live-data.ts:103-110`). A failed readers list shows only in that box, not also in the page alert
   (one handler serves all three list reads, `payments-screen.ts:532-540`); the other two reads'
   failures keep the alert. The Refresh button and any state only it used go. Row menu: Edit…,
   Details, QR label…, divider, "Unpair from {provider}…" without `variant="danger"`, red Delete…
   (today QR label comes before Details, `payments-screen.ts:2231-2250`; the divider and 44 px rows
   already exist, `packages/ui/src/components/wt-row-actions.ts:27,57,115`). Tests:
   `payments-screen.test.ts` (loading, failure, Try again recovers, Refresh gone, menu order and
   colour).
   **Docs for 1a:** `docs/developers/design-system.md`'s `wt-delete-dialog` paragraphs (about lines
   7135–7158: the bold name, "keep Delete visible and disabled") gain the two new options; the
   backlog's A1854 entry says 1a landed.

### PR 1b

Edit, Details and Unpair share `#renderEditor` and its save path today (`payments-screen.ts:1050-1075`,
`:2378-2500`: `busy`, `dialogError`, `#readerOperation`). 1b moves Details and Unpair out, each with
its own state; Edit stays in the screen.

4. **Details** → `apps/dashboard/src/widgets/reader-details-dialog.ts`. Title the name alone; under
   it a status dot and word (a small `reader-status-dot` render helper, reused by Part 2's table;
   agreed with A1851's Devices if lane D has drawn one by then, never two): success fill Online,
   warning fill Offline, a hollow muted ring Unknown, Unpaired and Unavailable, the small spinner
   while checking or pairing. One sentence: Unknown or Offline → "Waitron couldn't reach this reader
   through {provider}."; timed out (the box did not answer the dashboard) → "The box didn't
   answer."; others none. Then the two-column list with muted labels: Last seen
   (`formatRecentMinute`, as Devices: it prints "Yesterday 23:14", not "at", in the browser's time
   zone, not the venue's; both listed as differences from r4), Carried by ("Nobody" muted),
   Connection ("Wi-Fi"; `btle` → "Bluetooth"), Model (SumUp's model value as "SumUp Solo"; an
   unknown value as reported), Serial number, Software (today "Firmware"). Activity goes; a value
   the provider did not send is left out. Footer Close and teal Check again, which re-reads this
   reader's status and redraws. Tests: `reader-details-dialog.test.ts` and the Details cases in
   `payments-screen.test.ts`.
5. **Unpair** → `apps/dashboard/src/widgets/reader-unpair-dialog.ts`. Title "Unpair {name} from
   {provider}?"; the body (Q2). "These stop taking cards on it" over one line per device from
   `getReaderDeleteImpact` (read only): `device_reader` → "{device} (chosen on the device)",
   `device_reader_default` → "{device} (from its profile)" (`card-reader-delete.ts:105-118,151-156`);
   deleted devices (`deleted: true`) left out; the section left out when no device uses it. While
   that read runs, a muted spinner line "Checking which tills use it…"; if it fails, "Couldn't load
   which tills use it." in its place. Unpair stays available in both. Footer Cancel and Unpair in a
   new `danger-outline` `wt-button` variant (`packages/ui-core`: red text and border on the surface;
   token-painting test and both-theme a11y case). Today's unpair failure message stays. Tests:
   `reader-unpair-dialog.test.ts`, the Unpair cases in `payments-screen.test.ts`.
   **Docs for 1b:** the guide's Card readers section (`apps/server/src/guide/en/printers.md:145`,
   and `es/`) re-read for any sentence Part 1 made untrue (Part 6 rewrites it); the backlog entry.

## Checks

Focused: the test files above; the `wt-delete-dialog` and ui-core button suites; every other
`wt-delete-dialog` caller's tests once after Task 1; `scripts/shared-ui-users.test.ts`,
`scripts/shared-delete-dialog.test.ts`, `scripts/no-hardcoded-chrome-views.test.ts`,
`scripts/primary-coloured-text.test.ts`, `scripts/product-file-size.test.ts`,
`scripts/english-only.test.ts`. Pictures beside the frames each PR changes (1a: r3, r5, r6, r7;
1b: r4, r8), light and dark, 1280 wide, with the differences listed (the table's lines, the missing
Pair again, Last seen's wording).

## Spanish

New Spanish strings follow today's page ("Desvincular" for unpair). The spec's switch to the
"Emparejar" family ("The words") touches the pairing dialogs and goes with Part 4.
