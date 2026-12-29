import {
  devices,
  deviceNotDeleted,
  deviceProfiles,
  floorZones,
  type Transaction,
} from "@waitron/db";
import { and, eq, isNull } from "drizzle-orm";
import { readDeviceZoneSelection } from "./device-zone-selection.js";
import { activeServiceZones } from "./operations-service-zones.js";

async function orderTills(tx: Transaction) {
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
    .map((room) => {
      const { id, name, tablePayFirst, tableOrdering, orderDeviceIds } = room;
      const choices = tills
        .filter((till) => till.selectedZoneIds.includes(id))
        .map(({ id, name, profile }) => ({ id, name, profile }));
      return {
        id,
        name,
        tablePayFirst,
        mode: tableOrdering,
        phonePayment: room.phonePayment ?? room.departmentPayment,
        devices: choices,
        deviceId: choices.find((till) => orderDeviceIds?.includes(till.id))?.id ?? null,
      };
    });
}
