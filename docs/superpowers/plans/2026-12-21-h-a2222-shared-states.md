# A2222 · Shared states for Till and Dashboard

## Reuse search

At `10e1dc4179`, searched `apps/{till,dashboard}/src`, `packages/*/src/dashboard` and `packages/workforce/src/hours-ui` with `rg` for `FirstListRead|firstReadNotice|emptyReadMessage|loading|readError|loadError|retry|_empty|no_|role="alert"|\.error|formMessage`. Traced handlers and checked `scripts/{read-state-pieces,read-error-retry,shared-refusal-lines}.test.ts`. Extend callers using Orders’ grouped retry and My Schedule’s separate action errors. Retry only failed reads, keeping rows and drafts. Never replay a write.

**Current design** · Owner approvals from [Current drawings and Patterns](../../../DESIGN.md), 2026.

- [Round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799), option A in `option-L/F/E.png` (2 Dec). Grey shapes after 300 ms, Still waiting after 5 s, pale red Try again on failure, centred grey sentence only on confirmed empty. One panel per outage (7/10 Dec).
- [A2037, The rule](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule), `e3`, `t-r2/4/5-line` (13 Dec) replace boxes above buttons. Keep `r7b/9/10/14/16` (9 Dec) without buttons and errors beside fields.
- Retain order §10 `b6/13` (9 Dec), kitchen A2008 §3 `k1–9/k12` (11 Dec), Find a bill §§7.12–13 `be/bf` (26 Nov, single list 7 Dec, `f2` 10 Dec), Menus §§1,6 desktop/editor `6/7/9` (24 Nov, phone rows replace table 7 Dec), Calendar §3 `q1b–q4b/s2–4` (29 Nov), equipment `m7` (4 Dec), hours A1979 `h4/h8` (11 Dec). Keep undrawn layouts as on main.

**Pieces used** · [Shared pieces](../../developers/shared-pieces.md) and [design system](../../developers/design-system.md), unchanged.

- Timing, retry, focus, empty and words in `packages/ui/src/{first-read,first-list-read,first-read-notice,empty-read-message,i18n/read-state-strings}.ts`. Till `state/first-read.ts`, `widgets/{first-read-notice,refusal-box}.ts`. Dashboard `widgets/{first-list-read,dashboard-read-notice}.ts`, `packages/dashboard-kit/src/codes.ts`.
- Fields and refusals in `packages/ui-core/src/{field-styles,components/wt-form-actions}.ts` and UI `list-refusal-actions.ts`. Keep UI `components/wt-{placeholder,top-bar,tabs,date-range-filter,data-table,card,answer-row,dialog,step-sheet,input,button,form-actions,foot-button-bar}.ts` and `packages/shared/src/{date-time,money-format}.ts` defaults.

## Code inventory and checks

Three working hours to open each PR. S/W mean `screens/` and `widgets/` under each app’s `src/`. Paths omit `.ts`. Start with failing browser assertions in the named `.test.ts` suites. Shared tests own timing and appearance. Staff keep their place through a failed read and can retry without losing edits.

| Till first | Change and check |
| --- | --- |
| `state/till-table-opening:170,205`, S `table-order-loading:92`, `till-table-order-screen:1346,1401` | Wide retry returns void and replaces the bar. Focus the next retry or new heading only on the same visit if focus fell to the page. Keep fresh prices in `till-app-open-table:1710`, test moving away in `till-table-order-screen.loading`. |
| S `till-device-chooser:130,154`, `till-lock-screen:809`, `till-schedule-screen:575–627,762`, `till-find-bill-screen:797–842`, `till-pass-screen:665`, `till-ticket-view:429,477` | Sibling suites cover device wait/failure/empty and tab refusal, empty staff, partial shifts/swaps/absences, search options/results and printer picker waits/empties. Use `emptyReadMessageStyles` only for Pass’s quiet paragraph after warnings (`till-pass-screen:1697,1915`). |
| W `department-transfers:695,730,939,959`, `device-zones-dialog:288`, S `till-device-settings:49`, W `party-allergy-dialog:883`, `supervisor-override-dialog:631`, `reason-picker:75`, `reason-steps:43,58` | Detail/zone waits, empty work/incoming/sent, zones, guests, supervisors and reasons. Check retained transfers in `department-transfers.{actions,sender,summaries}`, read retry alongside optional No reason in `reason-steps` for cancellation and adjustments. |
| W `split-joined-dialog:71,330,399`, `modifier-picker:696`, `modifier-picker-fields:85`, `dish-choice-groups:255` | Replace `.choice-error` with shared field styling. Test `partIds` description, focus, seats and existing request line separately in `split-joined-dialog`. Keep size, stale extra and unavailable choice notices distinct from refusals. |
| S `till-clock-in-screen:253`, W `till-clock-out-sheet:171`, S `till-own-time:914`, `till-hours-approval-screen`, `packages/workforce/src/hours-ui/{attendance-questions:186,hours-approval-queue:741–790,hours-day-dialog:456,508,hours-view:454}` | Separate waits, failed day/questions, empty queue/day and action lines. Preserve clock-out availability and lost-reply checks in `till-app.{clock,hours,hours-approval}`, `attendance-questions`, `hours-approval-queue`. |

| Dashboard second | Change and check |
| --- | --- |
| S `tax-office-screen:352,378,933,955`, `packages/adjustments/src/dashboard/adjustment-report-screen:582,1184` | First invoice error and More/Show more alerts. Sibling suites check cursor, applied filter, unfinished dates, late replies and appending once. |
| S `menus-screen:590,989,2038,2818,3337`, `menu-list-cells:150,187`, `menu-list-layout:9` | Reuse `#watchListStatuses` for menus containing this menu and `getMenuStatus` for its header. Share status/period waits and failures. Clear recovered errors, preserve reset detail and edits, avoid duplicate preview retry (`menus-screen:10490`). Remove local reset style. |
| `dashboard-app:3520`, W `menu-patch-dialog:1052`, `menu-document-tree:280`, `invoice-customer-dialog:335`, `reader-used-by:57`, `hours-record:196`, S `content-languages-screen:453`, `device-profiles-list:137,284`, `device-profiles-screen:2581` | Empty searches, root, customers, assignments and times. One gaps failure, profile waits and lost-target line beside Cancel. Check `dashboard-app.reader-used-by`, `device-profiles-screen`. |
| S `dashboard-overview-screen:171`, `cloud-services-screen:262,629,703`, `servers-screen:388,857`, `upgrade-settings-dialog:116`, `box-wifi-dialog:134,236`, `payments-screen:2167` | Overview wait, recovery/billing/emergency, handover profile, settings, scan/empty and reader discovery. Distinguish unavailable service, failed read and refused save in `cloud-services-screen`, `servers-screen.handover`, `box-wifi-dialog`. |
| W `daily-report-mail-form:187`, `fresh-sign-in:270`, `theme-logo-print:173`, `equipment-profile-picker:141`, `attendance-export-dialog:377`, `person-edit:684`, `extra-list-form:1043`, S `modifiers-screen:248,258`, W `unit-form:579,599`, `product-editor:1582` | Retry failed settings, profile, locale, export, post-create and usage reads. Check drafts in `equipment-profile-picker.reader`, `person-edit.locale` and one create in `modifiers-screen`. |
| `packages/*/src/dashboard/` · venue-service `calendar-selection:281`, `opening-hours-screen:1367`, `special-day-painter:1832`, `painter-frame:335`, `season-delete-dialog:111`, `opening-hours-year:519` and fiscal-verifactu `fiscal-filing-screen:426`, `conflict-recovery:487` | Dates/painter failures, impact wait/unknown, empty marks, warnings and conflicts. Keep Delete and filing unchanged in `opening-hours-screen.special-day`, `special-day-painter`, `season-delete-dialog`, `fiscal-filing-screen`. |

**Exclusions.** Live PR list, file checks and fetched branch diffs reserve #6723 tips/closing, #6703 Reopen/Pay, #6686 card results/Paid/delivery, #6647 Pay for items (server only), #6496 Finish/refunds/reissue, #6718/#6488 Give back, #6178 part pay, #6685 discard and #6725 booking payments. Leave first setup, Resume, `apps/setup` and shared clock to A2158. Keep PIN, sign-in retry, missing order, gone zone, welcome and stale notices.

**Both PRs.** Get watcher clearance for Split and Menus guard edits. Separate style allowances (S `email-settings-panel`, `recovery-pack-card`, `venue-defaults-panel`, `venue-privacy-panel`, W `hours-record`) from rendered refusals. Record changed checks. Delete finished A1799/A1912 lines from index and details, dropping exhausted entries. Update both catalogues for shared changes. Send English/Spanish phone and wide views in both themes to P. Include `Design rule change: none`. Once reviewed, open and pushed, file the gate request with `section` and P’s current-head report (`lane-p`). Leave CI and landing to the gate, fiscal paths to the owner.

### PR 1 · Till

Land-check:
product: 300-520
tests: 230-420
files:
- apps/till/src/screens/*.ts
- apps/till/src/widgets/*.ts
- apps/till/src/state/till-table-opening.ts
- apps/till/src/till-app*.test.ts
- apps/till/src/i18n/*.ts
- packages/workforce/src/hours-ui/*.ts
- scripts/shared-refusal-lines.test.ts
- scripts/read-state-pieces.test.ts
- docs/backlog.md
- docs/backlog/*.md
- docs/developers/*.md
- docs/superpowers/plans/2026-12-21-h-a2222-shared-states.md

### PR 2 · Dashboard

Land-check:
product: 400-670
tests: 300-500
files:
- apps/dashboard/src/dashboard-app*.ts
- apps/dashboard/src/screens/*.ts
- apps/dashboard/src/widgets/*.ts
- apps/dashboard/src/i18n/*.ts
- packages/adjustments/src/dashboard/*.ts
- packages/venue-service/src/dashboard/*.ts
- packages/fiscal-verifactu/src/dashboard/*.ts
- scripts/shared-refusal-lines.test.ts
- scripts/read-state-pieces.test.ts
- docs/backlog.md
- docs/backlog/*.md
- docs/developers/*.md
