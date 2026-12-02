# A1771 PR 2 · Two layers in Floor More and Zones

Staff see waiting work at a glance, find other actions one tap deeper and reach today’s layout
from Zones. Lane F’s `queue.md` (A1771) asks for “(2) ☰ in two layers + the zone sheet's layout row”
and says “PR 2 needs Lane D’s A1771-1 and includes menu decisions 3 and 5.” The owner’s approval is
recorded in the [menu design](../specs/2026-12-01-till-floor-menu-two-layers-design.md) and
[alternate-width design](../specs/2026-12-01-till-floor-plan-fit-swipe-design.md). The watcher set
the order on 1 December at 17:16 and requested the plan on 2 December at 00:38 after #4905
(`f397200ca4`). Build clearance is pending Claude’s plan review and the watcher’s decision.

**Scope.** `apps/till/src/widgets/till-shell.ts:526,786,1633` chooses the Floor footer below 800 px
shell width or on handhelds with Counter zones. `counterFooter` also uses both sheets on handheld
Counter with Counter zones, with no Floor argument. Give it layered More and the compact picker.
Keep the existing wide header More, Floor/Counter navigation, Pass, zone tabs, List/Map and ⋮.
PR 3 brings the universal bar and Counter navigation. Leave other More menus, startup and map
treatment outside this slice.

1. **Start with failing browser assertions.** In `apps/till/src/widgets/till-shell.device-zones.test.ts`,
   open each layer in the same popover with real clicks and keys. Check focus on Back, return focus
   to its entry, Escape to the trigger, fresh first layer on reopening, and that a real destination
   closes the sheet and fires once. Check quiet, approval-only and transfer-only states, amber counts,
   permission gates, direct My hours without Schedule, and zero-count rows disabled with no action
   or dialog. Move the layout assertions from More to Zones. Check All zones, denied edits and
   Counter omit layout and that positive spare/taken-off counts and reset reach their current
   dialogs. Keep the widening and keyboard assertions. `apps/till/src/till-app-device-zones.test.ts`
   owns Choose zones opening and saving the
   real dialog. Expect the new cases to fail on flat More or the missing layout entry.
2. **Build in the existing Lit render paths.** In `apps/till/src/widgets/{till-shell,floor-bar}.ts`,
   reuse #4905’s `wt-row-actions` menu variant, `data-sheet-group`, `wt-menu-row` and warning badges.
   Keep person, clock, float, Help, Log out and Powered by on top. **Waiting for you** shows permitted
   positive **Hours to approve** and **Incoming transfers**. Use spec subtitles and existing gates for
   **Bills and cash**, **Your time** (one row opens directly) and **This phone** (Language, Theme/press
   buzz, Equipment, Profile, Report a problem and About, without the Settings disclosure).
   Keep layer choice local. Use `data-keep-open` on layer switches and Back, keep actual choices’
   dismissal behavior, and reset on the sheet’s own `wt-row-actions-toggle` close
   (`packages/ui/src/components/wt-row-actions.ts:333,587`).
3. **Move layout into Zones.** Reuse `footerControls`/`zonePlanRows` in
   `apps/till/src/screens/till-floor-screen.ts:2280,2315` and `planRows`/`openPlanAction` in
   `apps/till/src/widgets/floor-zone-menu.ts:155`. Keep room/Counter/kitchen choices and badges.
   Use regular 52 px choices, then **{zone} layout** and **Choose zones for this phone**.
   **Until the next service** holds **Add a spare table**, **Taken off** and **Back to the {set} plan**.
   Keep the existing plan/`canChangeToday` gate and omit reset without a named set. Use
   `apps/till/src/i18n/strings.ts` for spec copy, including **Horas por aprobar**, **Traspasos entrantes**,
   **Distribución de {zone}** and disabled **None** / **Ninguno** or **Ninguna**.

**Assumption for review.** Preserve **Transfers** in Bills and cash at zero or unknown incoming
count when there is sent activity or a current bill to request from. Use one flag from the existing
snapshot/current bill (`apps/till/src/till-app.ts:1105,25067`) and the existing `open-transfers`
event. The window offers Request and Withdraw (`apps/till/src/widgets/department-transfers.ts:789–818`).
Test this route alongside a disabled zero-count **Incoming transfers**.

**Pass checks.** Repeat `pnpm --filter @waitron/till exec vitest run till-shell.device-zones.test.ts till-app-device-zones.test.ts till-floor-screen.zone-menu.test.ts floor-zone-menu.test.ts till-app.pass-screen.test.ts`.
Keep the toolbar and write assertions and run `pnpm --filter @waitron/till typecheck`. Update More,
cash and transfers, layout/reset, Equipment, Profile, device zones, My hours and approval routes in
`apps/server/src/guide/{en,es}/{table-service,staff}.md`, keeping wide paths and anchors. Run
`pnpm --filter @waitron/server exec vitest run guide-content.test.ts` and
`pnpm exec vitest run scripts/guide-links.test.ts`. Trim the completed menu scope in `docs/backlog.md`.

**Pictures.** Compare `~/waitron-campaign-shared/mockups/2026-12-01-floor-menu/floor-menu-two-layers.html`
(`#top-busy`, `#top-quiet`, `#bills`, `#phone`, `#zone`, `#zones2`, `#wide`) at 390 and 700 px,
plus a 1280 px handheld with Counter zones. Use `#zones2` for the layout entry. At 1280 px on a
till also check the actual header More, toolbar ⋮ and Counter/Pass routes. Compare the full-width
phone sheet and #4905’s ~420 px panel above the opener independently of the future bar.
Capture light/dark and EN/ES untracked for Lane P, then the owner.

**Size.** About +200/−70 product lines for markup, focus and copy, +140/−30 test lines by extending
existing cases. Put sheet markup in `floor-bar.ts` to keep the shell and Floor screen within their caps.
