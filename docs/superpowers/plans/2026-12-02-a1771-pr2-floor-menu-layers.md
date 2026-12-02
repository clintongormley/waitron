# A1771 PR 2 · Two layers in Floor More and Zones

Staff see pending work first, find less-used actions one tap deeper and reach today’s layout from
Zones. This is Lane F’s “(2) ☰ in two layers + the zone sheet's layout row” with decisions 3 and 5
of the [owner-approved menu design](../specs/2026-12-01-till-floor-menu-two-layers-design.md).
The watcher’s 1 December 17:16 sequence puts the universal bar in PR 3. Lane D’s shared menu rows
and wide panel are on main (#4905, `f397200ca4`). Build clearance is pending.

**Scope.** Change the existing Floor footer and its reuse on handheld Counter with Counter zones
(`till-shell.ts:526,786,1633–1641`). Keep the wide header, Floor/Counter/Pass routes, List/Map and
zone toolbar until PR 3. The other More menus, startup and map behavior are outside this slice.

1. **More.** Start with failing browser assertions in `till-shell.device-zones.test.ts`. Check quiet,
   approval-only and transfer-only states, amber counts, permissions, and direct access for groups
   with one row. Skip empty groups. Check each group opens in the same popup, Back returns focus to
   its entry, Escape and reopening restore the first layer, and a destination closes and fires once.
   Replace the inline `#floorMenu` markup with a call passing existing action fragments from
   `apps/till/src/widgets/till-shell.ts` to a small `floor-menu-layers.ts` renderer. Keep the existing
   `wt-row-actions` host and grouped `wt-menu-row` markup, clock, float, Help, Log out and Powered by.
   Render the spec’s groups, subtitles and direct This phone rows. Use `data-keep-open` on layer
   switches, focus Back on entry and clear local layer state on that sheet’s close event. Keep the
   shell under its 1,750-line cap by removing its flat floor markup.
2. **Zones.** Extend the same browser suite with arrow-key entry and Back, layout absent under All
   zones, without edit permission or on Counter, and no action at zero. Keep the window behavior in
   `floor-zone-menu.test.ts` and the real Choose zones action in `till-app-device-zones.test.ts`.
   In `floor-bar.ts` keep the chooser’s `role="menu"`, current room/Counter/kitchen choices and badges.
   Use 52 px choices, then **{zone} layout** and **Choose zones for this phone**. Make the new actions
   and Back keyboard menu items. Own the layout layer in the chooser and restore its first layer on
   dismissal or a zone/permission change. Pass layout availability and actions from `footerControls`
   in `screens/till-floor-screen.ts`, replacing `zonePlanRows`. Add the All zones gate. Reuse
   `floor-zone-menu.ts` counts and window actions for **Add a spare table**, **Taken off** and
   **Back to the {set} plan**. Keep the existing named-set gate and wide toolbar.

**Two proposals for watcher clearance.** In Bills and cash, keep one **Transfers** row with the
incoming count. Use the existing action when there is incoming work, a pending outgoing request or
an eligible saved bill on Counter. Otherwise show disabled **None**. The first layer says **Incoming
transfers** for positive counts. In `till-app.ts` and `screens/till-hours-approval-screen.ts`,
distinguish a permitted count that is loading or failed from a confirmed zero. Keep an unnumbered
**Hours to approve** route outside **Waiting for you** while the count is unknown. Reserve that
heading for positive counts. Test the outgoing-only case, a failed approvals read and a late count
without lost focus. Give the layered labels their own EN/ES keys in `i18n/strings.ts`.

**Pass checks.** Watch new assertions fail on the flat menus, then pass after each change. Run the
named suites plus `till-app.hours-approval.test.ts`, `till-app.problem-report.test.ts`,
`till-app.pass-screen.test.ts`, `till-app-boot-and-counter.test.ts` and
`till-floor-screen.zone-menu.test.ts` via `pnpm --filter @waitron/till exec vitest run <files>`.
Check `pnpm --filter @waitron/till typecheck` and the root `product-file-size` and `action-menu-styles`
guards. Update `apps/server/src/guide/{en,es}/{table-service,staff,about,till-notices}.md` and
`docs/backlog.md`. Keep guide anchors and wide routes, and run `guide-content` and `guide-links`.

**Pictures and size.** Compare `floor-menu-two-layers.html` in the shared `2026-12-01-floor-menu`
mockups (`#top-busy`, `#top-quiet`, `#bills`, `#phone`, `#zone`, `#zones2`, `#wide`). Check 390 px,
700 px and a wide handheld with Counter zones, then the existing wide-till toolbar and navigation.
Take untracked light/dark and EN/ES comparisons for Lane P and the owner. Budget about +250/−80
product lines and +220/−55 test lines, plus the guide edits.
