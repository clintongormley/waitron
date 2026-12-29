import { eq } from "drizzle-orm";
import { departments, floorZones, type Transaction } from "@waitron/db";
import type { ModuleRouteContext } from "@waitron/module";
import { AppError } from "@waitron/shared";
import {
  checkTableOrdering,
  createServiceZone,
  listServiceZones,
  saveZoneSettings,
  type ZoneEditInput,
} from "./operations.js";
import { tableOrderingAreas } from "./operations-table-ordering.js";
import { clearLoneCounterOverrides } from "./operations-service-zones.js";

export async function saveDepartmentZones(
  tx: Transaction,
  departmentId: string,
  rows: (ZoneEditInput & { id?: string; orderStart: NonNullable<ZoneEditInput["orderStart"]> })[],
  enabling: boolean,
  paymentChanged: boolean,
  phonePaymentAvailable: ModuleRouteContext["phonePaymentAvailable"],
  addedDepartmentTills: string[] | undefined,
) {
  if (!rows.length && !enabling && !paymentChanged && !addedDepartmentTills?.length) return;
  const overrides = new Map<string, { zoneIndex: number; ids: string[] }>();
  const existing = new Map(
    (await listServiceZones(tx, { withPhone: true }))
      .filter((zone) => zone.departmentId === departmentId)
      .map((zone) => [zone.id, zone]),
  );
  // Release names inside the transaction so two zones can exchange them in one Save.
  if (rows.length > 1) {
    for (const { id, name } of rows) {
      if (id && existing.has(id) && existing.get(id)?.name !== name)
        await tx.update(floorZones).set({ name: crypto.randomUUID() }).where(eq(floorZones.id, id));
    }
  }
  for (const [zoneIndex, { id, ...edit }] of rows.entries()) {
    try {
      const previous = id === undefined ? undefined : existing.get(id)?.orderDeviceIds;
      if (id !== undefined && !existing.delete(id))
        throw new AppError("service_zone.not_found", { zoneId: id });
      const zoneId =
        id ??
        (
          await createServiceZone(tx, {
            departmentId,
            name: edit.name,
            orderStart: edit.orderStart,
          })
        ).id;
      await saveZoneSettings(tx, zoneId, edit, phonePaymentAvailable, { enabling, paymentChanged });
      const ids =
        edit.orderStart === "table"
          ? edit.orderDeviceIds
          : edit.orderDeviceIds?.filter((device) => !previous?.includes(device));
      if (ids?.length) overrides.set(zoneId, { zoneIndex, ids });
    } catch (error) {
      refuseZoneRow(error, zoneIndex);
    }
  }
  if (addedDepartmentTills?.length || overrides.size) {
    const rooms = await tableOrderingAreas(tx, departmentId);
    const eligible = new Set(rooms.flatMap((room) => room.devices.map((device) => device.id)));
    if (addedDepartmentTills?.some((id) => !eligible.has(id)))
      throw new AppError("management.request_invalid", { field: "orderDeviceIds" });
    for (const [zoneId, { zoneIndex, ids }] of overrides) {
      const room = rooms.find((room) => room.id === zoneId);
      if (ids.some((id) => !room?.devices.some((device) => device.id === id)))
        refuseZoneRow(
          new AppError("management.request_invalid", { field: "orderDeviceIds" }),
          zoneIndex,
        );
    }
  }
  if (enabling || paymentChanged)
    for (const id of existing.keys())
      await checkTableOrdering(tx, id, phonePaymentAvailable, enabling);
  if (rows.length) await clearLoneCounterOverrides(tx, departmentId);
}

export function refuseZoneRow(error: unknown, zoneIndex: number): never {
  if (!(error instanceof AppError)) throw error;
  const params = { ...error.params, zoneIndex };
  throw new AppError(error.code, params, { reason: error.reason });
}

export async function departmentSettingsModel(tx: Transaction) {
  const rows = await tx
    .select({
      id: departments.id,
      noOrderWarnMinutes: departments.noOrderWarnMinutes,
      quietWarnMinutes: departments.quietWarnMinutes,
      orderDeviceIds: departments.orderDeviceIds,
      phoneOrders: departments.phoneOrders,
      phonePayment: departments.phonePayment,
      approveEveryOrder: departments.approveEveryOrder,
      approvalDishes: departments.approvalDishes,
      approvalCents: departments.approvalCents,
    })
    .from(departments)
    .where(eq(departments.active, true));
  const zones = await listServiceZones(tx, { withActiveFlag: true, withPhone: true });
  const eligible = new Map<string, Set<string>>();
  if (
    rows.some((row) => row.orderDeviceIds?.length) ||
    zones.some((zone) => zone.orderDeviceIds?.length)
  ) {
    const rooms = await tableOrderingAreas(tx);
    for (const zone of zones) {
      const choices = rooms.find((room) => room.id === zone.id)?.devices ?? [];
      const ids = new Set(choices.map((device) => device.id));
      if (zone.orderDeviceIds)
        zone.orderDeviceIds = zone.orderDeviceIds.filter((id) => ids.has(id));
      const department = eligible.get(zone.departmentId) ?? new Set<string>();
      for (const id of ids) department.add(id);
      eligible.set(zone.departmentId, department);
    }
  }
  return {
    zones,
    warningMinutesByDepartment: Object.fromEntries(
      rows.map(({ id, noOrderWarnMinutes, quietWarnMinutes }) => [
        id,
        { noOrderWarnMinutes, quietWarnMinutes },
      ]),
    ),
    phoneByDepartment: Object.fromEntries(
      rows.map(
        ({
          id,
          orderDeviceIds,
          phoneOrders,
          phonePayment,
          approveEveryOrder,
          approvalDishes,
          approvalCents,
        }) => [
          id,
          {
            orderDeviceIds: orderDeviceIds?.filter((device) => eligible.get(id)?.has(device)) ?? [],
            phoneOrders,
            phonePayment,
            approveEveryOrder,
            approvalDishes,
            approvalCents,
          },
        ],
      ),
    ),
  };
}

function deviceIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.every((id) => typeof id === "string") ||
    new Set(value).size !== value.length
  )
    throw new AppError("management.request_invalid", { field: "orderDeviceIds" });
  return value;
}

export function zonePhoneSettings(row: Record<string, unknown>) {
  const { approveEveryOrder, tableOrdering, phonePayment } = row;
  if (phonePayment != null && typeof phonePayment !== "boolean")
    throw new AppError("management.request_invalid", { field: "phonePayment" });
  if (approveEveryOrder != null && typeof approveEveryOrder !== "boolean")
    throw new AppError("management.request_invalid", { field: "approveEveryOrder" });
  if (
    (tableOrdering === "on" && row.orderStart === "counter") ||
    (tableOrdering != null && tableOrdering !== "on" && tableOrdering !== "off")
  )
    throw new AppError("management.request_invalid", { field: "tableOrdering" });
  return {
    orderDeviceIds: row.orderDeviceIds === null ? null : deviceIds(row.orderDeviceIds),
    approveEveryOrder,
    tableOrdering,
    phonePayment,
  } as const;
}

export function phoneSettings(body: Record<string, unknown>) {
  const { approveEveryOrder, phoneOrders, phonePayment } = body;
  if (phonePayment !== undefined && typeof phonePayment !== "boolean")
    throw new AppError("management.request_invalid", { field: "phonePayment" });
  if (phoneOrders !== undefined && typeof phoneOrders !== "boolean")
    throw new AppError("management.request_invalid", { field: "phoneOrders" });
  if (approveEveryOrder !== undefined && typeof approveEveryOrder !== "boolean")
    throw new AppError("management.request_invalid", { field: "approveEveryOrder" });
  const limits: { approvalDishes?: number; approvalCents?: number } = {};
  for (const field of ["approvalDishes", "approvalCents"] as const) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
      throw new AppError("management.request_invalid", { field });
    limits[field] = value;
  }
  return {
    ...limits,
    orderDeviceIds: deviceIds(body.orderDeviceIds),
    ...(phonePayment === undefined ? {} : { phonePayment }),
    ...(phoneOrders === undefined ? {} : { phoneOrders }),
    ...(approveEveryOrder === undefined ? {} : { approveEveryOrder }),
  };
}
