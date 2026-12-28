import type { Transaction } from "@waitron/db";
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
  const existing = new Set(
    (await listServiceZones(tx))
      .filter((zone) => zone.departmentId === departmentId)
      .map((zone) => zone.id),
  );
  for (const { id, ...edit } of rows) {
    if (id !== undefined && !existing.delete(id))
      throw new AppError("service_zone.not_found", { zoneId: id });
    const zoneId =
      id ??
      (await createServiceZone(tx, { departmentId, name: edit.name, orderStart: edit.orderStart }))
        .id;
    await saveZoneSettings(tx, zoneId, edit, phonePaymentAvailable);
  }
  await clearLoneCounterOverrides(tx, departmentId);
}
