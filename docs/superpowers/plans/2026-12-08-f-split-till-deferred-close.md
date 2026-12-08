# Move the Till’s Defer payment flow together

**Lane F · SPLIT-TILL-APP-REST · PR 38**

Put the Till’s Defer payment offer, window and response handling in one file. The owner asked for
small files after the redesign on 24 November, as quoted in the [backlog](../../backlog.md#the-till-devices-and-table-service).
The watcher’s 8 December 19:41 note in Lane F’s `questions.md` says “move it whole into its own
file, change no behaviour, and keep the tests that pin it passing unchanged.” PRs #5620, #5614,
#5609, #5552 and #5523 have no hunks in the block at `till-app.ts:7693–8197` on main
`e6ca241e7a`. Refresh the comparison against each PR’s merge base before building.

- [ ] Create `apps/till/src/screens/till-deferred-close.ts` with `TillDeferredClose`. Move the
  offer, window state and id, submit, recovery, Cancel and documents handoff. Reuse
  `state/deferred-close.ts`. Build the existing `FoundDeferredClose` inside the new class
  using its open and documents methods and the app’s session, error and reopen operations.
  Render the existing `till-deferred-close-dialog` in place with its inset and events.
- [ ] Pass one stable options object of about 50 app reads and actions. Keep
  `paymentUnconfirmed` on the app so the flow can ask once about all three payment holds.
  - Live reads cover API, operator session, connection, drill, capabilities, open bill Pay,
    presented Pay, party and bills, Current orders and its unread flag, Counter waiting orders
    and basket revision, and offered receipt languages.
  - Queries cover Counter invoice and bill name, chosen receipt language, payment bill label,
    presented hold, unsent dishes, both bill visits, sent lines, party composition, both
    expected edits, both Pay line lists, refusal text, payment holds and the pane inset.
  - Actions cover the error and result setters, redraw, Pay and presented Pay open and close,
    Find a bill reopen, draft flush, party-bill read and table close, both Counter releases,
    Counter reread, list refresh, discount and copied-bill refusals, and both ticket routes.
  Expose `offerFor`, `offerOn`, `openFromBillPay`, `openFromPresentedPay`, `openFound`,
  `foundSelectionChanged`, `render`, `isOpen` and `clear`. Keep the resize and sign-out hooks.
  Request a redraw on state changes. Clearing leaves the increasing id alone.
- [ ] Compare the moved bodies with `git diff --color-moved=zebra --color-moved-ws=ignore-all-space`.
  Read the options at their original call sites. In `deferredSend`, capture API, session, party
  and sent lines once. Its answer callbacks still read the connection, API, session, drill and
  visits live. Read party revision, bills and languages after draft flush, Counter revision,
  order, language and label after closing Pay, and drill inside the documents callback.
  Preserve window and Find a bill selection checks, submission ids, request, receipt
  navigation, markup and wording. The move is entirely in the Till.
- [ ] Run the same focused suites before and after without editing their assertions.
  `pnpm --filter @waitron/till exec vitest run src/till-app-deferred-close.test.ts src/till-app-find-bill-deferred.test.ts src/state/deferred-close.test.ts src/widgets/deferred-close-dialog --maxWorkers=2 --reporter=default`.
  App checks cover Counter and table requests, unsent dishes, lost answers and late receipt
  reads after sign-out or a new selection. State checks pin eligibility and request values.
  Dialog tests pin controls and accessibility. In a `mktemp -d` checkout with a frozen install,
  freeze the moved session getter at construction. Run “keeps a Counter deferred-close receipt
  received after sign-out off the lock screen”. Expect an unexpected `listWorkingOrders` read
  after sign-out since the stale receipt reaches the refresh. Restore, rerun and record the
  observed assertion before the two Claude run-it reads.
- [ ] Target about 1,185 changed product lines and zero test or support edits in one PR.
  Expect `till-app.ts` to fall from 15,799 to about 15,360 and the new module to be
  about 620 lines. Cap growth at half the app’s reduction. List counts in the PR and lower
  the app’s 15,835 cap by its net line reduction in
  `scripts/product-file-size-limits.json`. Update `docs/backlog.md` and `docs/backlog/till.md`
  with the completed move. Run Till typecheck, the root product file-size guard with the new
  file staged, and the normal finish-branch checks on the current head.
