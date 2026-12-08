# Move Counter Place and Hold into one file

Lane F · SPLIT-TILL-APP-REST · PR 39

Till maintainers can follow a Counter order from Hold or Place through saving the basket, handling a retry and reading back the placed order in one file. The owner asked for small files after the redesign on 24 November, as quoted in the [backlog](../../backlog.md#the-till-devices-and-table-service). The watcher directed a whole-flow move with unchanged behaviour and tests on 8 December at 19:41 in Lane F’s `questions.md`. The five open PRs with changes to `till-app.ts` (#5620, #5614, #5609, #5605 and #5552) have no hunks inside the moved bodies when compared with their own merge bases against `875eadab82`. Refresh the comparison before building.

- [ ] Create `apps/till/src/screens/till-counter-placement.ts` with `TillCounterPlacement`.
  Move `#onPlaceOrder`, `#onParkOrder`, `#saveOverReplay`, `#syncIfDirty`, `#readBackSaved`,
  `#loadPlacedCounterOrder`, placement replay and edit-lock state, and the `CounterRound` instance.
  Reuse `state/counter-round.ts`, `WorkingOrderStore`, the existing invoice choice, kitchen note,
  menu offers and refusal helpers. Place and Hold share the basket saves and their readback. The app
  keeps tender collection, the general held-order loader and reload, and the displayed stage and
  reactive `placing` and `parking` flags, which the app reads to redraw and to resume a waiting Reload.
- [ ] Pass one stable options object with the basket store, live reads and existing actions. Read the
  API, operator session, basket generation, stage, service mode, capabilities and invoice choice
  where the original bodies read them. Capture the request's API and identity where it currently
  does and compare them against live values after waits. Preserve the replay fingerprint, lock
  acquisition and restoration, promise timing, error handling and refresh order. Call the existing
  app basket adoption operations after a placed read. Install saved-row readback through the app’s
  setters for shared order data. Keep the two save entry points for the existing Counter Bill Pay
  caller and the placed read and lock restoration for Waiting and reload. Keep the existing Counter
  and Tender Pay templates, controls and event details (DESIGN.md, Order and Payment, approved 26 Nov).
- [ ] Run unchanged Till suites before and after with `pnpm --filter @waitron/till exec vitest run`
  and `--maxWorkers=2 --reporter=default`. Use `src/till-app-boot-and-counter.test.ts` for Hold,
  Place and sign-out, `src/till-app-counter-adjustments.test.ts` for lost replies and working-order
  reconciliation, `src/till-app-counter-payment-window.test.ts` for Pay's shared saves and the first
  placed read, `src/till-app-late-send.test.ts` for approvals, `src/till-app-over-limit-walkup.test.ts`
  for invoice choice, and `src/state/counter-round.test.ts` for sending an additional round.
- [ ] In a disposable checkout, suppress the edit lock when `placeOrder` loses its reply. Run
  “moves on as placed when an unchanged retry answers the original placement”. Expect the first
  `store.editsLocked` assertion to fail. Restore the lock, rerun and record the result. Compare
  moved bodies and review the live reads, then run Till typecheck and `scripts/product-file-size.test.ts`
  with the new file staged. The session, retry and edit-lock checks merit two Claude run-it reads.
- [ ] Move about 650 existing product lines, with zero test or support edits. This is one flow and
  its shared saves, sized for one pull request within three hours. Aim for roughly 530 fewer lines in
  `till-app.ts` and a 780-line new file, with total growth at most half the app's reduction. Keep
  the 36 lines of room under its current 15,363-line cap by reducing it by the actual net reduction
  in `scripts/product-file-size-limits.json`. Record before and after sizes and update
  `docs/backlog.md` and `docs/backlog/till.md` with the completed move.
