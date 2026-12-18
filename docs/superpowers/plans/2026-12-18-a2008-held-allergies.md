# Lane K · A2008 · Show the table’s allergies before the waiter releases a course

## Reuse search

Paths below start in `apps/server/src/` (box) or `apps/till/src/` (till).

- `rg -n 'readOrderKitchenNotes|readTicketAllergies' apps/server/src/working-order-{pass,station-queue}.ts` found both boards already resolve joined tables. Reuse each bill’s current party from the note’s `scope` (`order-kitchen-note.ts:63–104`). Keep saved dish copies separate. `packages/venue-service/src/party-allergy.ts:37–103` gives either a yes/no answer or a full read per party including dish assignments.
- `rg -n 'allergySummary|allergenList|dangerIcon' apps/till/src/widgets/{table-party-actions,party-allergy-steps,party-allergy-dialog}.ts` found a summary that loses guest names. Reuse the dialog’s `allergy.guest_line`, `allergenList` and warning icon instead.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) and [A2008](../specs/2026-12-11-a2008-kitchen-boards-design.md) §1 answer 6, §§3.4, 4.1. On 11 December 2026 the owner chose “Yes, show them (Recommended)”. Use Station k3, Pass k1, Pass display k6 and all stations on Watch k19. Keep the [14 December dish warnings](../specs/2026-12-14-allergy-window-design.md#what-reaches-the-kitchen-frame-13) the owner approved in frame 13.

## Pieces used

Extend `kitchenCard` and `kitchenCardStyles` between heading and notes (`git show feat/k-a2008-card-controls:apps/till/src/widgets/kitchen-card.ts`, #6426 at `62f55e7280`). Keep its buttons, `widgets/kitchen-board-parts.ts` rows and `widgets/kitchen-allergy-block.ts` dish warnings and ALLERGY marker. Use `dangerIcon("warning")` from `packages/ui/src/danger-panel.ts`.

## What happens today

At `8021e1c1ec`, `pnpm --filter @waitron/server exec vitest run src/{kitchen-allergy.reads,kitchen-allergy.capture,pass-board.requested,kitchen-request.send,till-api.allergy-kitchen}.test.ts --reporter=default` passed 80 tests. Station returned three null dish warnings on an unprinted hold. Queuing HOLD paper saved a copy. The Pass test checked a held card without Fire. Its allergy data still needs a direct check (`working-order-pass.ts:151,195`).

## One PR · under three hours

Run each new case first with `pnpm --filter @waitron/<package> exec vitest run src/<file>`. See the missing answers or band fail, then make the change and rerun each changed suite.

1. **Box · “Held cards follow the joined table’s guests”** in `kitchen-allergy.reads.test.ts`. Use `sent("hold")` on Station and scoped Pass. Check two guests in order, including an allergy no dish contains, then edit and clear. Keep the null assertions. **“Device boards carry only their tables’ answers”** in `till-api.allergy-kitchen.test.ts` checks Station, Pass and view-only responses against a second table outside the device’s stations.
2. In `working-order-{station-queue,pass}.ts` select held work with `kitchenPhase`. Share one query in `kitchen-allergy.ts` for those parties’ `partyAllergyGuests` (`@waitron/db`), ordered by position then id. Add optional `heldAllergies` (only `who` and `allergens`) to each affected Station order and `PassRow`. In `pass-card.ts` take one list from a row `passSees` accepts when `allHeld`. Omit for Counter and empty answers. Mirror in till `api/{station-queue-types,kitchen-api}.ts`. Reuse live updates (`api/live-connection.ts:37–70`).
3. **Till · “One band per held card”** in `widgets/{station-queue.allergy,pass-board.dishes}.test.ts`. In `widgets/{station-queue,pass-board}.ts` pass the list once across split bills. Require every Station dish’s phase to be held and use Pass’s held column. Exclude mixed and requested cards. **“Long answers wrap before notes”** in `widgets/kitchen-card.test.ts` checks both themes, no extra marker and one line per guest. Translate the prefix in `i18n/{strings,strings/kitchen}.ts` for all till languages.

In the PR’s `Design rule change:` line specify one pale red strip (`--wt-color-notice-danger-tint`) under the heading, a warning triangle and “Table allergy · Seat 2: milk” in bold red at the scalable 19 px kitchen detail size.

Compare each board beside its frame (k8/k9 for narrow layouts), English and Spanish, light and dark, 1512/1024/390 px including Extra large. Get Lane P’s pass before landing. Update box `guide/{en,es}/kitchen-service.md`, `docs/developers/{shared-pieces,design-system}.md` and remove only held allergies from A2008 in `docs/backlog.md`.

Estimate +105/−5 production lines, +145/−4 test lines. Leave printing, notices, release rules, profile switching, Undo and dashboard wording alone.
