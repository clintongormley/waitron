# A1793 PR 3 — Dragging device home page shortcuts

On **Menus → Device home page**, staff see a tilted copy of the whole shortcut in its own colour
below the pointer. The other tiles slide aside and a dashed empty tile shows the landing place
before release. The move is staged until staff choose **Save**.

[Design, Shortcut tiles](../specs/2026-12-02-one-drag-look-design.md#shortcut-tiles-approved-tiles-copypng).
The owner asked to “use the same style throughout” and answered “y” at 12:02 CET on 2 December
to “Should the tiles open a dashed gap where the tile will land, like the lists, or keep the blue
bar?” with the gap recommended. See session `waitron-ec`, transcript
`e1c8d813-e58e-4336-9a81-3b4b8557d72c`, line 747, and the watcher's 15:03 receipt.
This slice is for shortcuts. PR 4 covers the two till drags.

- [ ] In `apps/dashboard/src/widgets/device-home-preview.test.ts`, replace the bar assertions
  with the painted copy and measured dashed destination. Hold across a row at phone width, then
  move back into a fixed slot while another tile is painted there. Check the preview order, no
  move before release, one move on release, and the final layout immediately after release
  during a move transition. Preserve the existing Escape, cancellation, edge-scroll, non-target
  and keyboard assertions. Test release between rows with no move. Run
  `pnpm --filter @waitron/dashboard exec vitest run src/widgets/device-home-preview.test.ts`
  and see the held-copy and landing-slot assertions fail before changing production code.
- [ ] In `apps/dashboard/src/widgets/device-home-preview.ts`, reuse the tile face and grip/bin
  paint in an inert copy without duplicate test hooks. Use a whole-tile option in
  `packages/ui/src/components/wt-drag-copy.ts` for the shared copy paint and full-size dashed gap.
  Measure the copy from the original tile, centre it just below the pointer, and keep it within
  the preview's side edges when centring would clip it. Remove the blue bar.
- [ ] Keep the existing grip, capture and edge scrolling. During the hold, use the existing
  reorder calculation and current cell offsets to translate the inner paint. Disable hit testing
  on the moving paint and its controls so the fixed cells are the targets. Hide the source paint
  with opacity, leaving its grip mounted. Draw the full-tile dashed slot on the source's moving
  wrapper. Slide the neighbours over `--wt-duration-move` and move them at once with reduced
  motion. Clear the destination between cells as today. Turn off the transition as release
  clears the offsets, and use the existing keyed render, move event and focus restoration.
- [ ] Run the same browser file, `src/widgets/device-home-preview.a11y.test.ts`, and the shared
  drag-copy browser suites, including the whole-tile paint and gap in `wt-drag-copy.test.ts`. Check the inert copy and reduced motion while held. Capture real
  pointer drags in English and Spanish at 390 px and desktop widths in light and dark, next to the
  approved picture. Capture the pointer crossing a row gap. Verify the grip stays focused during
  the drag and the gap is distinguishable
  from the Add tile and any missing shortcut.
- [ ] Document the landing slot in `docs/developers/design-system.md`,
  `docs/developers/shared-pieces.md` and `DESIGN.md`. Run the guide-link and design-token guards. Send the
  pictures through the watcher for the owner's landing decision.

Estimate 110–160 added production lines and 60–105 added test lines, plus the design edits.
