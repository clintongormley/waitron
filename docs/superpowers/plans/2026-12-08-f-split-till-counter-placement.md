# Move Counter Place and Hold into one file

Lane F · SPLIT-TILL-APP-REST · PR 39

Till maintainers can follow Place and Hold through their shared basket saves, lost replies and
saved-row readback in one file. The owner asked for small files after the redesign on 24 November
([backlog](../../backlog.md#the-till-devices-and-table-service)). The current Lane F queue says
“Choose the next split under the queue rules.” Five open PRs (#5620, #5614, #5609, #5605 and #5552)
edit the app outside the moved bodies, checked at their merge bases with `875eadab82`. #5523 is
already in that base. Refresh the comparison before building.

- [ ] Create `apps/till/src/screens/till-counter-placement.ts` with `TillCounterPlacement`.
  Move `#onPlaceOrder`, `#onParkOrder`, `#saveOverReplay`, `#syncIfDirty`, `#readBackSaved`,
  and the replay and edit-lock state. Reuse the Working Order store, kitchen note, invoice choice,
  menu offers and refusal helpers. Pass the app's `CounterRound` instance and its placed-order
  read as a callback, so Waiting and reload continue to use the same reader. Leave tender collection
  and the existing Counter and Tender Pay templates in place.
- [ ] Pass one stable options object. Read app values at their original call sites and keep the
  original request snapshots and after-wait comparisons. Update `#endReloadLock` on the app so
  sign-out releases it. Increment the app’s `#counterSends` for Waiting Pay and the waiting-order
  kitchen note. Keep the reactive `placing` and `parking` setters before the first wait and fix
  their moved method links. Write `stage`, `errorKey`, `result`, `counterLines`,
  `counterDiningChoice`, `#counterSetMenuBill` and `#counterStoredInvoice` through app setters.
  Route the edit-lock check in menu offers and sign-in, and restoration from Waiting Pay and
  reload, to the new instance. Keep the two save entry points for Counter Bill Pay.
- [ ] Run the same tests before and after with `pnpm --filter @waitron/till exec vitest run`,
  `--maxWorkers=2` and `--reporter=default`. Use `src/till-app-boot-and-counter.test.ts` for
  Hold, Place and sign-out, `src/till-app-counter-adjustments.test.ts` for the lost-reply lock,
  Waiting and menu refresh, `src/till-app-counter-payment-window.test.ts` for Pay's shared saves
  and the first placed read, `src/till-app-late-send.test.ts` for approvals,
  `src/till-app-over-limit-walkup.test.ts` for invoice choice, and `src/state/counter-round.test.ts`
  for another round. Run `src/till-app-recipient-identity.test.ts -t 'on a retry after a lost placement reply'`
  to pin when an invoice recipient change makes a retry a new request.
- [ ] In a `mktemp -d` checkout, suppress the lock when `placeOrder` loses its reply. Run
  “moves on as placed when an unchanged retry answers the original placement”. Expect the first
  `store.editsLocked` assertion to fail. Restore the lock, rerun and record the result. Compare
  moved bodies and the timing of live reads. Run Till typecheck and `scripts/product-file-size.test.ts`
  with the new file staged. Use two Claude run-it reads for the session and overlapping-request guards.
- [ ] Move about 630 product lines with zero test or support edits. Tender collection is a separate
  change, so this slice stops at placed-order handling. Aim for 520 fewer lines in `till-app.ts`
  and a 750-line new file. Simplify the wiring if growth exceeds half the app's reduction. Keep
  the 36-line gap under the app’s cap by reducing it by the actual net reduction in
  `scripts/product-file-size-limits.json`. On the base, the four large files are Till app
  15,327/15,363, Table Order 5,469/5,483, Floor 1,363/1,364 and Bill Pay 2,499/2,500. Give the PR's
  before and after counts and record the move in `docs/backlog.md` and `docs/backlog/till.md`.
