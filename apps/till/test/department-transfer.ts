import type { DepartmentTransfer } from "../src/api/department-transfers-api.js";

export const pendingTransfer: DepartmentTransfer = {
  id: "incoming-deli",
  tabId: "tab-deli",
  sourceDepartmentId: "deli",
  destinationDepartmentId: "restaurant",
  senderId: "ana",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending",
  reason: null,
  createdAt: "2026-11-28T11:58:00.000Z",
  resolvedAt: null,
  revision: 0,
};
