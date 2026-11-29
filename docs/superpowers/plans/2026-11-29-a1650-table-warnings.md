# Warn when a table needs attention (A1650 2b)

Staff see **Take the order** or **Check the table** and how long the warning has waited on the floor
and in table details. **Snooze 5 min** gives them time to return. Each department sets its timings
on its **Tables** tab. [A1650 design §§5.2–5.3 and §6](../specs/2026-11-28-a1650-table-warnings-design.md)

Build on #4644 for the named Fire warning and rebase after it lands. Slice 3 retires service steps,
their Done action and the timeline. Floor 5b.2 reuses the new warning jobs.

- [ ] **Department timings.** Add `noOrderWarnMinutes` (2, 5, 10, 15, default 5) and `quietWarnMinutes`
  (10, 15, 20, 30, 45, 60, default 20) to `packages/db/src/schema/venue-service/service.ts`. Store Off
  as null. Carry the fields through venue-service's `operations.ts`, `routes.ts`, `configuration-transfer.ts`
  and `dashboard/client.ts`. An omitted option keeps its saved value. Add the two shared selects and
  Courses link in `dashboard/department-settings.ts` and `strings.ts` using the existing draft and Save.
  Use effective order-start policy to show Tables only with an active table zone in that department,
  including the shell and settings search. Pin defaults, Off, bad values and independent saves in
  `routes.test.ts`, export/import in `configuration-transfer.test.ts`, and the form and access paths
  in the department settings, shell and search browser suites.
- [ ] **Warning facts.** Add `no_order_yet` and `quiet_table` with ISO `dueAt` to
  `packages/shared/src/table-signals.ts`. Batch the facts in server `table-warnings.ts` and reuse the
  calculation from `working-order-table-state.ts` and Snooze. Use seating and the family's
  `group.submitted` and `group.joined` events, including held orders, with the existing rule for real bill
  arrivals. In `working-order-serving.ts`, stamp `parties.lastServedAt` when served quantity increases.
  Read the saved bill request time from the service command result so withdrawal preserves it. Use
  received payment times and family bill settlement to reset on part payment and end Quiet at full payment.
  Use the current table's department, including after a move and on linked tables. Hide Quiet while
  any linked table shows No order or a held-course reminder is due. In `table-signals.test.ts`, start
  with the exact deadline, draft versus held order, arrivals and merges, partial serving versus empty
  Serve all, withdrawn request, part versus pending payment, full payment, suppression and a move.
- [ ] **Snooze and till.** Store two party snooze deadlines in `packages/db/src/schema/parties.ts`.
  In `till-table-routes.ts`, POST `/api/tables/:id/warnings/:kind/snooze` with `{ partyId, dueAt }`.
  Check take-orders and zones, then match the current holder and due occurrence in the write transaction.
  Return 204 and refresh on a stale tap too. In `till-api.table-warnings.test.ts`, pin a stale holder or
  deadline, a duplicate tap and return at five minutes. Add the profile-action, zone and session cases.
  Through `api/floor-api.ts` and `till-app.ts`, wire the action. Reuse `state/{table-precedence,floor-look}.ts`
  and `widgets/{signal-chips,step-chip,table-details-sheet}.ts` for the step slot below Bill, amber,
  elapsed minutes and the localized Snooze button. Reuse the floor poll and minute redraw. Hide a quiet
  chip when Fire becomes due locally. Keep `till-floor-screen.ts` within 3,250 lines. Pin rank and time
  in `floor-look.test.ts`, rendering in `till-floor-screen.signals.test.ts`, the tapped tuple in
  `table-details-sheet.actions.test.ts` and POST plus refresh in the till app's service-step suite.
- [ ] **Delivery.** Watch each new behaviour test fail before fixing it and run every changed test file.
  Rebuild core with `pnpm --filter @waitron/server migration-baseline rebuild --set core` and run the
  schema guards in CLAUDE.md §3. Start the PR with **Resets venues**. Update both Table service guides
  and the A1650 backlog. Check Tables, floor and table details at phone and till widths in EN/ES
  and both themes. Send the pictures through Lane P and the Spanish and pictures through the watcher.

Estimate 350–500 product and 250–350 test lines. Count the generated schema and guide edits separately.
