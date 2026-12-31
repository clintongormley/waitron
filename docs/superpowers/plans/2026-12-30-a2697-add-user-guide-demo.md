# A2697 — Contracts and rota rules, step 7: Add user leads to the contract, the staff guide and the demo venue · 30 December 2026

Last of seven plans for [the approved design](../specs/2026-12-30-contracts-and-rota-rules-design.md), "Adding a person" and step 7 of "Order of building". Needs all of [A2696](2026-12-30-a2696-hours-owed.md) (step 6); part 1 needs only A2695. The order, the approval and the rules every plan of the seven follows are in [A2691](2026-12-30-a2691-work-rules.md).

## Reuse search

- `rg -n "createPerson|closeSaved|showInvitation|canManageSchedule" apps/dashboard/src` — `screens/staff-screen.ts` already gets the new person's `id` from the save, shows the invitation's result and knows whether the viewer may manage the rota. `widgets/person-form.ts` stays as A2681 left it.
- A2692's `packages/workforce/src/dashboard/contract-window.ts` — the same window, opened here for the new person. No second one.
- `ls apps/server/src/guide` — five languages: en, es, ca, ca-ES-valencia, gl. `rg -n "staff.md" apps/server/src/guide-content.test.ts` checks them.
- `rg -n "seedStaff|await seed" apps/server/scripts/demo-seed/seed.ts` and `rg -l "roster|time_entries|shifts" apps/server/scripts packages/country-es/src/demo` — the demo has five people with roles, and no contract, rota, leave or clock-in. Only the sales are dated, back from today (`seed-sales.ts`), with a fixed order of made-up numbers. The new seed is dated in the same way.
- `rg -n "class WorkforceBackend" packages/workforce/src` — `clocking.ts` writes clock-ins, rotas and shifts, and publishes. The seed uses it, so the record's chain is a real one, and A2692's and A2693's save functions, never raw rows.
- `rg -n "A586|A587|SP16|A588" docs/backlog.md docs/backlog docs/developers docs/compliance` — every place that names the old entries (part 4).

**Current design.** Approved 30 December 2026. `~/waitron-campaign-shared/mockups/2026-12-30-contracts-and-rota-rules/`, `design.md` and `pictures/`: frame 14 for part 1. The demo's people and figures follow frames 01, 10 and 24. Users itself is A2681's.

**Pieces used.** `contract-window.ts` (A2692), `person-form.ts`, `page-toast.ts`, the unsaved-changes question every form has. No new piece.

## Points this plan settles

1. **Which window opens.** The new person's contract, over Users, as in 14: empty, today as the start, **Not now** in place of Cancel. Its address is the contract's own, so a reload keeps it. Closing it goes back to Users, not to Contracts.
2. **Not now** asks first only when something was typed. It saves nothing. The person stays, as No contract.
3. **When it does not open:** without `schedule.manage`, with the staff module off, or when Add user found somebody inactive with that email and opened their Edit window instead. An invitation that could not be sent does not stop it: its message stays on Users, and shows when the window closes.
4. **The demo also gets hours,** two past months and this one. The design's list for the demo has profiles, contracts, limits and a broken rule, "so that every screen can be looked at", but without clock-ins Totals and the payroll file would be empty.
5. **The demo's figures are aimed at,** not typed: each past month's last shifts are made longer or shorter until the month's difference is the one in part 3. Months have other lengths and public holidays each time the demo is built.

## 1. Add user leads to the contract — light review, visible · 14

`staff-screen.ts`: after `createPerson` answers and the form has closed, open the contract of `result.id`. `staff-screen.ts` has 934 of its 1,000 lines and `dashboard-app.ts` is full: the opening goes in a file of its own, `staff-contract-step.ts`. If the form stays open because somebody typed again during the save, open nothing. The contract window gets `not-now`, which changes only its left button. Saving shows the contract's usual confirmation. Focus goes back to Add user, or to the new person's row when the list has it.

Guide: one sentence under "Names and contact details", every language.

**Tests** — `staff-screen.contract.test.ts`: saved with the right, the window opens for the new person's id with today's date, and its Save sends a contract for that id; Not now sends nothing and the person is in the list; Not now after typing asks; without `schedule.manage` no window and no request to `/management-api/contracts`; with the module off, the same; an email that belongs to somebody inactive opens Edit and no contract; a contract that cannot be saved keeps what was typed and the person exists; two quick presses of Save make one person and one window; a reload keeps the window; Back goes to Users. `.a11y` at 390 and in Spanish.

```text
Land-check:
product: 50-140
tests: 140-320
files:
- docs/superpowers/plans/2026-12-30-a269*.md
- apps/dashboard/src/screens/staff-screen*.ts
- apps/dashboard/src/screens/staff-contract-step*.ts
- apps/dashboard/src/dashboard-app*.ts
- apps/dashboard/src/navigation*.ts
- apps/dashboard/src/i18n/**
- packages/workforce/src/dashboard/contract*.ts
- packages/workforce/src/dashboard/index*.ts
- packages/workforce/src/dashboard/strings.ts
- packages/workforce/src/dashboard/i18n/**
- apps/server/src/guide/*/staff.md
- docs/developers/shared-pieces.md
- DESIGN.md
- scripts/*.json
```

## 2. The staff guide — light review

The steps before this one add a sentence for each control as they land. This part reads the result as one text and adds what no single screen explains. In `staff.md`, five languages, by `~/.claude/docs-writing-style.md`; about 700 words of English in all.

- **Contracts and rule profiles** `{#contracts}`: a venue's first profile, then a contract for each person; a change that starts on a date; what Custom rules are; somebody who already worked here, and which of the four figures to fill in.
- **What a rota warning means** `{#rota-warnings}`: where it stands, whose rule it is, and that you can publish anyway.
- **Hours owed** `{#hours-owed}`:
  - how a month's contract hours are reached, with one example: 40 hours a week in a November with two public holidays is 158 h 6 min;
  - how you give time off: plan fewer hours; nothing has to be marked;
  - what happens in a month that ends short: the hours come off what is owed, and otherwise are to be made up; by when; that they lapse, and that Waitron takes nothing off pay; that the month's end is only foreseen once the rota is published up to it;
  - Pay or time off?, Add to payroll…, and that Waitron pays nobody;
  - holidays left, that days not taken go into the next year by themselves, that they are not simply lost, and that they cannot be paid while somebody still works there;
  - somebody who leaves.
- **Download for payroll** `{#payroll-download}`: what the file has, that its hours are in decimals (12 h 20 min is 12.33), what "so far" means, and that it holds no pay.
- **Close monthly hours** names the payroll download and what still changes after closing.

Contracts keeps its Help link. Link the other three sections from the guide itself (watcher, 31 December 2026, 23:12). The guide does not explain labour law and says that the figures a profile starts with are general ones which an agreement can change.

**Tests** — `guide-content.test.ts`: the four anchors in five languages, the control names as the screens write them in each, and no leftover text about labour rules that do not exist. A native-language read as for other guide changes; pictures of the longest section at 390.

```text
Land-check:
product: 0-60
tests: 10-90
files:
- docs/superpowers/plans/2026-12-30-a2697-add-user-guide-demo.md
- docs/backlog.md
- apps/server/src/guide/*/*.md
- apps/server/src/guide-content.test.ts
- apps/server/src/guide-box-word.test.ts
- packages/workforce/src/dashboard/*.ts
- apps/dashboard/src/**/*help*.ts
- docs/operations/working-time.md
- scripts/*.test.ts
```

## 3. The demo venue — routine

`CountryDemoDataSet` gains optional `work`: profiles as differences from the country's starting figures, and for each person a contract, limits and what their months end at. Spain's is in `packages/country-es/src/demo/work.ts`; a data set without it seeds nothing. `apps/server/scripts/demo-seed/seed-work.ts` runs after the staff, in this order: profiles, contracts with pay, limits, approved leave, rotas, clock-ins.

| Person | Contract | Rules | What there is to see |
| --- | --- | --- | --- |
| Marta | 30 h, part time, €2,100.00 a month × 12 | Floor; prefers not to work on Sundays | a Sunday shift; last closed month 6 h short, to be made up |
| Javier | 40 h, €11.00 an hour | Floor | last closed month +3 h 30 min, "Pay or time off?" |
| Lucía | 30 h, €12.00, €15.00 an extra hour | Floor; extra hours paid, for her only; cannot work on Tuesdays | +4 h on payroll; a Tuesday shift; two days of leave this month |
| Diego | 40 h, €1,650.00 × 14 | Kitchen | +5 h, time off owed; the broken rule: 6 h over the contract next week |
| Sofía | none | — | No contract, on the Rota and in Totals |

Two profiles, Kitchen (extra hours as time off, 25% more at night) and Floor (either), so people see both answers. Names and words come from the demo's language. Rotas: from the first day of the month two before this one to the end of next week, published, except next week, a draft with one unfilled place. Clock-ins: from that same first day to yesterday, within a few minutes of the rota, with the breaks. No clock-in of today and none in the future. The seed closes nothing: the box's own closing job does it at the first start, and a month whose closing day has not come stays open.

The clock entries, sales, tips and alerts of the demo meet here for the first time: tips begin to follow the hours, and Overview may ask about missing times. Look at Overview, Approvals, Hours, Rota, Sales & takings and the till's start screen, and leave no question or alert that the table does not mean.

**Tests** — `seed-work.test.ts` on three frozen days (3 January, 15 March, 30 December 2027): two profiles, four contracts, two limits; the seeded venue read through `readHoursTotals` gives, for the last month before this one once it is closed, +3 h 30, −6 h, +5 h and 4 h paid; the Rota's own check finds the three things in the table and nothing else about next week; no clock entry in the future; the record's chain verifies; the same day seeds the same. `seed-sales.golden.test.ts` and `seed.regional.test.ts` unchanged, but for tips if they follow hours, said in the PR. English, Spanish, Catalan, Valencian and Galician data sets. A country without `work`: no contract and no error. The seed takes at most 15 s more. The Madrid baseline fixtures as their own instructions say.

```text
Land-check:
product: 220-460
tests: 220-480
files:
- packages/country/src/*.ts
- packages/country-es/src/demo/**
- packages/country-es/test-fixtures/demo/**
- apps/server/scripts/demo-seed/**
- packages/provisioning/src/*.ts
- packages/db/src/english-only*.ts
- docs/developers/workflow-guide.md
- scripts/*.ts
- scripts/*.json
```

## 4. The backlog and the pointers — documentation only

- `docs/backlog.md`: delete A2691 to A2697, A586, A587 and "Wages / labour cost (SP16)". A588 (the planner) loses "After A587" and says what is ready for it, from the design's "Left ready for the planner".
- `docs/backlog/workforce.md`: delete the sections A586, A587 and SP16. Move the owner's decisions that still hold (warn and never refuse; a preference warns as one) to "Decisions and deliberate limits", with the approval of 30 December. In A1406-2's entry, "Annual limits … remain with A586" becomes the new entry below.
- **What stays open,** in one entry, "Contracts and hours: what was left out": no warning about an agreement's most hours in a year or the law's 80 paid extra hours; the ceiling of social security; an employer's percentage that changes by date.
- **Stays where it is:** the labour adviser's answers (question L9 of `docs/compliance/asesor-laboral-questions.md`), before the first venue goes live; the import format of a payroll program, for the gestoría; the rule for changing the pay period after a closing; the inspector's access and the review of the export.
- Repoint what named A586 or SP16: `docs/backlog/architecture.md` (`convenio_config` went in A2691), `docs/backlog.md`'s line about the two conditional removals, `docs/developers/public-holidays.md`, and `docs/compliance/research/2026-11-06-adviser-labour.md` with a dated note, not a rewrite.
- `docs/compliance/action-plan.md`: the adviser's question before go-live, if it is not there.

Check that no link to a deleted heading is left: `rg -n "a586-|a587-|wages--labour-cost" docs`.

```text
Land-check:
product: 0-0
tests: 0-0
files:
- docs/**
```

## Review Focus

- **A person saved, and the second window fails or is closed:** nothing is lost, and nobody is added twice (part 1).
- **Somebody who may add people but not manage the rota:** no window, and no request they are not allowed to make (part 1).
- **The demo built in the first days of a month,** or in January, when last month is still open (part 3's 3 January).
- **A demo that asks questions nobody meant:** missing times, open shifts, alerts (part 3's look at the screens).
- **The guide's names for a control** differing from the screen in one of five languages (part 2).
