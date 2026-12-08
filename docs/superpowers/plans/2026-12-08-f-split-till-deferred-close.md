# Move the Till’s Defer payment flow together

**Lane F · SPLIT-TILL-APP-REST · PR 38**

Put the Till’s Defer payment offer, window and response handling in one file. The owner asked for
small files after the redesign on 24 November, as quoted in the [backlog](../../backlog.md#the-till-devices-and-table-service).
The 1 December go is relayed in Lane F’s queue. The watcher’s 8 December 19:41 note in
`questions.md` assigns a complete flow out of `till-app.ts`. On main `e6ca241e7a`, the move
is the block at lines 7693–8197 plus its state and wiring. The open Till app PRs #5620, #5614,
#5609, #5552 and #5523 have no hunks inside that block. Refresh the diff before starting.

- [ ] Create `apps/till/src/screens/till-deferred-close.ts` with `TillDeferredClose`. Move the
  offer checks, entry from Bill Pay and presented Pay, window, submit, recovery, Cancel and
  documents handoff. Move the window state and its increasing id with them. Reuse
  `state/deferred-close.ts` for the offer, request and recovery helpers, and keep the existing
  `FoundDeferredClose` for Find a bill’s selection and return rules. Keep the existing
  `till-deferred-close-dialog` with its arguments, inset and events in the same position in
  the app. Existing Bill Pay, presented Pay and Find a bill controls call the extracted flow.
- [ ] Pass one stable options object with live getters for the app’s current API, operator
  session, open bill and party, order state and receipt languages. Reuse the current app actions
  for draft flushing and expected edits, opening and closing Pay, bill rereads and document
  navigation. Keep the ticket handoff’s surface, result and navigation checks together in the
  moved flow. On each window change use the app’s `requestUpdate`, as the former Lit state
  setter did. Expose `offerFor`, `offerOn`, `openFromBillPay`, `openFromPresentedPay`,
  `openFound`, `foundSelectionChanged`, `render`, `isOpen` and `clear` to the app. Keep
  sign-out clearing and the order-pane resize check in their current app hooks.
- [ ] Compare the moved bodies with `git diff --color-moved=zebra --color-moved-ws=ignore-all-space`.
  Preserve the session and API captured per action, current bill, visit and window checks after
  awaits, and the captured Find a bill selection. Keep the draft and closure read timing, retry
  submission ids, request payload, receipt and invoice navigation, markup and wording. Keep all
  server, filing, payment and invoice code outside this move.
- [ ] Run the same focused suites before and after without editing their assertions.
  `pnpm --filter @waitron/till exec vitest run src/till-app-deferred-close.test.ts src/till-app-find-bill-deferred.test.ts src/state/deferred-close.test.ts src/widgets/deferred-close-dialog --maxWorkers=2 --reporter=default`.
  The app suites cover Counter and table ownership, unsent dishes, exact requests, lost answers,
  late receipt reads after sign-out, and a newer Find a bill selection overtaking a close.
  The state suite checks request construction and close eligibility. The dialog tests pin its
  controls and accessibility. In a disposable checkout, remove the successful Counter receipt’s
  `send.same()` check and run “keeps a Counter deferred-close receipt received after sign-out off
  the lock screen”. Expect the late receipt to disturb the lock-screen assertions. Restore
  the check and rerun before the two Claude run-it reads for delayed payment responses.
- [ ] Target about 1,140 changed product lines and zero test or support edits in one PR.
  Expect `till-app.ts` to go from 15,799 to about 15,360 lines and the new module to be
  about 610 lines. Keep total product growth within half the app’s reduction. List measured
  counts in the PR and reduce the app’s 15,835 cap by its net line reduction in
  `scripts/product-file-size-limits.json`. Update `docs/backlog.md` and `docs/backlog/till.md`
  with the completed move. Run Till typecheck, the root product file-size guard with the new
  file staged, and the normal finish-branch checks on the current head.
