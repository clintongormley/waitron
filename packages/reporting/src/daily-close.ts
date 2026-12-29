import type { Transaction } from "@waitron/db";
import { validateBusinessDay, validateCutover, validateTimeZone } from "./business-day.js";
import { computeDepartmentClosedBills } from "./closed-bills.js";
import { computeCashUp } from "./cash-up.js";
import { computeCloseCounts } from "./counts.js";
import { computeOldBoxFigures } from "./old-box-figures.js";
import { computeVatSummary } from "./vat-summary.js";
import type { DailyClose, DailyCloseInput, DepartmentTakings } from "./types.js";

/**
 * The daily close for a list of boxes — or the whole venue when `input.nodeIds` is omitted (the
 * venue-wide dashboard overview) — over one business day. See business-day.ts for how sales and
 * corrections are dated. Voids and cash-up use their event days, except for the payments
 * `cashMovements` names. Department closed-bill totals use the settlement day (for a bill open again,
 * the one it had before), but never a day before the one a day-close receipt counts on; a zero-total
 * day-close receipt with no completed refund after issuance uses the day it counts on. What an old box
 * handed back uses the day it arrived. Aggregates scope by box when a list is given.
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
  const fromOldBox = await computeOldBoxFigures(tx, input);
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
    ...(fromOldBox && { fromOldBox }),
  };
}
