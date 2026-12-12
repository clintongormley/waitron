# A2008 · One card across the kitchen

Station, Pass and Pass display show the place, order numbers and waiting or ready time on the same card. The watcher cleared the implementation split on 12 December at 03:07 and the combined card diff at 03:16 in Lane E’s questions.md. Claude reviewed the plan before those changes.

## Current design

- Use k1 Pass, redrawn k3 Station, k6 Pass display and k8/k9 narrow Pass, approved 11 December 2026 in DESIGN.md’s Current drawings and the [spec, §§3.4–3.5, 3.8–3.9 and 3.12](../specs/2026-12-11-a2008-kitchen-boards-design.md).

## Pieces used

- In `apps/till/src/widgets/`, reuse `orderNumber`, `groupName`, `takeAwayMark`, `kitchenAllergyMarker`, `ageAccentClasses` and the existing dish templates. Use `formatDayLength` from `packages/shared/src/duration-format.ts`. Both boards share `kitchenCard` and its styles. The age label has its own approved shape and warning fills.

## Build and verify

1. Replace both card shells with `kitchenCard`. Pair a joined bill’s place with its current and former order numbers and name its note by order number. Keep party-qualified group labels for paper matching. Take the Pass age from its existing view and the Station Ready age from the last recorded ready time. Share the border, age label and dividers. Keep the existing board-specific actions, warnings and thresholds. Late or forgotten wins over Ready green. Use `formatDayLength` even overnight.
2. Test the border, age label, held and empty action area, and reduced-motion behaviour once in `kitchen-card.test.ts`. Station and Pass checks pin the values and controls their board supplies. Run the changed files in Chromium, compare both themes at 1512, 1024 and 390 px, and update the guides and backlog.
3. In the next PR, add the quantity column with the 1024 px Overview default for unsaved Station layouts. Keep saved layouts, preserve named options and muted reference dishes, and bring forward Lane P’s mixed Held label, allergen marks and dish-row points from its first read.

Header, column headings, Overview styling, device choices, new action buttons and Undo, held-table allergies, and View only remain in later cuts.

At 03:37 the watcher directed the k1 treatment for a requested To fire card. Draw its dashed border and a localized Asked time in the heading, and apply Lane P’s first read to the card dividers, notes and joined bill spacing.
