# Warn when a table needs attention (A1650 2b)

Staff see **Take the order** or **Check the table** on the floor and in table details, with elapsed
minutes and **Snooze 5 min**. Each department sets its timings independently on **Tables**.
[A1650 design §§5.2–5.3 and §6](../specs/2026-11-28-a1650-table-warnings-design.md)

Build on #4644 for the Fire warning and rebase after it lands. Floor 5b.2 reuses the new warning jobs.

- [ ] **Timings.** Add nullable `noOrderWarnMinutes` (2, 5, 10, 15, default 5) and `quietWarnMinutes`
  (10, 15, 20, 30, 45, 60, default 20) in `packages/db/src/schema/venue-service/service.ts`. Null
  means Off. Carry both through venue-service's `operations.ts`, `routes.ts`, `configuration-transfer.ts`
  and `dashboard/client.ts`. An omitted patch field keeps its value. Reuse the existing draft,
  shared selects and Save in `dashboard/department-settings.ts` and `strings.ts`. Place the warning
  group with its Courses link above Needs clearing. The timeline and Tables-tab visibility change
  belong to slice 3. Pin independent edits, Off and bad values in `routes.test.ts`, export/import in
  `configuration-transfer.test.ts` and edit/save/reload in `dashboard/department-settings.test.ts`.
- [ ] **Signals.** Add `no_order_yet` and `quiet_table` with ISO `dueAt` in shared `table-signals.ts`.
  In server `table-warnings.ts`, batch the facts once per party for `working-order-table-state.ts` and
  Snooze. Linked tables share a zone. A move uses the new department's timings. Use seating and the
  family's placed order events, including held orders and the existing bill-arrival rule. A till
  draft leaves the clock alone. Keep one party stamp in `schema/parties.ts` for actual serving
  increases and first bill requests, written in `working-order-serving.ts` and `bill-request.ts`.
  Take its latest value across the family. Read only received payments, including a received advance.
  On actual final settlement of a real bill family, stamp the surviving party so Quiet stays off
  while it stays seated. Use the two settlement callers of `clearBillRequestIfPaid` for that check,
  excluding unpaid departure and empty bills. Confirm the rule for merges with the watcher.
  `table-signals.test.ts` owns the deadline, merge and move, drafts versus placed orders, partial serving
  and payment, withdrawn requests and full settlement even if another bill opens.
- [ ] **Snooze and rank.** Publish only due warnings. Keep Quiet below displayed No order and Fire.
  Confirm with the watcher what Quiet does while a higher warning is snoozed. Store two snooze
  deadlines on the party. POST `/api/tables/:id/warnings/:kind/snooze` with `{ partyId, dueAt }` in
  `till-table-routes.ts`. Check take-orders and zones, then match the current holder and occurrence
  inside the write transaction. Return 204 and refresh even for a stale tap. Use the later of the
  natural deadline and the snooze deadline, five minutes after the server accepts the tap per D13
  and §5.3. `till-api.table-warnings.test.ts` owns stale and duplicate taps, the five-minute boundary
  and access inventory cases in `till-api.profile-{actions,zones}.test.ts` and the session-person sweep.
- [ ] **Till.** Reuse the floor poll, minute redraw, step rank below Bill and chip layout in
  `state/{table-precedence,floor-look}.ts` and `widgets/{signal-chips,step-chip,table-details-sheet}.ts`.
  The amber warning takes the slot while visible. Keep legacy steps available until slice 3 and
  show one chip in the slot. Count from effective due time, like Fire. Hide Quiet if Fire becomes
  due between reads. Move step-card rendering to `widgets/step-chip.ts` to keep
  `till-floor-screen.ts` under 3,250 lines. Wire Snooze through `api/floor-api.ts` and `till-app.ts`.
  Pin rank and time in `floor-look.test.ts`, the chip in `till-floor-screen.signals.test.ts`, and
  the tapped tuple and refresh in `table-details-sheet.actions.test.ts` and `till-app-service-steps.test.ts`.
- [ ] **Delivery.** Run each new test red and green, then all changed test files. Rebuild the core
  starting migration and run the schema guards in CLAUDE.md §3. Start the PR with **Resets venues**.
  Update both Table service guides and the A1650 backlog. Check Tables, floor and table details
  at phone and till widths, in EN/ES and both themes. Send captures through Lane P and the watcher.

Estimate 380–540 product and 330–460 test lines. Count generated schema and guide edits separately.
