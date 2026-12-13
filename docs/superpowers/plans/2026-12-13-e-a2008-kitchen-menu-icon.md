# A2008 · Use the till’s menu icon on kitchen boards

## Reuse search

- `rg -n 'hamburger|wt-row-actions' apps/till/src/{till-app-icons.ts,widgets/{floor-bar,kitchen-device-header}.ts} packages/ui/src/components/wt-row-actions.ts` found the floor’s registered `hamburger` icon and the shared trigger’s `icon` property. Use that property in the kitchen header. The floor’s sheet and custom trigger content serve its bottom bar.
- `rg -n 'kitchenDeviceHeader|⋮' docs/developers/{shared-pieces,design-system,design-decisions}.md apps/server/src/guide/{en,es}/kitchen-service.md docs/superpowers/specs/2026-12-11-a20{08,10}* docs/backlog.md` found the references listed below. The design-system usage entry already describes the header without naming the glyph.

## Current design and pieces used

Station, Pass and Pass display show ☰ at the end of their existing header. Use frames k2 and k12 and spec §3.2, approved 11 December 2026, with the owner’s 13 December choice of ☰, “☰, as the rule says (Recommended)”, relayed by the watcher at 14:17 in Lane E’s `questions.md`. That choice supersedes the dots in the frames and in the kitchen exception under “☰ and ⋮”. [Current drawings](../../../DESIGN.md#current-drawings) · [A2008 spec](../specs/2026-12-11-a2008-kitchen-boards-design.md#32-the--menu-k2-k12)

Reuse `kitchen-device-header.ts` for the whole header. The header uses `wt-waitron-lockup` for the logo, its existing board title and counts, `wt-button` with its Columns icon and `help-badge.ts` for Columns, and `wt-lozenge` for View only. The existing `wt-row-actions` popup and `wt-menu-row` settings keep the translated accessible name, menu rows and focus handling. Station layout, card actions and the future settings are separate A2008 cuts.

## Build and verify

1. Extend “puts the dedicated Pass controls together in one header” in `apps/till/src/till-app.pass-screen.test.ts`. Check the trigger’s rendered `wt-icon` is `hamburger` and has a drawn path. Keep the existing click and visible menu-row checks. Run the case first and expect `kebab` in place of `hamburger`.
2. Set `icon="hamburger"` on the existing settings `wt-row-actions` in `apps/till/src/widgets/kitchen-device-header.ts`. Run `pnpm --filter @waitron/till exec vitest run src/till-app.pass-screen.test.ts`. Update both guides in `apps/server/src/guide/{en,es}/kitchen-service.md`, the catalogue entry in `docs/developers/shared-pieces.md`, and the A2010 reference in `docs/backlog.md`. Record the dated decision in `docs/developers/design-decisions.md` and add a dated pointer in the A2008 spec (§3.2) and the A2010 account spec (§4, kitchen route). Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`.
3. Reuse the earlier header picture cases and load the normal `till-app-icons.ts` registration in that temporary capture. Compare Station at 1024 px in English light, the frame the owner saw, with the menu closed and open. Include Pass at 390 px in Spanish dark and Pass display at 1512 px in English dark. The PR’s `Design rule change:` line records that the kitchen device menu now follows the ☰ rule, for Lane P to update the exception, the header pattern and Current drawings. Land after Lane P’s picture pass and green CI, per the watcher’s 14:17 direction.

Estimate 1 product line, 5 test lines and up to 12 documentation lines beyond this plan. Send the plan for Claude’s read and watcher clearance before building.

**14 December picture follow-up.** Lane P’s 19:29 read found the smaller icon, and the watcher’s
23:47 note asked for one rule at the floor’s size. The floor bar and kitchen header share
`screenMenuIcon` and `screenMenuIconStyles` in `apps/till/src/widgets/screen-menu-icon.ts`. The
Pass test checks the icon placed in the trigger, its size and its whole-pixel drawing setting.
