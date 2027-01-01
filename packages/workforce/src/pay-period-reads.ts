import { and, asc, desc, gt, inArray, lt, lte, sql } from "drizzle-orm";
import type { Database, Transaction } from "@waitron/db";
import type { Period } from "./projection.js";
import type { PayPeriodClosure } from "./record-types.js";
import type { PaidBreakPolicy } from "./ruleset.js";
import { payPeriodClosures } from "./schema/pay-period-closures.js";

export async function readClosures(
  tx: Database | Transaction,
  input: { period: Period } | { endingBy: string },
): Promise<PayPeriodClosure[]> {
  const rows = await tx
    .select()
    .from(payPeriodClosures)
    .where(
      "period" in input
        ? and(
            lt(payPeriodClosures.periodStart, input.period.end),
            gt(payPeriodClosures.periodEnd, input.period.start),
          )
        : lte(payPeriodClosures.periodEnd, input.endingBy),
    );
  return rows.map(({ periodStart, periodEnd, ...row }) => ({
    ...row,
    period: { start: periodStart, end: periodEnd },
  }));
}

/** Without the snapshots, which hold every clock entry of their month. */
export async function readClosureDates(tx: Transaction) {
  return tx
    .select({
      id: payPeriodClosures.id,
      start: payPeriodClosures.periodStart,
      end: payPeriodClosures.periodEnd,
      closedAt: payPeriodClosures.closedAt,
    })
    .from(payPeriodClosures)
    .orderBy(asc(payPeriodClosures.closedAt), asc(payPeriodClosures.id));
}

export async function readSavedPayroll(tx: Transaction, from: string, to: string) {
  const rows = await tx
    .select({
      start: payPeriodClosures.periodStart,
      payroll: sql<string | null>`json_extract(${payPeriodClosures.snapshot}, '$.payroll')`,
    })
    .from(payPeriodClosures)
    .where(and(gt(payPeriodClosures.periodEnd, from), lte(payPeriodClosures.periodStart, to)));
  return new Map(
    rows.flatMap(({ start, payroll }) =>
      payroll === null
        ? []
        : [
            [
              start.slice(0, 7),
              JSON.parse(payroll) as NonNullable<PayPeriodClosure["snapshot"]["payroll"]>,
            ] as const,
          ],
    ),
  );
}

export async function readPayrollSources(tx: Transaction) {
  const rows = await tx
    .select({
      sources: sql<string | null>`json_extract(${payPeriodClosures.snapshot}, '$.payroll.sources')`,
    })
    .from(payPeriodClosures);
  return rows.flatMap(({ sources }) =>
    sources === null
      ? []
      : (JSON.parse(sources) as NonNullable<PayPeriodClosure["snapshot"]["payroll"]>["sources"]),
  );
}

export async function readClosurePolicies(tx: Transaction, closureIds: string[]) {
  const rows = await tx
    .select({
      id: payPeriodClosures.id,
      start: payPeriodClosures.periodStart,
      end: payPeriodClosures.periodEnd,
      policy: sql<string | null>`json_extract(${payPeriodClosures.snapshot}, '$.paidBreakPolicy')`,
    })
    .from(payPeriodClosures)
    .where(inArray(payPeriodClosures.id, closureIds));
  return rows.map(({ id, start, end, policy }) => ({
    id,
    period: { start, end },
    snapshot: policy === null ? {} : { paidBreakPolicy: JSON.parse(policy) as PaidBreakPolicy },
  }));
}

export async function readClosedPeriodContaining(
  tx: Transaction,
  date: string,
): Promise<Period | null> {
  const [period] = await tx
    .select({ start: payPeriodClosures.periodStart, end: payPeriodClosures.periodEnd })
    .from(payPeriodClosures)
    .where(and(lte(payPeriodClosures.periodStart, date), gt(payPeriodClosures.periodEnd, date)))
    .limit(1);
  return period ?? null;
}

export async function readLatestPayrollEnd(tx: Transaction): Promise<string | null> {
  const [last] = await tx
    .select({ end: payPeriodClosures.periodEnd })
    .from(payPeriodClosures)
    .orderBy(desc(payPeriodClosures.periodEnd))
    .limit(1);
  return last?.end ?? null;
}
