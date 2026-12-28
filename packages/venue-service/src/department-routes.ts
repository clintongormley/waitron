import { eq } from "drizzle-orm";
import { floorZones, type Transaction } from "@waitron/db";
import type { ModuleRouteContext } from "@waitron/module";
import { AppError } from "@waitron/shared";
import {
  createServiceZone,
  listServiceZones,
  saveZoneSettings,
  type ZoneEditInput,
} from "./operations.js";
import { clearLoneCounterOverrides } from "./operations-service-zones.js";

export async function saveDepartmentZones(
  tx: Transaction,
  departmentId: string,
  rows: (ZoneEditInput & { id?: string; orderStart: NonNullable<ZoneEditInput["orderStart"]> })[],
  phonePaymentAvailable: ModuleRouteContext["phonePaymentAvailable"],
) {
  const existing = new Map(
    (await listServiceZones(tx))
      .filter((zone) => zone.departmentId === departmentId)
      .map((zone) => [zone.id, zone.name]),
  );
  // Release names inside the transaction so two zones can exchange them in one Save.
  if (rows.length > 1) {
    for (const { id, name } of rows) {
      if (id && existing.has(id) && existing.get(id) !== name)
        await tx.update(floorZones).set({ name: crypto.randomUUID() }).where(eq(floorZones.id, id));
    }
  }
  for (const [zoneIndex, { id, ...edit }] of rows.entries()) {
    try {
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
      await saveZoneSettings(tx, zoneId, edit, phonePaymentAvailable);
    } catch (error) {
      refuseZoneRow(error, zoneIndex);
    }
  }
  await clearLoneCounterOverrides(tx, departmentId);
}

export function refuseZoneRow(error: unknown, zoneIndex: number): never {
  if (!(error instanceof AppError)) throw error;
  const params = { ...error.params, zoneIndex };
  throw new AppError(error.code, params, { reason: error.reason });
}
