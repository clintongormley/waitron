import {
  collectionSchedule,
  workingOrders,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { collectionDepartments } from "@waitron/venue-service";
import { and, eq, inArray } from "drizzle-orm";

export async function collectionCounterNames(tx: Transaction, ids: readonly string[]) {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const rows = await tx
    .select({
      id: workingOrders.id,
      department: workingOrders.departmentId,
      saved: workingOrderLines.departmentName,
    })
    .from(collectionSchedule)
    .innerJoin(workingOrders, eq(workingOrders.id, collectionSchedule.orderId))
    .leftJoin(
      workingOrderLines,
      and(
        eq(workingOrderLines.workingOrderId, workingOrders.id),
        eq(workingOrderLines.offerDepartmentId, workingOrders.departmentId),
      ),
    )
    .where(inArray(collectionSchedule.orderId, [...ids]))
    .orderBy(workingOrderLines.lineNo);
  if (!rows.length) return names;
  const counters = await collectionDepartments(tx);
  for (const { id, department, saved } of rows) {
    if (!department || names.has(id)) continue;
    // A counter can stop taking orders while the kitchen still owes one there.
    if (!counters.some((counter) => counter.departmentId !== department)) continue;
    const name =
      saved ?? counters.find((counter) => counter.departmentId === department)?.departmentName;
    if (name) names.set(id, name);
  }
  return names;
}
