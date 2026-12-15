# Move held Counter orders and dining switches out of the Till app

## Reuse search

- `rg -n 'diningControl\(|counterFloorRow\(|switchAskingRates|function counterOrderOffers|class CounterRound' apps/till/src --glob '!*.test.ts'` found the shared dining control and Counter row, the custom-rate retry, and the saved-order read and offer lookup. Reuse those with `CounterListRefresh` for Held and Waiting reads and `basketLinesOf` for restoring the basket.
- `rg -n -i 'held orders?|counter orders?|dining mode|eat in|takeaway' DESIGN.md docs/developers/shared-pieces.md docs/developers/design-system.md` found the 9 December A1988 drawings and shared pieces. No markup changes. The references are `c1` for Parked, Preparing and Ready to hand over, `c2` for the open order and Discard, and `c3` frames 6–7 and `c6` frames 12–13 for the dining question in the Pay or Send check. Keep `counterFloorRow`, `orderColumn`, `wt-form-actions`, `RefusalFoot`, `diningControl` and the check’s `wt-choice-tile`s. [Current drawings](../../../DESIGN.md#current-drawings) · [Shared pieces](../../developers/shared-pieces.md)

## Scope

Lane F · SPLIT-TILL-APP-REST · PR 58. Allow three hours to open the PR. On 14 December at 19:02 the watcher confirmed the owner’s 1 December 14:34 “go” in the `waitron-4b` transcript. That confirmation covers the split campaign. This slice awaits its own clearance. [Owner request and watcher scope](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

1. Move `apps/till/src/till-app.ts:5736–5984` and `:5642–5688` to `apps/till/src/screens/till-counter-order-loading.ts` as `TillCounterOrderLoading`. Waiting Pay shares the placed-order loader and edit lock. Keep `#hasLeftCounterOrder` in the app. Move the retrieval map and Waiting request counter. Drop `#payWaitingLoading` because its only read clears itself (2177, 5668, 5684). Keep the request comparison, abort listener and unconditional unlock. Call `cancelRetrievals(sourceId)` from transfer cleanup at its current position. Keep the shared unlock callback, basket confirmation, payment gates and Find a bill routing in the app. Preserve read order, late-answer checks, basket restoration, reload results and Discard’s already-fired fallback and refresh precedence.
2. Move `:5386–5521` to `apps/till/src/screens/till-dining-switch.ts` as `TillDiningSwitch`. Keep one busy flag across Table and Counter, the table draft’s reset in the app and the existing payment and Pay/Send entry points. Preserve the revision and edit arguments, rate retry, live-order checks, and same-visit readback for Pay/Send. Keep each class’s options together.

Create both instances after `#counterPlacement`. Constructors only store options. Use arrow callbacks for calls in both directions so the receiver and current app state survive, including placement callbacks. Redirect callers directly to the new methods, including all calls to both table dining lookups. Keep the two reload choices bound to the loading instance. Use the app for public fields (including `counterDiningChoice`, `counterLines`, `stage`, `collectFlow` and `errorKey`) and callbacks for private writes to `#counterSetMenuBill`, `#counterBillEdit`, `#counterStoredInvoice`, `#endReloadLock` and `#partylessDining`. Preserve write order.

This is a mechanical move. Scope excludes changes to markup, copy, API contracts, Hold and Place writes, payment and handover logic, transfer cleanup beyond its cancellation call, and table navigation.

## Prove each move

Run the named cases on clean source before and after with `pnpm --filter @waitron/till exec vitest run <files> --reporter=default` and `-t` for selected cases. Record executed counts. On both trees, make each deliberate break by itself in a disposable checkout under `mktemp -d`. Check that the named assertion fails, restore and rerun. Remove only the checkout and files you created. Leave shared scratch files alone.

### Held retrieve, reload and discard

In `src/till-app.test.ts`, remove the basket payload check to fail “a clean retrieval answered after another local edit cannot overwrite that edit”. Skip Discard’s final stale check to fail “a money refusal for an order the refreshed list no longer holds shows held.stale”. Force the held reader on Collect reload to fail the second placed read in `src/till-app-counter-move-station.test.ts`, “A738 collection row-panel Move sends exactly its dish and keeps collection facts read-only after refresh”. Make `cancelRetrievals` do nothing and check that “does not reopen a transferred source tab from a retrieval already in flight” fails. Run `src/till-app-boot-and-counter.test.ts` with `-t 'does not reopen a transferred source tab|retrieve refused after sign-out|discard answered after sign-out|discard refusal after its held-list read outlives sign-out'`.

### Waiting Pay

Drop the placed reader’s Collect stage assignment. In `src/till-app.test.ts`, “Pay opens the counter's collect stage on THAT order, with its lines, and collects it by its id” must fail at the stage assertion. Also run “opening Pay from the waiting list asks before replacing a memory-only basket”.

### Dining switches

Run `src/till-app-dining.test.ts` and `src/till-app-counter-custom-item-rates.test.ts`. Disable the busy flag on each path in turn. The Counter and Table cases named “a second choice while a switch is out sends nothing more” must fail at the one-request assertion.

**Files and counts.** At `9f40e67fb8`, `wc -l` gives 12,989 app lines against a 13,004 cap. Estimate app 12,659, loading 340, dining 150. Allow about 100 lines for connections in the app and 50 replaced caller lines including the dining lookups. Estimate product +655/−495 (1,150 changed, net +160). Tests and support each +0/−0. After formatting, lower the app cap in `scripts/product-file-size-limits.json` by each move’s measured app loss, keeping 15 spare lines. Report each touched file’s before and after counts and `git diff --numstat` totals. Aim to keep net product growth within half the app loss. Run `pnpm --filter @waitron/till typecheck` and `pnpm exec vitest run scripts/product-file-size.test.ts` with both new files listed by Git. Record the move in `docs/backlog.md` and `docs/backlog/till.md` and keep the split open.
