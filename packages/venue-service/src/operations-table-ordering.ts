import {
  devices,
  deviceNotDeleted,
  deviceProfiles,
  floorZones,
  type Transaction,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { and, eq, isNull } from "drizzle-orm";
import { resolveZoneContext } from "./operations.js";
import { readDeviceZoneSelection } from "./device-zone-selection.js";
import { activeServiceZones } from "./operations-service-zones.js";

async function orderTills(tx: Transaction, deviceId?: string) {
  const rows = await tx
    .select({
      id: devices.id,
      name: devices.label,
      profile: deviceProfiles.name,
      capabilities: deviceProfiles.capabilities,
    })
    .from(devices)
    .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
    .where(
      and(
        deviceId === undefined ? undefined : eq(devices.id, deviceId),
        eq(devices.active, true),
        deviceNotDeleted(),
        isNull(deviceProfiles.retiredAt),
        eq(deviceProfiles.formFactor, "pos"),
      ),
    )
    .orderBy(devices.label, devices.id);
  const tills = [];
  for (const { id, name, profile, capabilities } of rows) {
    if (!(capabilities as string[]).includes("take-orders")) continue;
    const { selectedZoneIds } = await readDeviceZoneSelection(tx, id);
    tills.push({ id, name, profile, selectedZoneIds });
  }
  return tills;
}

export async function tableOrderingAreas(tx: Transaction, departmentId?: string) {
  const tills = await orderTills(tx);
  return (
    await activeServiceZones(
      tx,
      departmentId ? eq(floorZones.departmentId, departmentId) : undefined,
    )
  )
    .filter((row) => row.zoneOrderStart === "table")
    .map(({ id, name, tablePayFirst, tableOrdering, orderDeviceIds }) => {
      const choices = tills
        .filter((till) => till.selectedZoneIds.includes(id))
        .map(({ id, name, profile }) => ({ id, name, profile }));
      return {
        id,
        name,
        tablePayFirst,
        mode: tableOrdering,
        devices: choices,
        deviceId: choices.find((till) => orderDeviceIds?.includes(till.id))?.id ?? null,
      };
    });
}

export async function saveTableOrdering(
  tx: Transaction,
  zoneId: string,
  mode: unknown,
  deviceId: unknown,
  phonePaymentAvailable?: (tx: Transaction) => Promise<boolean>,
) {
  if (mode !== "off" && mode !== "on")
    throw new AppError("management.request_invalid", { field: "mode" });
  const zone = await resolveZoneContext(tx, zoneId);
  const [room] = await activeServiceZones(tx, eq(floorZones.id, zoneId));
  if (
    zone.serviceMode !== "table_tab" ||
    (mode === "on" &&
      zone.tablePayFirst &&
      (!(room!.phonePayment ?? room!.departmentPayment) || !(await phonePaymentAvailable?.(tx))))
  )
    throw new AppError("management.request_invalid", { field: "mode" });
  if (
    deviceId !== undefined &&
    deviceId !== null &&
    (typeof deviceId !== "string" ||
      !(await orderTills(tx, deviceId)).some((till) => till.selectedZoneIds.includes(zoneId)))
  )
    throw new AppError("management.request_invalid", { field: "deviceId" });
  const [saved] = await tx
    .update(floorZones)
    .set({
      tableOrdering: mode,
      orderDeviceIds: deviceId === undefined ? undefined : deviceId === null ? [] : [deviceId],
    })
    .where(and(eq(floorZones.id, zoneId), eq(floorZones.orderStart, "table")))
    .returning({ id: floorZones.id });
  if (!saved) throw new AppError("management.request_invalid", { field: "mode" });
}
