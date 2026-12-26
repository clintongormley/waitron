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
import { effectiveOrderStart } from "./zone-order-start.js";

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

export async function tableOrderingAreas(tx: Transaction) {
  const tills = await orderTills(tx);
  return (await activeServiceZones(tx))
    .filter((row) => effectiveOrderStart(row.zoneOrderStart, row.departmentOrderStart) === "table")
    .map(({ id, name, tablePayFirst, tableOrdering, orderDeviceId }) => {
      const choices = tills
        .filter((till) => till.selectedZoneIds.includes(id))
        .map(({ id, name, profile }) => ({ id, name, profile }));
      return {
        id,
        name,
        tablePayFirst,
        mode: tableOrdering,
        devices: choices,
        deviceId: choices.some((till) => till.id === orderDeviceId) ? orderDeviceId : null,
      };
    });
}

export async function saveTableOrdering(
  tx: Transaction,
  zoneId: string,
  mode: unknown,
  deviceId: unknown,
) {
  if (
    (mode !== "off" && mode !== "once_seated" && mode !== "on_their_own") ||
    (await resolveZoneContext(tx, zoneId)).serviceMode !== "table_tab"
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
    .set({ tableOrdering: mode, orderDeviceId: deviceId })
    .where(
      and(
        eq(floorZones.id, zoneId),
        mode === "off" ? undefined : eq(floorZones.tablePayFirst, false),
      ),
    )
    .returning({ id: floorZones.id });
  if (!saved) throw new AppError("management.request_invalid", { field: "mode" });
}
