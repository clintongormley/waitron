import { insertInChunks, type Transaction } from "@waitron/db";
import type { PersonTotals, RunTotals } from "./hours-totals-types.js";
import { hasToSettle, monthOf, readHoursHistory } from "./hours-totals.js";
import type { PayPeriodClosure } from "./record-types.js";
import { payrollMonths } from "./schema/index.js";

type SavedRun = Pick<
  RunTotals,
  "employmentIds" | "ending" | "year" | "payroll" | "payrollChanges" | "payrollHolidayDays"
> & {
  omitFromFile?: true;
  balance: number;
  holidays: Pick<RunTotals["holidays"], "left" | "year" | "unknown">;
};

export interface SavedPayroll {
  today: string;
  people: (Omit<PersonTotals, "runs"> & { runs: SavedRun[]; name?: string; tips?: number })[];
  sources: (NonNullable<RunTotals["payrollChanges"]>[number] & { employmentId: string })[];
}

export interface ClosingPayroll {
  month: string;
  rows: Omit<typeof payrollMonths.$inferInsert, "closureId">[];
  sources: SavedPayroll["sources"];
}

export async function preparePayroll(
  tx: Transaction,
  closure: Omit<PayPeriodClosure, "closureHash">,
) {
  const month = monthOf(closure.period.start);
  const closing: ClosingPayroll = { month, rows: [], sources: [] };
  const allowances = new Map<string, Record<string, number>>();
  const history = await readHoursHistory(tx, {
    onClosingParts(parts) {
      for (const { employmentId, from, allowanceMinutes } of parts) {
        const dates = allowances.get(employmentId) ?? {};
        dates[from] = allowanceMinutes ?? 0;
        allowances.set(employmentId, dates);
      }
    },
    month,
    closing,
    now: new Date(closure.closedAt),
    policy: closure.snapshot.paidBreakPolicy ?? null,
    paidYearMonth: month,
  });
  const { today } = history;
  const people = history.totals(month).map(({ runs, ...person }) => ({
    ...person,
    runs: runs
      .filter(
        (run, index) =>
          index === 0 ||
          hasToSettle(run, today) ||
          (run.startsOn < closure.period.end &&
            (run.ending === null || run.ending >= closure.period.start)),
      )
      .map((run, index) => {
        const {
          employmentIds,
          ending,
          year,
          payroll,
          payrollChanges,
          payrollHolidayDays,
          owed,
          holidays,
          paidYear,
        } = run;
        return {
          ...(index > 0 && !hasToSettle(run, today) && { omitFromFile: true as const }),
          employmentIds,
          ending,
          year: { ...year, paid: paidYear },
          payroll,
          payrollChanges,
          payrollHolidayDays,
          balance: owed.totalMinutes,
          holidays: { left: holidays.left, year: holidays.year, unknown: holidays.unknown },
        };
      }),
  }));
  closure.snapshot.payroll = { today, people, sources: closing.sources };
  for (const row of closing.rows) row.allowanceByDate = allowances.get(row.employmentId) ?? {};
  return closing.rows;
}

export async function recordPayrollMonth(
  tx: Transaction,
  closure: PayPeriodClosure,
  rows: ClosingPayroll["rows"] = [],
): Promise<void> {
  await insertInChunks(
    tx,
    payrollMonths,
    rows.map((row) => ({ ...row, closureId: closure.id })),
  );
}
