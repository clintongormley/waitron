import { insertInChunks, type Transaction } from "@waitron/db";
import type { PersonTotals, RunTotals } from "./hours-totals-types.js";
import { hasToSettle, monthOf, readHoursHistory } from "./hours-totals.js";
import type { PayPeriodClosure } from "./record-types.js";
import { payrollMonths } from "./schema/index.js";

type SavedRun = Pick<
  RunTotals,
  "employmentIds" | "ending" | "year" | "payroll" | "payrollChanges" | "payrollHolidayDays"
> & {
  balance: number;
  left: number | null;
};

export interface SavedPayroll {
  today: string;
  people: (Omit<PersonTotals, "runs"> & { runs: SavedRun[]; name?: string; tips?: number })[];
  sources: { employmentId: string; month: string; minutes: number }[];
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
  const history = await readHoursHistory(tx, {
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
      .map(
        ({
          employmentIds,
          ending,
          year,
          payroll,
          payrollChanges,
          payrollHolidayDays,
          owed,
          holidays,
          paidYear,
        }) => ({
          employmentIds,
          ending,
          year: { ...year, paid: paidYear },
          payroll,
          payrollChanges,
          payrollHolidayDays,
          balance: owed.totalMinutes,
          left: holidays.unknown === null ? holidays.left : null,
        }),
      ),
  }));
  closure.snapshot.payroll = { today, people, sources: closing.sources };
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
