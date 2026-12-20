import { departmentTransferRequests, workingOrders } from "@waitron/db";
import { jsonFile, type ModulePersonalData } from "@waitron/module";
import { asc, eq, or } from "drizzle-orm";

const FILE = "department-transfers.json";

export const VENUE_SERVICE_PERSONAL_DATA: ModulePersonalData = {
  files: [FILE],
  async prepare(tx, { personId }) {
    const transfers = await tx
      .select({
        order: workingOrders.orderNumber,
        sourceDepartmentId: departmentTransferRequests.sourceDepartmentId,
        destinationDepartmentId: departmentTransferRequests.destinationDepartmentId,
        status: departmentTransferRequests.status,
        senderId: departmentTransferRequests.senderId,
        resolvedBy: departmentTransferRequests.resolvedBy,
        createdAt: departmentTransferRequests.createdAt,
        resolvedAt: departmentTransferRequests.resolvedAt,
      })
      .from(departmentTransferRequests)
      .innerJoin(workingOrders, eq(workingOrders.id, departmentTransferRequests.tabId))
      .where(
        or(
          eq(departmentTransferRequests.senderId, personId),
          eq(departmentTransferRequests.resolvedBy, personId),
        ),
      )
      .orderBy(asc(departmentTransferRequests.createdAt), asc(departmentTransferRequests.id));

    const rows = transfers.map(({ senderId, resolvedBy, createdAt, resolvedAt, ...transfer }) => ({
      ...transfer,
      ...(senderId === personId ? { createdAt } : {}),
      ...(resolvedBy === personId ? { resolvedAt } : {}),
    }));
    return async () => (rows.length === 0 ? [] : [jsonFile(FILE, rows)]);
  },
};
