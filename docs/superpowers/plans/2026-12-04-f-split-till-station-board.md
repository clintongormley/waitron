# Move the kitchen Station board templates and screen styles

PR 13 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) puts board rendering in
`apps/till/src/screens/till-station-board.ts` and takes `till-station-screen.ts` below 1,000 lines.
The screen continues to own queue reads, writes, navigation, column storage and dialog lifetimes.

The owner said “go” on 1 December, relayed at 14:34 from waitron-4b in Lane F’s queue. The watcher’s
3 December 11:29 sizing note asks for moves “toward about 1,000 moved lines, still opening within 3
hours”. This slice moves about 250 original lines because it brings one screen under the default cap
without splitting its request handling. Expect +285–320/−250–275 product lines, zero test or support
edits and one hour from build start to an open PR. Claude reviewed this plan. Watcher clearance is pending.

- [ ] At `81ba2a2908`, the Station screen has 1,221 lines and a 1,250 cap. Move its final inline
  stylesheet to `till-station-screen-styles.ts` as `tillStationScreenStyles`, after
  `kitchenHelpStyles`. Move `#renderDevice`’s body work through `#deviceSection`, and the shared
  `#queue`, `#named` and `#printersDown` templates, to `till-station-board.ts`.
  Export `renderDeviceStationBoards` for the body and Merge-toggle visibility, `renderStationQueue`
  for a single board, and `renderStationUnavailable` for both modes.
- [ ] Keep the device part of `#drawnBoards` with its renderer as `drawnDeviceStationBoards(stations,
  merged)`, alongside `DeviceStation`, `WorkedStation`, `worked` and `drawsQueue`. The screen keeps
  the operator branch and delegates the device branch, so the Columns window closes when its board
  disappears. Keep `#renderQueueSurface` and its six event listeners, the operator picker, and the
  Merge button and storage in the screen.
- [ ] Compare the CSS, stylesheet order and moved markup against the base. Allow the station and
  merged inputs, helper calls for `#today` and shared templates, and screen callbacks for `api`,
  `#canMove`, `#columnsFor`, `#onToggleColumn`, `#onOpenColumns` and `#reload`. Compare the merge sort
  lines directly for equal-time station order. Keep the device `.deviceMode=${true}` and `#reload()`
  on station-today, the operator’s `#reload(undefined, true)`, and both propagation stops.
- [ ] From `apps/till`, before and after the move run `pnpm exec vitest run
  src/screens/till-station-screen src/screens/device-screens.phone-margin.test.ts
  src/screens/kitchen-allergy-send.test.ts src/widgets/pressed-pickers.a11y.test.ts
  src/screens/till-pass-screen.test.ts --reporter=default`. These suites cover both board modes,
  column layouts and disappearing boards, Reprint, allergens, stale banners and phone margins.
  Compare the operator and enrolled display using the same fixtures at 390 px in English light and
  Spanish dark and at 1280 px in English dark and Spanish light. Keep pictures locally.
- [ ] Run Till typecheck and changed-file Prettier, then count the formatted Station screen. Remove
  its entry from `scripts/product-file-size-limits.json` at 1,000 lines or fewer. Stage both modules
  and run `pnpm exec vitest run scripts/product-file-size.test.ts
  scripts/no-hardcoded-chrome-views.test.ts scripts/style-token-names.test.ts --reporter=default`
  from the root. Link this plan from `docs/backlog.md` with the extraction.
- [ ] Use one Claude run-it review in `finish-branch`. The moved Reprint and Move conditions are
  presentation checks. Their handlers and request logic stay in the screen. Have the reviewer check
  both gates, both reload calls, the merged sort, and Merge visibility when no board is available.
  Land after required CI passes on the current head.
