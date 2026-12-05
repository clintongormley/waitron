# A1854 Part 1b — Card readers: one Remove action, and Details (plan)

Status: draft for the watcher's approval; a fresh read (CHANGE, no Critical) is folded in. Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), Part 1
(frames r4, r5, r8 in `~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`). Part 1's
first plan, [2026-12-05-a1854-part1-card-readers-fixes.md](2026-12-05-a1854-part1-card-readers-fixes.md),
landed as PR 1a (#5270); its Tasks 4–5 are replaced by this plan. Not fiscal; no migration.

**The owner's decision this plan builds (watcher, lane A questions.md, 2026-12-05 15:27):** "Unpair
and Delete become one action, Remove": "One action: Remove (Recommended)". Remove takes the reader
out of the SumUp account and off Waitron's list together; frame r8's "Pair again…" is dropped; to
use the reader again a manager uses Add a card reader. Where the provider cannot unpair, Remove only
takes it off the list. If SumUp refuses the removal, nothing changes in Waitron and the refusal says
what failed. CLAUDE.md §3's card-reader sentences and the staff guide change in the same PR.

**What a manager can do when this lands:** remove a card reader in one step, from its row menu,
which takes it out of SumUp and off the list; see, if SumUp refuses, that nothing changed; read a
reader's details in plain words and ask SumUp again from the dialog.

## What Delete already does, and what changes on the server

Delete already takes a paired SumUp reader out of the SumUp account before taking it off the list:
the delete plan's `unpairAtProvider` is true for a still-paired reader whose provider can unpair and
is connected (`apps/server/src/card-reader-delete.ts:80-91`), and the route then calls the provider,
marks the row unpaired and deletes it (`apps/server/src/payments-reader-adoption-routes.ts:207-219`).
Where the provider cannot unpair (Stripe, `packages/payments-stripe/src/card-provider.ts:190`) or is
disconnected, Delete only takes it off the list (`provider_registration_stays` /
`provider_registration_kept`). So **Remove is today's Delete under the owner's name**; the server
work is the refusal and retiring Unpair:

1. **A refused removal changes nothing.** Today Delete switches the reader off
   (`disabledAt`) in its first transaction, before the provider call, so no payment picks it during
   the call (`card-reader-delete.ts:202-219`), and leaves it switched off when the call fails. The
   test `payments-api.test.ts:2503` pins that ("the switch-off before it committed and the reader
   not deleted"). After this PR, a failed provider call switches the reader back on in a transaction
   of its own, then rethrows the same error. The switch-off before the call stays. The undo:
   - is guarded by `unpairedAt` and `deletedAt` both null and `disabledAt` still the time this
     delete wrote (nothing else writes `disabledAt` while the reader is held: the delete,
     `markCardReaderUnpaired` and the adopt route, which the hold refuses);
   - switches it back on only while the provider is still connected and turned on. Disconnect and
     the provider's Turn off refuse only while a reader is ACTIVE
     (`payments-provider-settings-routes.ts:240`, `:268-271`) and do not see the hold, so a
     Disconnect during the call is accepted (`payments-api.test.ts:2678`); switching back on then
     would leave an active reader on a disconnected provider. That case stays switched off and
     answers `reader.provider_disconnected` as today; `:2678` is unchanged;
   - runs on the venue database without the session check (`gated`), because it undoes this
     request's own write: a session ending during the SumUp call must not leave the reader off. If
     the undo itself fails, it is logged and the provider's error is still the answer;
   - for a rejected SumUp key: **Q1**.
   A provider answer that never arrived (`unreachable`) is treated like a refusal: SumUp may already
   have removed it, so payments on that reader may fail at SumUp until a second Remove, which then
   finishes because SumUp answers 404 for a reader it no longer knows and the client counts that as
   removed (`packages/payments-sumup/src/sumup-client.ts:455`). Hence the refusal says "nothing
   changed in Waitron", not "nothing changed".
2. **The Unpair route goes.** `POST /management-api/payments/readers/:id/unpair`
   (`payments-readers-routes.ts:217-238`) is deleted. Its one other caller is the SumUp pairing
   dialog's clean-up of a row whose pairing never completed
   (`packages/payments-sumup/src/dashboard/sumup-add-reader.ts:269-290`); it switches to
   `DELETE /management-api/payments/readers/:id`, so a failed pairing leaves no row at all (today
   it leaves an "Unpaired" row in the list, which would now need a Remove by hand). `reader.unpair_unsupported`
   is thrown only by that route and is retired with it (`apps/server/src/errors.ts`,
   `payments-api-errors.ts`, `apps/dashboard/src/i18n/codes.ts`). `markCardReaderUnpaired`, the
   `unpairedAt` marker, the in-progress hold and the adoption rules stay: Remove still uses them.
3. **What stays possible:** a row unpaired but not deleted is still reachable when a payment starts
   during the provider call (`payments-api.test.ts:2766`); the list keeps its "Unpaired" status for
   it, and Remove takes it off without calling the provider. A server stop during the provider call
   leaves the reader switched off ("Unavailable"); because Delete writes `disabledAt` only when none
   is set (`card-reader-delete.ts:214`), a later failed Remove does not switch it back on, and a
   successful one removes it; Add brings it back through the adopt route's "enabled" outcome
   (`payments-reader-adoption-routes.ts:133-139`). Both are rare and left as they are.

**Risk path:** removing a route another package calls (`packages/payments-sumup`) is a
cross-package contract, so Tasks 1–2 take a per-task reviewer and the branch the full
`/finish-branch` wave. Task 4 (Details) alone would be the light path.

## Words

| Where | Today | After |
| ----- | ----- | ----- |
| Row menu | "Unpair from {provider}…", red "Delete…" | red "Remove…" only (the owner's word; Devices keeps "Delete", A1851) |
| Dialog heading | "Delete {name}?" | "Remove {name}?" |
| Confirm button | "Delete" | "Remove" |
| Toast | "{name} deleted" | "{name} removed" |
| Refused, payment line | "…so it can't be deleted yet." | "…so it can't be removed yet." |
| `reader.unpair_failed` | "The provider did not confirm the unpairing. The reader is unavailable; try again." | "{provider} didn't confirm the removal. Nothing changed in Waitron." where the dashboard can name the provider, otherwise "The card provider didn't confirm the removal. Nothing changed in Waitron." |
| `reader.unpair_in_progress` | "That card reader is being unpaired or deleted. Try again when that finishes." | "That card reader is already being removed." |
| `reader.removed_while_adding` | "…while it was being added. Check the list and try again." | "That card reader was being removed while it was being added." (a failed removal also cancels an Add, `payments-api.ts:244-247`) |

The last two drop their next-step sentence under the 5 December rule because this PR makes their
"unpaired or deleted" wording stale; lane I's A1879 keeps the rest of the dashboard's old refusals.
Spanish: the dashboard's `action.remove` is already "Eliminar", so the Spanish dialog and menu keep
"Eliminar"; the provider and in-progress lines follow ("no confirmó la eliminación. No ha cambiado
nada en Waitron", "Ese lector de tarjetas ya se está eliminando."). Catalan only where the key has a
Catalan entry today. "At {provider}" / "It's unpaired from your {provider} account" and the kept
line stay as 1a built them.

## Tasks

Each: failing test first, focused tests per task, one implementer each
(`subagent_type: "implementer"`). `apps/dashboard/src/screens/payments-screen.ts` is at 2,720 of its
2,750-line cap (`scripts/product-file-size-limits.json`); the cap is never raised, and Tasks 3–4
shrink it.

1. **Server: a refused removal changes nothing; Unpair route gone.** `card-reader-delete.ts` gains
   `undoCardReaderSwitchOff(tx, id, at)` (the guarded update above); the DELETE route calls it in
   its own `gated` transaction when `removeAtProvider` throws, then rethrows. Delete the unpair
   route and `reader.unpair_unsupported`. Tests (`payments-api.test.ts`):
   - change `:2503` to expect the reader exactly as before (`active: true`, `disabledAt` null) with
     the same 502 body, and the "passes a provider's own refusal through unwrapped" case (`:2529`)
     to check the reader is still active (Changed test checks, with the owner's 15:27 decision).
     `:2678` (Disconnect during the call) stays as it is and now also proves the undo's provider
     check: with the check deleted it fails.
   - new: a Remove refused by the provider, then a second Remove that succeeds, calls the provider
     twice and deletes the reader; a Remove whose session ends during the provider call still
     switches the reader back on.
   - `:2831`'s "a failed unpair leaves it switched off" becomes "a failed removal switches it back
     on", keeping its in-progress refusals.
   - Unpair-route cases, each moved or mapped (the PR lists every pair):
     `:1162` (idempotent vendor removal) → the new retry case; `:1251` (provider disconnected
     during Unpair) → `:2678`; `:1269` (`logReason: "unknown"`), `:1359` (401, 403, 503, 429),
     `:1371`, `:1383` → flipped to `unpairLogReason`'s existing `"delete"` route (`:1390` alone
     checks only a JSON 401); `:1291` (provider's own refusal) → `:2529`; `:1773` (rename is local)
     → keep its rename half; `:1814` (Add refused after unpair until the provider lists it again) →
     `:1749`, `:1535`, `:1706`, checked to pin it, else moved; `:1894`
     (`reader.unpair_unsupported`) goes with the code; `:2067`, `:2120` (route lists) lose the
     route; `:2719` and `:2794` build their unpaired-not-deleted row with `markCardReaderUnpaired`
     directly instead of the route; `:2899` → `:2831`; `:2933`'s Unpair round of the
     removed-while-adding loop goes (its Delete round stays); `:3015` drops unpair from its list.
   - the rejected-key path end to end, per Q1's answer.
   Guards: `scripts/errors-reachable.test.ts`, `scripts/alert-codes.test.ts`,
   `card-reader-delete.db.test.ts`.
2. **SumUp pairing clean-up uses Delete.** `packages/payments-sumup/src/dashboard/client.ts`:
   `unpairReader` becomes `deleteReader(id)` (`DELETE …/readers/:id`); `#unpairOrphan` calls it
   (renamed `#removeOrphan`), still best-effort and still checking `paired` first. Tests:
   `sumup-add-reader.test.ts` and `.unsaved.test.ts` assert the DELETE request where they asserted
   the POST (Changed test checks: the route the owner's decision retires).
3. **Dashboard: one Remove action.** Row menu: Edit…, Details, QR label…, divider, red Remove…
   (the Unpair entry goes). `readerDeleteCopy` takes the words above; the toast reads
   "{name} removed" (`reader-deleted-notice.ts`). The `unpair` mode of `#renderEditor`, its strings
   (`payments.unpair`, `payments.unpair_dialog`, `payments.unpair_warning`,
   `payments.unpair_failed_unchanged`) and `PaymentsApi.unpairReader`
   (`apps/dashboard/src/api/payments-api.ts:240`) go; the three refusal messages change as above
   (EN/ES, CA where present). Tests: `payments-screen.test.ts`, `payments-screen.delete.test.ts`
   (including `:210`), `reader-delete-copy.test.ts`, `apps/dashboard/src/i18n/codes.test.ts:816-821`
   (the retired code's messages), `apps/dashboard/src/api/client.test.ts:167`; the unpair cases in `payments-screen.test.ts`,
   `payments-screen.disable.test.ts`, `payments-screen.save-state.test.ts` and
   `payment-readers.unsaved.test.ts` go or move to Remove, each named in the PR.
4. **Details** → `apps/dashboard/src/widgets/reader-details-dialog.ts`, as the first plan's Task 4
   (cleared 13:28): title the name alone; under it a status dot and word (a small
   `reader-status-dot` helper, reused by Part 2's table; agreed with A1851's Devices if lane D has
   drawn one by then, never two): success fill Online, warning fill Offline, a hollow muted ring
   Unknown, Unpaired and Unavailable, the small spinner while checking or pairing. One sentence:
   Unknown or Offline → "Waitron couldn't reach this reader through {provider}."; the box not
   answering → "The box didn't answer."; others none. Then the two-column list with muted labels:
   Last seen (`formatRecentMinute`, as Devices: "Yesterday 23:14" in the browser's time zone; both
   listed as differences from r4), Carried by ("Nobody" muted), Connection ("Wi-Fi"; `btle` →
   "Bluetooth"), Model (SumUp's model value as "SumUp Solo"; an unknown value as reported), Serial
   number, Software (today "Firmware"). Activity goes; a value the provider did not send is left
   out. Footer Close and teal Check again, which re-reads this reader's status and redraws. The
   `details` mode of `#renderEditor` goes, leaving it Edit only. Tests:
   `reader-details-dialog.test.ts` (with its `*.a11y.test.ts`, both themes, if it adds a `wt-*`
   piece) and the Details cases in `payments-screen.test.ts`.
5. **Docs, in the same PR.**
   - CLAUDE.md §3, the "A deleted receipt or kitchen printer…" entry, from "A deleted card
     reader…" to "Unpair stays available where the provider supports it": Remove takes a card
     reader out of its provider account, where the provider can do that and is connected, and off
     the list together; if the provider refuses, nothing changes (owner, 2026-12-05). A removed
     reader whose registration was left at the provider comes back under its id, name and slip
     setting when a provider-verified Add finds the same reference, its assignments cleared; one
     removed at the provider is not brought back; a new provider reference gets a new id. The
     printer and device sentences stay as they are.
   - `docs/developers/conventions-ui.md:1287-1294`, the card-reader paragraph, to match (and its
     guard list: the Unpair cases are gone).
   - Guide: `apps/server/src/guide/en/printers.md:160-164` and `es/printers.md:172-176`: Delete
     becomes Remove ("Eliminar" in Spanish stays), the Unpair paragraph goes, the "add a deleted
     reader again" paragraph says "removed".
   - The spec gets a dated note in Part 1 (Remove replaces Unpair and Delete; r8 is not built) and
     in Part 6 ("Unpair or delete" becomes "Remove"). The backlog's A1854 entry.
   - `docs/developers/design-system.md:7219-7231` and `:5453` (the card-reader dialog paragraphs:
     "Unpair from …", "a failed provider unpair leaves the reader unavailable", "While Delete or
     Unpair is at the provider…").
   - Guide `apps/server/src/guide/en/modules.md:27, 33, 56` and `es/modules.md:30, 35, 59` ("remove
     or unpair its readers", "desvincular").
   - `docs/backlog/payments.md:441-450`, the owner's 2026-10-10 decision on deleting a reader still
     paired at SumUp: its "leaves the reader switched off … Disconnect needs every SumUp reader
     switched off first" recovery is rewritten for Q1's answer (the 10 Oct decision itself, delete
     in Waitron only while the account is not connected, stays).
   - `docs/developers/testing-guide.md:3098-3108`: a dated pointer that the Unpair cases it names
     are gone (historical text is not rewritten).
   - Comments naming Unpair: `payments-reader-adoption-routes.ts:202-206`, `payments-api.ts:207`,
     `:227`, `sumup-add-reader.ts:258-268`; the split maps `scripts/payments-api-split.json:51` and
     `scripts/dashboard-client-split.json:671`.
   - `.claude/rules/data.md`'s "Local reactivation cannot restore a removed provider registration"
     stays true (Remove records the marker); unchanged.

## Size

Estimated from the files above, not measured: product about +250/−230 (Details widget +180, screen
−110, server +25/−45, sumup client ±10, strings and codes ±60); tests about +350/−500; docs ±60.
Over a small item. **Q2** proposes two PRs.

## Questions

- **Q1 — a rejected SumUp key.** Today a Remove (Delete) refused because SumUp rejects Waitron's
  key leaves the reader switched off, and the recorded way out (`docs/backlog/payments.md:441-450`,
  owner 2026-10-10) is: Disconnect SumUp (allowed only once every SumUp reader is switched off),
  then Remove takes it off the list alone. If every refusal switches the reader back on, Disconnect
  is refused while it is on, and a venue whose SumUp account is closed or whose key no longer works
  cannot remove the reader at all, only enter a working key over the top. The SumUp client already
  tells a rejected key apart (`reader.unpair_failed` with reason `credential_rejected`,
  `sumup-client.ts:457-463`). Options:
  - (a) switch back on for every refusal (the owner's words to the letter); a venue with no working
    key is stuck with the reader listed;
  - (b) **recommended:** switch back on for every refusal except a rejected key, which leaves it
    switched off as today and says "{provider} refused Waitron's key, so {name} is switched off.";
    then Disconnect works and Remove takes it off the list. A reader whose key is rejected cannot
    take payments anyway, so switching it off changes nothing a guest or staff member sees.
- **Q2 — one PR or two.** Recommended: two. **1b** = Tasks 1–3 and 5 (Remove: server, SumUp
  clean-up, dashboard, docs; full review path); **1c** = Task 4 (Details; light path), built on
  1b. Each lands alone; 1b is about +90/−170 product, 1c about +180/−80.

## Checks

Focused: the test files above; `pnpm --filter @waitron/server exec vitest run
src/payments-api.test.ts -t "reader delete|unpair reader"` gave 38 passed, 108 skipped on the base
(the fresh read's run); `scripts/errors-reachable.test.ts`, `scripts/alert-codes.test.ts`,
`scripts/shared-ui-users.test.ts`, `scripts/no-hardcoded-chrome-views.test.ts`,
`scripts/primary-coloured-text.test.ts`, `scripts/product-file-size.test.ts`,
`scripts/english-only.test.ts`, `scripts/claude-md-pointers.test.ts`,
`apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts`. Pictures beside frames r4
(Details) and r5 (menu), and the Remove dialog beside r6, light and dark, 1280 wide, with the
differences listed (no r8, no Pair again, Remove for Delete, Last seen's wording).
