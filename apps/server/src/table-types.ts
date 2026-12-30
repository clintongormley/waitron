import { and, asc, count, eq } from "drizzle-orm";
import { departments, floorPlanTables, tableTypes, type Transaction } from "@waitron/db";
import { AppError, int4InRange } from "@waitron/shared";
import { assertDepartment } from "@waitron/venue-service";
import { bumpLayoutRevisions } from "./floor-plan.js";

export async function listTableTypes(tx: Transaction, departmentId: string) {
  await assertDepartment(tx, departmentId);
  return tx
    .select({
      id: tableTypes.id,
      name: tableTypes.name,
      seats: tableTypes.seats,
      lostPerSide: tableTypes.lostPerSide,
      tables: count(floorPlanTables.id),
    })
    .from(tableTypes)
    .leftJoin(floorPlanTables, eq(floorPlanTables.typeId, tableTypes.id))
    .where(eq(tableTypes.departmentId, departmentId))
    .groupBy(tableTypes.id)
    .orderBy(asc(tableTypes.seats), asc(tableTypes.name));
}

async function currentType(tx: Transaction, typeId: string) {
  const [type] = await tx
    .select({
      departmentId: tableTypes.departmentId,
      name: tableTypes.name,
      seats: tableTypes.seats,
    })
    .from(tableTypes)
    .innerJoin(departments, eq(departments.id, tableTypes.departmentId))
    .where(and(eq(tableTypes.id, typeId), eq(departments.active, true)));
  if (!type) throw new AppError("table_type.not_found", { typeId });
  return type;
}

async function checked(tx: Transaction, departmentId: string, body: unknown, typeId?: string) {
  const { name, seats, lostPerSide } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim())
    throw new AppError("table_type.invalid", { field: "name" });
  if (!int4InRange(seats, 1) || seats > 999)
    throw new AppError("table_type.invalid", { field: "seats" });
  if (!int4InRange(lostPerSide, 0) || lostPerSide > 99)
    throw new AppError("table_type.invalid", { field: "lostPerSide" });
  const [taken] = await tx
    .select({ id: tableTypes.id })
    .from(tableTypes)
    .where(and(eq(tableTypes.departmentId, departmentId), eq(tableTypes.name, name.trim())));
  if (taken && taken.id !== typeId)
    throw new AppError("table_type.name_taken", { name: name.trim() });
  return { name: name.trim(), seats, lostPerSide };
}

export async function addTableType(tx: Transaction, departmentId: string, body: unknown) {
  await assertDepartment(tx, departmentId);
  const fields = await checked(tx, departmentId, body);
  const [row] = await tx
    .insert(tableTypes)
    .values({ departmentId, ...fields })
    .returning({ id: tableTypes.id });
  return row!;
}

export async function changeTableType(tx: Transaction, typeId: string, body: unknown, now: Date) {
  const current = await currentType(tx, typeId);
  const fields = await checked(tx, current.departmentId, body, typeId);
  await tx.update(tableTypes).set(fields).where(eq(tableTypes.id, typeId));
  if (fields.seats === current.seats) return;
  const changed = await tx
    .update(floorPlanTables)
    .set({ seats: fields.seats })
    .where(eq(floorPlanTables.typeId, typeId))
    .returning({ zoneId: floorPlanTables.zoneId });
  for (const zoneId of new Set(changed.map((t) => t.zoneId))) {
    await bumpLayoutRevisions(tx, current.departmentId, zoneId, now);
  }
}

export async function deleteTableType(tx: Transaction, typeId: string) {
  const { name } = await currentType(tx, typeId);
  const [usage] = await tx
    .select({ tables: count() })
    .from(floorPlanTables)
    .where(eq(floorPlanTables.typeId, typeId));
  if (usage!.tables) throw new AppError("table_type.in_use", { name, tables: usage!.tables });
  await tx.delete(tableTypes).where(eq(tableTypes.id, typeId));
}
