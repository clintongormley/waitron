# A1761 slice 3 · Follow the Point of Sale window width

The [design](../specs/2026-12-01-a1761-pos-device-design.md) records owner approval on 1 December. In this proposed first width PR, Order and Counter switch at 800 CSS px. A 768 px upright till gains the narrow layout. A phone at 844 × 390 keeps both columns. Resizing keeps the open draft and Back destination. The shell change and timer retirement need clearance of their own.

## First PR

1. In `till-app-device-zones.test.ts`, resize the real window across 799/800 in both startup presentations and check the panes. The Order and Counter suites keep the draft, scroll, focus and Back checks and verify that the menu is at least 300 px wide at 800. The Find a bill suite checks full-screen Pay at 760 px and in short landscape. Run the new assertions before implementation.
2. Share `POS_WIDE` from `widgets/chooser-styles.ts` across `screens/order-columns.ts`, `till-table-order-screen.ts`, `widgets/find-bill-dialog.ts`, `till-shell.ts` and `floor-bar-styles.ts`. Remove `DRAFT_SIDE_BY_SIDE_MIN_WIDTH`, the padding subtraction and probe-only inset (`table-action-panel-placement.ts`, `till-counter-screen-styles.ts`, `shell-edge.ts`). Keep the resize observer for repositioning and existing height exceptions. Use `MediaQueryController` for Floor. Only `floor-bar-styles.ts` has an 800 px width stylesheet check. Paid measures height.
3. **Short landscape Floor.** At 844 × 390 use the wide overview per redesign §9.10, including mixed zones. The existing mixed-zone exception governs the footer and shortcuts. Keep it until the shell change. If the map, jobs and controls do not fit, report a deviation before adding a height exception. Take pictures for Lane P and the owner. Keep 40rem for gutters, chooser and logo fit, map labels, cards, menu tiles, kitchen and Paid spacing. Move the shell's 40rem compact Counter navigation and name-in-More with the later shell change. Keep 480/440 px local fits, height and container rules. Keep shared tiles and Dashboard preview at 720 px and reserve the actual tile height in `table-menu-sheet.ts` at 720–799.
4. Sweep every till test that uses a host width of 720 px or more to choose the wide layout. Use real window sizes for those fixtures, keep their behavior assertions and run the changed files after the switch. Report OVER BUDGET if test changes exceed 345 lines. Run Till typecheck, guide checks and Lane H’s fiscal and menu checks. Update A1761, both `table-service.md` guides and the design system. Inspect 390, 768 portrait, 844 × 390 and 1280 in light and dark, English and Spanish. Estimate 110 changed product lines and 230 changed test lines, plus docs.

## Proposals before replacing the startup flag (§3.9)

| Decision | Wide / handheld today → proposal |
| --- | --- |
| Start and retry | Restores tab / prefers Floor or a named Counter, catches a failed zone read and can hide Settings. Use `deviceZoneNavigation`, restore selected destinations and show Retry and available Settings. |
| Scope and stale reads | Refuses missing zone selection / can proceed and checks the URL after a Counter read. Keep selected-zone checks and stale-answer guards on both, including held drafts. |
| Routes | Order drill / Order tab with pane history and remembered return zone. Preserve the active table, bill, pane and Back route across resize. Resolve invalid Counter restores from the profile. |
| Shell and Floor | Tabs, separate operator actions and station summary / More, held-table shortcuts, Ready and mixed-zone footer. Keep profile and person access at both widths. Use §9.10 for wide and the compact footer below the switch. |
| Reads | Eager Counter, station and staff reads / some deferred reads, extra Floor rereads and no-live Make now fallback. Preserve existing entry points and fallbacks while removing the flag. |
| Counter and Send | Wide can load a found Counter order into its basket. Use both sides' zone and held-basket checks. Return to Floor after Send per §3.6. Today handheld stays. Keep Pay and send on Pay. |
| Tenders and reader | Implicit manual card and pressable Charge without reader / offered methods and a named ready reader. Use §3.5, capabilities and selected equipment for Whole bill, reader loss and zero-total closure. Keep simulator fields for the simulator provider. |
| Pay progress | Wide may hide reader, pending and next guest / handheld shows them. Keep those, the current method, quote and request across resize. Keep active confirmation and Pay on presented bills. |
| Presented and receipt | Handheld reads equipment on opening Presented, distinguishes unconfirmed elsewhere and follows the original bill after a non-F1 receipt. Read equipment when that checkout shows it, share the unconfirmed meaning and follow a receipt's known source. Keep request, visit and session guards. |

This PR builds none of the §3.9 proposals. The later startup-setting plan lists each branch by file and line. The timer plan separately proves live settlement and reconnect recovery before removing any reread.
