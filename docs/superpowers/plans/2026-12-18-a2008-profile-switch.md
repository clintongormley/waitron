# A2008 · Keep the kitchen board visible during a profile change

## Reuse search

Till paths start in `apps/till/src/`.

- `rg -n 'LIVE_STREAM_KINDS|TILL_LIVE_TYPES|queuedLiveRefresh' apps/till/src` found Station and Pass listeners behind the POS-only choice in `layout.ts:32`. Keep the existing timers. [A1761 §3.1](../specs/2026-12-01-a1761-pos-device-design.md) leaves kitchen displays on timers. A2008 §4 item 3 asks for live pickup. That part awaits a separate decision.
- `rg -n 'kitchen-screen-changed|device-unauthorized|readKitchenScreen|Switching to' apps packages` found the board readers, `kitchen-screen-notice.ts`’s identity check and the switch through `till-app.ts`’s boot. Reuse those reads without clearing the board first.
- `rg -n 'inert|opacity|slot="status"' apps/till/src/screens` found `till-counter-floor.ts`’s native `inert` and dimming pattern and the boards’ status slots. Use the pattern with the shared disabled opacity. Use one strip under the shared header, outside the dimmed content. A timed `wt-notice` would have to disable its timer.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) and [spec §3.11 and §4 item 3](../specs/2026-12-11-a2008-kitchen-boards-design.md#311-profile-change-on-the-device-k7), frame **k7**, approved 11 December 2026 (§1 answer 8). Keep ☰ as chosen 13 December.

## Pieces used

- Extend `widgets/kitchen-device-header.ts` with a 52 px grey strip with `role="status"` below the header. Dim only the old board with `--wt-opacity-disabled` in `widgets/kitchen-board-parts.ts`. Keep `widgets/{station-queue,pass-board}.ts`’s columns, cards and empty states. Make old controls including ☰ inert.
- Translate **Switching to {screen}…** in `i18n/strings.ts` and `i18n/strings/kitchen.ts`. Keep the short names Station, Pass and Pass display beside the screen names in `kitchen-screen-notice.ts`.

## One change for dedicated kitchen displays

1. In `screens/till-kitchen-screens.ts` and `till-app.ts`, add a keep-board option to the existing `#boot` to defer reset and sign-in while checking identity after `screens/till-{station,pass}-screen.ts` signals a switch. A refused board read can mean a removed board. Keep normal boot for revoked identity or a move to a till. Preserve sign-in, personal visits and server permission checks.
2. Once the new board is known, show the strip while `readKitchenScreen` loads it. For all-Watch, reuse `state/station-screen-settings.ts` and wait for the watch board in `screens/till-station-board.ts`. Swap permissions and board together. Pass display stays view only. Keep the existing error and unavailable states. Discard overtaken replies.
3. Clear the strip when the replacement draws. Remove `sayIfSwitched`, its timer, `kitchenScreenSwitchedText` and every translation of `kitchen_screen.switched`.

## Focused checks and size

Run `pnpm --filter @waitron/till exec vitest run <files>` for each failing case, then rerun the files after the fix.

- In `till-app-boot-and-counter.test.ts` replace the post-switch message and timeout expectations with a held Station reply after a refused Pass tap. Check old cards, blocked controls, translated strip, no blank or sign-in, then new controls and no second message. Cover revocation and an overtaken reply. Check all-Watch keeps the strip until Pass display draws and a move to a till starts normally without a strip.
- Rerun `till-app-live-connection.test.ts` unchanged, `kitchen-screen-notice.test.ts` and `i18n/strings.test.ts`.

Compare k7 in English and Spanish, both themes, at 1512, 1024 and 390 px for Lane P. Update the shared header in `docs/developers/{shared-pieces,design-system}.md`, kitchen guides in `apps/server/src/guide/{en,es}/kitchen-service.md` and the remaining A2008 scope in `docs/backlog.md`. Estimate 120 product lines and 110 test lines. No server, subscription or dashboard changes.

Design rule change: During a kitchen profile switch, show a grey status strip below the shared header and dim the old board until the new board draws.
