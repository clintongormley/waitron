# A1793 PR 4 — the till’s two drag looks

On the till, a lifted new dish stays inside the order list when you pull it sideways. When you hold a sent group’s heading to move it, its title follows your finger, its heading becomes an empty dashed box, its dishes stay visible and a dashed blue line shows the landing gap. This implements the two till sections of the [one-drag design](../specs/2026-12-02-one-drag-look-design.md). The #4942 scrolling fix and the shared copy and slot styles from #4991 and #5019 are on main. The shortcut-tile changes in #5097 are outside this slice.

## New dishes

- Start in `apps/till/src/screens/till-table-order-screen.grip-drag.test.ts`. At 390 px, drag beyond each horizontal edge and check the painted row’s bounding box stays within the basket. Use a separate centred move to keep the existing just-below-the-heading assertion meaningful. The side bounds should fail on the old placement. Keep the existing Remove, drop, cancellation, scroll and 320 px assertions.
- In `draft-lift.ts`, use the basket’s live horizontal bounds when positioning the fixed copy. Leave room for the tilt and outline. Preserve the row layout, vertical clearance below the finger and above Remove, and the red Remove outline. Apply the common copy and gap paint to the existing lift and `widgets/draft-row.ts` slot. Extract only the existing paint declarations from `packages/ui/src/components/wt-drag-copy.ts` where the two layouts need to share them.

## Sent groups

- Extend `apps/till/src/widgets/sent-orders.reorder.test.ts`. Hold a heading and move over the upper and lower halves of a different heading. Check that the inert copy contains just the title, is horizontally inside the list, that only the original heading shows the empty box, and that the dashed line moves between the same before and after gaps as release. Keep the existing move event and order assertions. On end or cancellation the copy, box and line clear. The copy and line assertions should fail on the old whole-group outline.
- In `widgets/sent-orders.ts` and `widgets/sent-orders-styles.ts`, use the existing `Gestures` hold points and shared `createDragCopy` and paint. Move the copy below the pointer and reuse the horizontal clamp. Use one hit and midpoint calculation for both the marker and drop. Preserve the current hold, scroll, More menu, reorder and held-order checks. Keep the heading’s layout space and leave the dishes drawn. The preview and line have no role in hit-testing or focus.

## Checks and size

- Rerun the till’s `till-table-order-screen.grip-drag`, `.drag`, `.arrangement-authority` and `sent-orders.reorder` and `.reorder.a11y` browser suites, the shared `wt-drag-copy` and `.a11y` suites, and Till and UI typechecks. Keep the shared tests responsible for the paint tokens. Update the till paragraphs in `docs/developers/design-system.md` and the shared-piece listing. Check `DESIGN.md`’s existing motion line against what ships.
- Compare before and after for both drags in English and Spanish, light and dark, at 390 and 1280 px. Use `today-till.png` for the established new-dish look and the spec’s written sent-heading target. Capture the sideward move and a before/after drop gap with the pointer held. Send the comparison for the owner’s decision before landing.
- Expect about 100–160 product lines and 60–105 test lines. Use one Claude run-it review. The owner answered “y” to “Should I go ahead with the till's look everywhere?” and “Should the sent-groups drag work that way?” on 2 December at 11:31 and 12:26 CET, session `e1c8d813-e58e-4336-9a81-3b4b8557d72c`. The watcher quoted both at 15:03 in Lane D’s `archive/questions-to-2026-12-02.md`.
