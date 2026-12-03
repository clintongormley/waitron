# A1793 PR 3 — Dragging device home page shortcuts

On **Menus → Device home page**, staff see a tilted copy of the whole shortcut in its own colour
below the pointer. The other tiles slide aside and a dashed empty tile shows the landing place
before release. The move is still staged in the editor until staff choose **Save**.

[Design, Shortcut tiles](../specs/2026-12-02-one-drag-look-design.md#shortcut-tiles-approved-tiles-copypng).
The owner asked to “use the same style throughout” in the design at 3b1bc9ee0a. This slice covers
only shortcut tiles. The two till drags are PR 4.

- [ ] In `apps/dashboard/src/widgets/device-home-preview.test.ts`, replace the bar assertions
  with a painted copy and measured dashed destination while held. Hold over a fixed slot, let
  neighbours move, then move again within that slot and release. Check the preview order, no
  move before release, one move on release, restored order on Escape, and the same behaviour
  across a row boundary at phone width. Retain the existing no-op, non-target, edge-scroll,
  cancellation and keyboard assertions. Run
  `pnpm --filter @waitron/dashboard exec vitest run src/widgets/device-home-preview.test.ts`
  and see the held-copy and landing-slot assertions fail before changing production code.
- [ ] In `apps/dashboard/src/widgets/device-home-preview.ts`, reuse the tile face and control
  paint inside a focusless, inert copy with the shared `dragCopyStyles`. Position it at the
  source tile's measured size, centred across the pointer and just below it. Use
  `dragGapStyles` for the whole empty tile. Remove the blue bar.
- [ ] Keep the existing grip, capture and edge scrolling. During the hold, use the existing
  reorder calculation to translate each displaced tile's inner paint to its destination.
  The outer grid cells stay in place for hit testing, including while neighbours cross a row.
  Slide the neighbours over `--wt-duration-move` and move them at once with reduced motion.
  Keep the existing keyed render, move event and focus restoration for release and the keyboard.
- [ ] Run the same browser file and `src/widgets/device-home-preview.a11y.test.ts`. Check the
  inert copy and reduced motion in the held state. Capture real pointer drags in English and
  Spanish at 390 px and desktop widths in light and dark, next to the approved tile picture.
- [ ] Document the landing slot in `docs/developers/design-system.md`,
  `docs/developers/shared-pieces.md`, `DESIGN.md` and the English and Spanish Products
  guides' device home page section, which already explains how to drag. Run the guide-link
  and design-token guards for those edits. Send the pictures through the watcher for the
  owner's landing decision.

Estimate 95–145 added production lines and 50–95 added test lines, plus the guide and design edits.
