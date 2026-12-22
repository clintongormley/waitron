# A2222 · Shared states on the till

## Reuse search

At `10e1dc4179`, searched `apps/till/src` and `packages/workforce/src/hours-ui` with
`rg 'FirstListRead|firstReadNotice|emptyReadMessage|loading|readError|loadError|retry|_empty|no_|role="alert"|\.error|formMessage'`.
Traced the reads and checked `scripts/{read-state-pieces,read-error-retry,shared-refusal-lines}.test.ts`.
Reuse Floor’s first read, Station’s empty sentence and My Schedule’s separation of reads and writes.
Extend the shared retry focus helper. Staff can retry failed reads without losing choices or repeating writes.

**Current design** · [DESIGN.md, Current drawings and Patterns](../../../DESIGN.md).
[Round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799)
L/F/E option A (2 Dec 2026), one panel per outage (7/10 Dec), [A2037](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule)
e3 and t-r2/4/5-line above buttons (13 Dec), r7b/9/10/14/16 elsewhere (9 Dec). Keep order b6/13
(9 Dec), kitchen k1–9/k12 and hours h4/h8 (11 Dec), other layouts as drawn on main.

**Pieces used** · `packages/ui/src/{first-read,first-list-read,first-read-notice,empty-read-message,i18n/read-state-strings}.ts`,
till `state/first-read.ts`, `widgets/{first-read-notice,refusal-box}.ts`, UI Core `field-styles.ts` and
`components/wt-form-actions.ts`. Keep existing top bars, sheets, lists, fields, buttons and formatters.

## PR 1 · Till states (three hours)

Start with failing browser assertions in sibling suites. S and W mean `apps/till/src/screens` and
`widgets`. Paths omit `.ts`. Shared tests own timing, shapes and the centred empty sentence.

| Location | Behaviour and check |
| --- | --- |
| `state/till-table-opening:170,205`, S `table-order-loading:92`, `till-table-order-screen:1346,1401` | Settle retry when the order replaces loading or Try again returns, never on the menu reply alone. Extend `holdRetryFocus` in UI’s `first-read-notice:216–299` to resolve a replacement heading from the surviving order screen after render only for the same visit. Prefer a redrawn retry. Leave moved focus alone. Test wide keyboard retry and fresh prices in `till-app-open-table.test.ts:1710`, navigation away in `till-table-order-screen.loading.test.ts`. |
| S `till-device-chooser:130,154`, `till-lock-screen:809`, `till-schedule-screen:575–627,762`, `till-ticket-view:429,477` | Device list wait, retry and empty. Show a separate refusal if saving the device fails. Check empty staff, partial shifts/swaps/absences and printer picker wait and empty. |
| W `department-transfers:695,730,939,959`, `device-zones-dialog:288`, S `till-device-settings:49`, W `party-allergy-dialog:883`, `supervisor-override-dialog:631`, `reason-picker:75`, `reason-steps:43,58` | Detail and zone waits. Empty work, incoming, sent, zones, guests, supervisors and reasons. Test retained transfers in `department-transfers.{actions,sender,summaries}` and one failed reasons panel replacing the refusal and retry row in S `item-cancellation`, W `cancel-sheet-view`, `cancel-sheet` and `reason-steps`. No reason stays usable. |
| W `split-joined-dialog:71,330,399` | Use fieldFeedbackStyles and groupError on Tables to split off. Focus that group on a box refusal. Keep the request line separate. Test focus and the partIds description. Remove only the obsolete literal exception at `scripts/shared-refusal-lines.test.ts:116–117` with watcher clearance. |

**Keep** the warning explaining why marking served is unavailable (S `till-table-order-sent-view:67`), invoice delivery rechecks (S `till-ticket-view:654`, reserved delivery work), Pass’s quiet empty line after stale warnings (S `till-pass-screen:665`, A1799), Station’s shared
empty state (S `till-station-screen:836`, unused CSS alone changes no screen), PIN dots:78,
table-split-summary:16 and choice notices in W `modifier-picker:696`, `modifier-picker-fields:85`, `dish-choice-groups:255`.

**Leave out** independent Dashboard changes (I, A2225), setup (D, A2158), Find a bill and its backlog line (F, A2209 PR 2,
watcher 22:54 and 22:59), Pay including `other-card-pay:155` (#6703), closing, reopen, card results,
delivery, correction, refund, discard and booking payments (#6723/6686/6647/6496/6718/6488/6178/6685/6725).
Update both shared component guides and only completed till lines of A1799/A1912. Send 390/1024 English
and Spanish views in both themes to P. File the landing request with P’s report.

PR 1 carries a Design rule change line for Keyboard focus after Try again on the wide order screen.

Land-check:
product: 230-390
tests: 170-310
files:
- apps/till/src/screens/table-order-loading.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/screens/till-table-order-screen.loading.test.ts
- apps/till/src/screens/till-device-chooser.ts
- apps/till/src/screens/till-device-chooser.test.ts
- apps/till/src/screens/till-lock-screen.ts
- apps/till/src/screens/till-lock-screen.test.ts
- apps/till/src/screens/till-schedule-screen.ts
- apps/till/src/screens/till-schedule-screen.test.ts
- apps/till/src/screens/till-ticket-view.ts
- apps/till/src/screens/till-ticket-view.test.ts
- apps/till/src/screens/till-device-settings.ts
- apps/till/src/screens/item-cancellation.ts
- apps/till/src/screens/item-cancellation.test.ts
- apps/till/src/widgets/department-transfers.ts
- apps/till/src/widgets/department-transfers.actions.test.ts
- apps/till/src/widgets/department-transfers.sender.test.ts
- apps/till/src/widgets/department-transfers.summaries.test.ts
- apps/till/src/widgets/device-zones-dialog.ts
- apps/till/src/widgets/device-zones-dialog.test.ts
- apps/till/src/widgets/party-allergy-dialog.ts
- apps/till/src/widgets/party-allergy-dialog.test.ts
- apps/till/src/widgets/supervisor-override-dialog.ts
- apps/till/src/widgets/supervisor-override-dialog.test.ts
- apps/till/src/widgets/reason-picker.ts
- apps/till/src/widgets/reason-steps.ts
- apps/till/src/widgets/reason-steps.test.ts
- apps/till/src/widgets/cancel-sheet-view.ts
- apps/till/src/widgets/cancel-sheet.ts
- apps/till/src/widgets/cancel-sheet.test.ts
- apps/till/src/widgets/split-joined-dialog.ts
- apps/till/src/widgets/split-joined-dialog.test.ts
- apps/till/src/state/till-table-opening.ts
- apps/till/src/till-app-open-table.test.ts
- packages/ui/src/first-read-notice.ts
- packages/ui/src/first-read-notice.test.ts
- scripts/shared-refusal-lines.test.ts
- docs/backlog.md
- docs/backlog/architecture.md
- docs/backlog/dashboard.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-21-h-a2222-shared-states.md

## PR 2 · Clock and hours (three hours)

Include Dashboard My hours pictures in the same matrix and test its shared day window and questions in my-hours-panel.test.ts.

| Location | Behaviour and check |
| --- | --- |
| S `till-clock-in-screen:253`, W `till-clock-out-sheet:171`, S `till-own-time:914`, `till-hours-approval-screen`, `packages/workforce/src/hours-ui/{attendance-questions:186,hours-approval-queue:741–790,hours-day-dialog:456,508,hours-view:454}` | Separate waits, failed day/questions, empty queue/day and action refusals. Check clock-out availability and lost replies in `till-app.{clock,hours,hours-approval}`, `attendance-questions` and `hours-approval-queue`. |

Land-check:
product: 70-130
tests: 60-110
files:
- apps/till/src/screens/till-clock-in-screen.ts
- apps/till/src/widgets/till-clock-out-sheet.ts
- apps/till/src/screens/till-own-time.ts
- apps/till/src/screens/till-hours-approval-screen.ts
- apps/till/src/till-app.clock.test.ts
- apps/till/src/till-app.hours.test.ts
- apps/till/src/till-app.hours-approval.test.ts
- packages/workforce/src/hours-ui/attendance-questions.ts
- packages/workforce/src/hours-ui/attendance-questions.test.ts
- packages/workforce/src/hours-ui/hours-approval-queue.ts
- packages/workforce/src/hours-ui/hours-approval-queue.test.ts
- packages/workforce/src/hours-ui/hours-day-dialog.ts
- packages/workforce/src/hours-ui/hours-day-dialog.test.ts
- packages/workforce/src/hours-ui/hours-view.ts
- packages/workforce/src/hours-ui/hours-view.test.ts
- apps/dashboard/src/widgets/my-hours-panel.test.ts
- docs/backlog.md
- docs/backlog/architecture.md
