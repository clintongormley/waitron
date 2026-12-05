# A1854 Part 1 — Card readers: what's broken (plan)

Status: plan, for the watcher's approval (lane A, 2026-12-05). Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), Part 1
(frames r3–r8 in `~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`). Branch
`feat/a1854-1-card-readers-fixes`. One pull request. Not fiscal; no migration, no server change,
no risk trigger: light review path.

**What a manager can do when it lands:** see that the reader list is loading or failed to load,
with Try again that really reloads it; read a reader's details in plain words and ask SumUp again
from the dialog; see before unpairing which tills stop taking cards on that reader; confirm a
delete that names the reader, be told when it is done, and, when a payment blocks it, try again
from the same dialog.

## Lines in the spec that the 5 December refusal rule changes

The owner's rule of 5 December (CLAUDE.md §3, lane rule 4) came a day after the spec. These lines
change; everything else in Part 1 is built as drawn.

| Frame | Spec line                                                                                                                 | Built as                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| r3    | "The box didn't answer. Check this computer's connection, then try again."                                                | The failure's cause only ("The box didn't answer." for no answer; the code's own message otherwise). Try again stays as a button. |
| r4    | "Waitron couldn't reach this reader through SumUp. Check it's switched on, charged and within Wi-Fi or Bluetooth range, then press Check again." | "Waitron couldn't reach this reader through SumUp." Check again stays as a button. |
| r7    | "Finish or cancel that payment on {device}, then press Try again."                                                       | Dropped. "It's in the middle of a payment on {device}, so it can't be deleted yet." and Try again stay. |
| r6    | "Its payment history is kept. To use it again, add it with Add a card reader and choose it on its devices again."        | **Question Q2.** Recommended: "Its payment history is kept. Adding it again doesn't bring back where it was used." (a consequence, not an instruction; true per CLAUDE.md §3, A1484: "its assignments stay cleared") |
| r8    | "To pair it again you'll need a new code from the reader: open Settings, then Pairing, on the Solo."                     | **Question Q2.** Recommended: "Pairing it again needs a new code from the reader." |

r6 and r8 are confirmations, not refusals, so the rule's letter may not cover them; the owner's "A
lot of my changes consist in removing that second sentence" suggests it does.

## Question Q1 — "Pair again…" would leave the old reader behind

Pairing with a code always inserts a NEW `card_readers` row (`apps/server/src/payments-readers-routes.ts:135-153`;
SumUp returns a new reference, `packages/payments-sumup/src/card-provider.ts:197`), and CLAUDE.md §3
(owner, 2026-11-10, A1484) says "a new provider reference gets a new id". Unpair keeps the devices'
and profiles' choice of the old row (`markCardReaderUnpaired`, `apps/server/src/card-reader-delete.ts:238`,
sets only `disabledAt`/`unpairedAt`). So "Pair again…" as drawn would show two "Old Solo" rows,
and the tills that used the old one would still point at the dead row.

- (a) Let a code pairing started from "Pair again…" take over the unpaired row: same id, name and
  device choices, new provider reference. Changes the A1484 rule; a server change; owner decision.
- (b) Pair a new reader with the name filled in; the old row stays (duplicate, tills lose it).
- (c) **Recommended for this PR:** leave "Pair again…" out of Part 1; build everything else. The
  owner answers (a) or (b), and it goes into Part 4 with the pairing dialog it opens.

## Tasks

Each task: failing test first (`superpowers:test-driven-development`), focused tests per task, one
implementer each (`subagent_type: "implementer"`). `apps/dashboard/src/screens/payments-screen.ts`
is at 2,684 of its 2,750-line cap (`scripts/product-file-size-limits.json:12`): Tasks 3–4 move the
Details and Unpair dialogs into widget files; the cap is never raised.

1. **`wt-delete-dialog` (packages/ui) — three additions, every caller kept.**
   (a) The kept-history line (`.irreversible`) in normal weight for every caller (spec Part 1; the
   same change A1851 Part 4 asks for Devices, lane D; whoever lands second keeps it).
   (b) A copy option that puts the target's name in the heading only: no separate bold name line.
   (c) An optional `refused(impact)` copy hook: when it returns `{ heading, lines }`, the dialog
   shows that heading and those lines as paragraphs, and its footer is Cancel plus a primary Try
   again that sends `wt-delete-retry` (re-reads the impact); no disabled Delete. Refusals the hook
   does not answer keep today's list. Tests: `wt-delete-dialog.test.ts` cases for each, a deletion
   control for (c), and the new state in its `*.a11y.test.ts` in both themes.
2. **Reader delete words and the toast (dashboard).** `readerDeleteCopy` takes the reader's name and
   provider: heading "Delete {name}?" (name from the readers list before the impact arrives),
   "At {provider}" over "It's unpaired from your {provider} account", "Where it's used now" over
   today's chosen/default lines, the kept line (Q2), and `refused` for `reader.payment_in_progress`:
   "{name} is taking a payment" / "It's in the middle of a payment on {device}, so it can't be
   deleted yet." (unnamed: "It's in the middle of a payment, so it can't be deleted yet."). The
   refused state comes from the impact read; a payment starting between that read and the Delete
   press keeps today's send refusal (`retryCode` stays `reader.provider_disconnected`,
   `payments-screen.ts:518`): an unlikely race, left as is.
   After a successful delete, a `wt-toast` "{name} deleted" (the shared piece, as
   `product-list-action-feedback.ts` uses it). English and Spanish strings. Tests:
   `reader-delete-copy.test.ts`, `payments-screen.delete.test.ts`.
3. **Loading, a failed load, no Refresh (dashboard).** While the readers list has not arrived:
   a bordered box, spinner and muted "Checking card readers…" in the table's place. When
   `listReaders` fails: a danger-tinted box with bold "Couldn't load your card readers." and the
   cause line (table above), and a secondary Try again that reruns the whole `#load` (list, then
   statuses). The Refresh button and any state only it used go. Other page messages keep today's
   alert. Tests: `payments-screen.test.ts` (loading, failure, Try again recovers, Refresh gone).
4. **Details (dashboard).** Into `apps/dashboard/src/widgets/reader-details-dialog.ts`. Title the
   name alone; under it a status dot and word (a small `reader-status-dot` render helper beside it,
   which Part 2 reuses for the table: success fill Online, warning fill Offline, a hollow muted ring
   Unknown/Unpaired, the small spinner while checking or pairing); for Unknown or Offline the one
   sentence above. Then the two-column list with muted labels: Last seen (`formatRecentMinute`, as
   Devices), Carried by ("Nobody" muted), Connection ("Wi-Fi"; `btle` → "Bluetooth"), Model (SumUp's
   model value printed as "SumUp Solo"; an unknown value as reported), Serial number, Software
   (today "Firmware"). Activity goes; a value SumUp did not send is left out. Footer Close and teal
   Check again, which re-reads this reader's status and redraws. Tests: a new
   `reader-details-dialog.test.ts` and the Details cases in `payments-screen.test.ts`.
5. **Unpair and the row menu (dashboard, ui-core).** Into `apps/dashboard/src/widgets/reader-unpair-dialog.ts`.
   Title "Unpair {name} from {provider}?"; the body sentence; "These stop taking cards on it" over
   one line per device from the delete impact read (`getReaderDeleteImpact`, read only): chosen →
   "{device} (chosen on the device)", profile default → "{device} (from its profile)"; the section
   is left out when no device uses it; the muted line (Q2). Footer Cancel and Unpair in a new
   `danger-outline` `wt-button` variant (ui-core: red text and border on the surface; token-painting
   test and both-theme a11y case). Row menu: "Unpair from {provider}…" loses `variant="danger"`, so
   only Delete is red. Today's unpair failure message stays. Tests: a new
   `reader-unpair-dialog.test.ts`, the menu case in `payments-screen.test.ts`.
6. **Docs.** `docs/backlog.md` A1854 entry: Part 1 done, Q1's outcome noted where it lands. The
   guide's Card readers section (`apps/server/src/guide/en/printers.md:145`, and `es/`) is re-read
   for any sentence Part 1 makes untrue; Part 6 rewrites it.

## Checks

Focused: the test files above; `pnpm --filter @waitron/ui exec vitest run src/components/wt-delete-dialog`
and the ui-core button suites; `scripts/shared-ui-users.test.ts`,
`scripts/no-hardcoded-chrome-views.test.ts`, `scripts/primary-coloured-text.test.ts`,
`scripts/product-file-size.test.ts`, `scripts/english-only.test.ts`. Every other `wt-delete-dialog`
caller's tests run once after Task 1 (the weight change reaches them all). Pictures beside r3–r8,
light and dark, 1280 wide, with the differences listed (the Q2 lines and the missing Pair again
among them). Size estimate: product about +250/−90 lines.

## Spanish

New Spanish strings follow today's page ("Desvincular" for unpair). The spec's switch to the
"Emparejar" family ("The words") touches the pairing dialogs and goes with Part 4.
