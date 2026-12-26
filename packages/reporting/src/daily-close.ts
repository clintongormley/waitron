import type { Transaction } from "@waitron/db";
import { validateBusinessDay, validateCutover, validateTimeZone } from "./business-day.js";
import { computeDepartmentClosedBills } from "./closed-bills.js";
import { computeCashUp } from "./cash-up.js";
import { computeCloseCounts } from "./counts.js";
import { computeVatSummary } from "./vat-summary.js";
import type { DailyClose, DailyCloseInput, DepartmentTakings } from "./types.js";

/**
 * The daily close for a list of boxes — or the whole venue when `input.nodeIds` is omitted (the
 * venue-wide dashboard overview) — over one business day. The sales figures use the opening day
 * for automatic close bills and the issue day for other sales. Voids and cash-up use their event
 * days, but a payment whose bill the close of day then issued counts on the day it was asked for
 * (see `cashMovements`).
 * Department closed-bill totals use the settlement day (for a bill open again, the one it had
 * before), or the opening day for zero-total day-close receipts with no completed refund after
 * issuance. Aggregates scope by box when a list is given.
 */
export async function computeDailyClose(
  tx: Transaction,
  input: DailyCloseInput,
): Promise<DailyClose> {
  validateTimeZone(input.timeZone);
  validateCutover(input.dayCutover);
  validateBusinessDay(input.businessDay);

  // Awaited in turn on the one transaction, never `Promise.all` (docs/developers/conventions-data.md).
  const vat = await computeVatSummary(tx, input);
  const { cash, departmentTakings } = await computeCashUp(tx, input);
  const counts = await computeCloseCounts(tx, input);
  const departmentBills = await computeDepartmentClosedBills(tx, input);
  const departments = new Map<string | null, DepartmentTakings>(
    departmentTakings.map((row) => [row.departmentId, row]),
  );
  for (const department of departmentBills) {
    const row = departments.get(department.departmentId);
    if (row === undefined)
      departments.set(department.departmentId, { ...department, byMethod: [] });
    else row.billsClosed = department.billsClosed;
  }
  const sortedDepartments = [...departments.values()].sort(
    (a, b) =>
      Number((a.departmentId ?? "") > (b.departmentId ?? "")) -
      Number((a.departmentId ?? "") < (b.departmentId ?? "")),
  );

  return {
    nodeId: input.nodeIds?.[0],
    businessDay: input.businessDay,
    timeZone: input.timeZone,
    vat,
    cash,
    counts,
    departmentTakings: sortedDepartments,
  };
}
