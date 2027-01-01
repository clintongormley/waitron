import { insertInChunks, type Transaction } from "@waitron/db";
import { businessDayAt } from "@waitron/shared";
import { payrollMonth } from "./hours-owed.js";
import {
  closedMonths,
  givenMonth,
  hasToSettle,
  monthOf,
  periodOf,
  readHoursTotals,
} from "./hours-totals.js";
import { readClosureDates } from "./pay-period-reads.js";
import type { PayPeriodClosure } from "./record-types.js";
import { employments, payrollMonths } from "./schema/index.js";

/**
 * Keeps what the closing of a calendar month gives payroll: `closePayPeriod`'s `afterClose`. A
 * contract has a row for each month it has a day in, or hours to pay or change. A run that is over and
 * has no such row has one on its last contract while anything is on payroll or left to settle.
 */
export async function recordPayrollMonth(
  tx: Transaction,
  closure: PayPeriodClosure,
): Promise<void> {
  const month = monthOf(closure.period.start);
  const closed = closedMonths(await readClosureDates(tx));
  if (closed.get(month)?.id !== closure.id) return;
  const isClosed = (other: string) => closed.has(other);

  const contracts = await tx.select().from(employments);
  const { start, end } = periodOf(month);
  const inMonth = new Set(
    contracts
      .filter(({ startDate, endDate }) => startDate < end && (endDate ?? start) >= start)
      .map(({ id }) => id),
  );
  const rowsBefore = await tx.select().from(payrollMonths);
  const now = new Date(closure.closedAt);
  const today = businessDayAt(closure.clock, now);
  const allowances = new Map<string, Record<string, number>>();
  const people = await readHoursTotals(tx, {
    onClosingParts(parts) {
      for (const { employmentId, from, allowanceMinutes } of parts) {
        const dates = allowances.get(employmentId) ?? {};
        dates[from] = allowanceMinutes ?? 0;
        allowances.set(employmentId, dates);
      }
    },
    month,
    personIds: [...new Set(contracts.map(({ personId }) => personId))],
    now,
    policy: closure.snapshot.paidBreakPolicy ?? null,
  });

  const rows: (typeof payrollMonths.$inferInsert)[] = [];
  for (const run of people.flatMap(({ runs }) => runs)) {
    const rowsOfRun: typeof rows = [];
    for (const employmentId of run.employmentIds) {
      const isOwn = (row: { employmentId: string }) => row.employmentId === employmentId;
      const paid = run.owed.paid.filter(isOwn);
      const given = rowsBefore.filter(isOwn).map(givenMonth);
      const { extra, changes } = payrollMonth({ month, isClosed, paid, given });
      const minutes = {
        extraPartTimeMinutes: extra.partTimeMinutes,
        extraFullTimeMinutes: extra.fullTimeMinutes,
        changesPartTimeMinutes: changes.partTimeMinutes,
        changesFullTimeMinutes: changes.fullTimeMinutes,
      };
      const isNeeded =
        inMonth.has(employmentId) || Object.values(minutes).some((figure) => figure !== 0);
      const isLast = employmentId === run.employmentIds.at(-1);
      if (isNeeded || (isLast && rowsOfRun.length === 0 && hasToSettle(run, today)))
        rowsOfRun.push({
          employmentId,
          month: start,
          closureId: closure.id,
          allowanceByDate: allowances.get(employmentId) ?? {},
          ...minutes,
        });
    }
    rows.push(...rowsOfRun);
  }
  await insertInChunks(tx, payrollMonths, rows);
}
