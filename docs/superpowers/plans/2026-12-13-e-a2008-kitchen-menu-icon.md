# A2008 · Use the till’s menu icon on kitchen boards

## Reuse search

- `rg -n 'hamburger|wt-row-actions' apps/till/src/widgets/{floor-bar,kitchen-device-header}.ts packages/ui/src/components/wt-row-actions.ts` found the floor’s `hamburger` icon and the shared trigger’s existing `icon` property. Use that property in the kitchen header. The floor’s sheet and custom trigger content serve its bottom bar.
- `rg -n 'kitchenDeviceHeader|⋮' docs/developers/{shared-pieces,design-system}.md apps/server/src/guide/{en,es}/kitchen-service.md` found the existing shared header and both guides’ directions for opening its menu. Update the references to the icon there and in the A2010 kitchen-menu backlog entry.

## Current design and pieces used

Station, Pass and Pass display show ☰ at the end of their existing header. Use frames k2 and k12 and spec §3.2, approved 11 December 2026, with the owner’s 13 December choice of ☰, “☰, as the rule says (Recommended)”, relayed by the watcher at 14:17 in Lane E’s `questions.md`. That choice supersedes the dots in the frames and in the kitchen exception under “☰ and ⋮”. [Current drawings](../../../DESIGN.md#current-drawings) · [A2008 spec](../specs/2026-12-11-a2008-kitchen-boards-design.md#32-the--menu-k2-k12)

Reuse `kitchen-device-header.ts` for the whole header. The header uses `wt-waitron-lockup` for the logo, its existing board title and counts, `wt-button` with its existing Columns icon and `help-badge.ts` for Columns, and `wt-lozenge` for View only. The existing `wt-row-actions` popup and `wt-menu-row` settings keep the translated accessible name, menu rows and focus handling. Station layout, card actions and the future settings are separate A2008 cuts.

## Build and verify

1. In `apps/till/src/till-app.pass-screen.test.ts`, extend the existing dedicated Pass, Station without stations, and Pass display cases. Check that the actual button’s `wt-icon` is `hamburger` in each. Keep the existing Pass click and visible menu-row checks, Station availability check, and Pass display status and work columns checks. Run those cases first and expect `kebab` in place of `hamburger`.
2. In `apps/till/src/widgets/kitchen-device-header.ts`, set `icon="hamburger"` on the existing settings `wt-row-actions`. Run `pnpm --filter @waitron/till exec vitest run src/till-app.pass-screen.test.ts` and check the existing menu and the three icon assertions. Update both kitchen guides, the catalogue and usage entries for the header, and the A2010 reference in `docs/backlog.md`. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`.
3. Reuse the previous header picture cases to compare Station, Pass and Pass display in English and Spanish, light and dark, at 390, 1024 and 1512 px. Include a closed header and an open menu so Lane P can check the symbol and placement. The PR’s `Design rule change:` line records that the kitchen device menu now follows the ☰ rule, for Lane P to update DESIGN.md. Land after Lane P’s picture pass and green CI, per the watcher’s 14:17 go-ahead for that sequence.

Estimate 1 product line, 9 test lines and up to 8 documentation lines beyond this plan. Send the plan for Claude’s read and watcher clearance before building.
