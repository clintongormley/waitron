# Lane K · A1984 PR 5b · Order screen alerts

## Reuse search

- `rg -il 'A1984|A1974|forgotten' DESIGN.md docs/{developers,backlog,superpowers}` → [original PR 5](2026-12-11-k-a1984-quieter-order.md), [A1974](2026-12-11-a1974-one-alert-per-table.md#the-order-screen-a1984-2-if-it-comes-to-a1974), [5a](2026-12-17-k-a1984-course-lateness.md). Main `c4caffa846` includes Checked #5792, wording #5888 and course waits #6305.
- `rg -n 'courseLateness|latenessJob|tableWarningBand|flashMessage|onSwitchBill|rereadOpenTableOrder' apps/{server,till}/src` → reuse the box reply, words, answers and bill switch below. Extend Order’s strip. Floor’s worst wait lacks bill identity. Pass times released dishes differently.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [A1984 §§1–2, 3.3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md), owner 9 Dec 2026. Phone b1/1–3, b2/6, b3/12 and wide b6/13–14 supersede `till/d,g,i,j` and the `m,s` order columns.
- Use A1974 a3/a3b and a4/a4b for wording. DESIGN.md:1475–1478 dates a1–a7 to 9–12 Dec. The watcher cleared a1b’s existing warningStrip with Snooze 5 min and Checked on 17 Dec at 08:40. Compare with b3/12. [Owner, 13 Dec](../../backlog/till.md#a1984-a-quieter-order-screen-on-the-phone) wants Forgotten to open the named bill and the fading warning gone.

## Pieces used

Under `apps/till/src/`, reuse `state/{bill-state,table-precedence,floor-look}.ts` for shown bills, labels, priority and `latenessJob` durations, `widgets/{group-name,refusal-box}.ts` for names and failures. Keep `packages/ui/src/components/wt-{course-heading,icon,button,row-actions,menu-row,toast}.ts` for folding, timer and arrow, answers, picker and other notices.

## One change at both widths

See the late course, switch bills and answer Check the table from Order. Estimate **production +190–240/−55 lines**, **tests +175–225/−35 lines**, no new test support. Keep Floor, Counter, server rules and payments unchanged. PR 5c’s separate safe taps work keeps §8.3’s footer delay, toast clear of Fire and touch hover tests under the existing Faults bullet.

From `apps/till`, run `pnpm exec vitest run --reporter=default src/<file>` per suite. See each new case fail first, then pass. Check counts.

- [ ] **Data** · New `state/order-alerts{,.test}.ts` — “Repeated and ungrouped courses stay separate”, “Forgotten wins, then oldest”. Match `api/kitchen-api.ts`’s `courseLateness` by bill, group and course, including nulls, to `state/sent-sections.ts`’s waiting rows. Pick one per mixed heading and per shown bill, including paid bills. Omission clears alerts.
- [ ] **Headings** · `widgets/sent-orders.test.ts` — “Amber Late 12 min turns red at Forgotten 23 min while folded”. In `widgets/{sent-orders-model,sent-orders,sent-orders-styles}.ts` replace the active heading’s state, preserving count, Serve all and Done. Move heading state rendering out of sent-orders.ts (998 lines) and share words across heading, link and picker in new `widgets/order-alert.ts` using `waitingSince` and `packages/ui/src/ticking-clock.ts`.
- [ ] **Screen** · `screens/till-table-order-screen.{bill-switcher,wide,panel-footer,menu-sheet}.test.ts` — “Each affected bill shows its wait”, “One link under the title”, “Menu keeps Reprint without repeating alerts”. In `screens/{till-table-order-screen,till-table-order-top-bar,table-bill-controls}.ts` link the most urgent other bill, **Bill 2 · Drinks · Forgotten 16 min ›**. Omit unknown course names. Share the picker’s `leavingActions` and `switch-bill` with `keepOrder: true`. Replace the branches in `#head` with a call to the shared strip in `widgets/table-status.ts` to stay within the screen cap. Use one head including `screens/table-print-problem.ts`. Remove width-specific notice placement in `screens/{order-column,order-column-styles,table-order-screen-styles}.ts`.
- [ ] **Warnings** · `widgets/table-status{,.a11y}.test.ts` — “Check survives lateness without a duplicate or pop-up”. Extend `warningStrip` for both the bill link and Check. Leave Floor’s call unchanged. In `widgets/table-status.ts` drop Forgotten from the flash. When Order shows course waits, pick its top job again without lateness before drawing the strip. Test Bill requested alongside Forgotten and preserve Ready and Fire. Keep the generic warning if the course read fails. Drop `table.flash_forgotten` from `i18n/{strings,strings/floor}.ts`. Retain Bill requested and exercise existing close checks with Ready in `screens/till-table-order-screen.flash-notice.test.ts`.
- [ ] **App** · `till-app-parties.test.ts` — “Alert saves draft and opens Bill 2” via `state/till-table-bill-navigation.ts`. `till-app-table-warnings.test.ts` — “The answers under the title clear after Checked”. Reuse existing tests for pending, refusal and permissions where covered. Reuse `till-app.ts` permissions and `state/{warning-replies,table-warning-answers}.ts`. Under **Check the table · 14 min**, keep both 44 px buttons disabled while waiting. **Snooze 5 min** postpones the warning. **Checked** restarts the full countdown.
- [ ] **Refresh** · `till-app-live-connection.test.ts` — “Late becomes Forgotten without a write”. In `state/{till-table-draft,till-table-reads}.ts` use the 15-second timer while live only for visible orders with waiting dishes. A second bill can become late without changing Floor’s worst wait. Read current orders alone on that path. Keep the draft and split/payment timer conditions, hidden-screen and stale-reply checks. Share the existing callback at `till-app.ts:1270` without growing the file. Check no extra reads once served.

Update `apps/server/src/guide/{en,es}/table-service.md`, `docs/developers/{shared-pieces,design-system}.md` and remove only A1984’s two alert bullets in `docs/backlog/till.md`. Quote the owner’s 13 Dec request in the PR and include `Design rule change:`.

**Lane P before landing** · Compare local pictures at 390/1180 px, English/Spanish, light/dark, against the frames above. Show open and folded courses, picker, switching before/after and Check before/after Checked. Keep pictures out of Git.
