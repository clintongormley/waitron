# Move the kitchen Station board templates and styles

PR 13 of [SPLIT-TILL-APP-REST](2026-12-02-f-split-till-app-rest.md) gives the kitchen Station
board markup and its local stylesheet one home. Developers can edit how a board is drawn in
`apps/till/src/screens/till-station-board.ts`. The Station screen keeps its queue reads, writes,
navigation, column storage and dialog lifetimes.

At `81ba2a2908`, `till-station-screen.ts` is 1,221 lines against a 1,250-line cap. The move
covers about 250 original lines. Expect about +280–310/−245–270 product lines, zero test or
test-support changes and one hour from build start to an open PR. Keeping the rest of the screen
together avoids pulling its request and retry logic into a rendering module.

- [ ] Move the inline `css` entry at the end of `TillStationScreen.styles` into
  `till-station-board.ts` and export it as `stationBoardStyles`. Keep it after `kitchenHelpStyles`.
  Move the device board body from `#renderDevice` through `#deviceSection`, and the shared
  `#queue`, `#named` and `#printersDown` templates. The new module exports `renderDeviceStationBoards`
  for the device body and whether to show the Merge toggle, `renderStationQueue` for a single
  board and `renderStationUnavailable` for both modes. Keep the existing `worked` and `drawsQueue`
  predicates shared by the screen and renderer. The device renderer receives its station list and
  merged choice. Both board renderers read the existing API, move availability and column layouts
  through the screen and forward column and reload actions to its existing handlers.
- [ ] Keep `#renderQueueSurface`, its six event listeners, the operator picker, and the Merge
  button and its storage in the screen. Compare the moved CSS and markup with the base. Verify
  the merged board still sorts equal-time entries in station order, a switched-off station still
  shows its queued work, and only the operator board offers Reprint. Keep the station-today event’s
  propagation and the two existing reload calls for operator and device mode.
- [ ] From `apps/till`, before and after the move run `pnpm exec vitest run
  src/screens/till-station-screen --reporter=default`. This selects the core, allergy, help and
  two accessibility files. The core file exercises merged and stacked boards, unavailable
  stations with queued work, operator Reprint, station moves and saved column layouts. Open an
  operator board and an enrolled display in Chromium. Check phone width in English light and
  Spanish dark, and wide in English dark and Spanish light. Compare the heading, warning banner
  and board arrangement with the base using the same fixtures, with screenshots kept locally.
- [ ] Run Till typecheck and changed-file Prettier. Remove the Station limit from
  `scripts/product-file-size-limits.json` if the formatted screen measures at or under 1,000
  lines. Otherwise lower it by the measured net reduction. Stage the new module before running
  `pnpm exec vitest run scripts/product-file-size.test.ts scripts/no-hardcoded-chrome-views.test.ts
  scripts/style-token-names.test.ts --reporter=default` at the root. Link this plan from
  `docs/backlog.md` with the extraction. Run one Claude run-it review in `finish-branch`; land
  after required CI passes on the current head.
