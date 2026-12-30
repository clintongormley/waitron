import { and, eq, getTableColumns } from "drizzle-orm";
import { floorPlanTables, tableTypes, type Transaction } from "@waitron/db";

export async function moveTableTypes(tx: Transaction, zoneId: string, departmentId: string) {
  const used = await tx
    .selectDistinct(getTableColumns(tableTypes))
    .from(floorPlanTables)
    .innerJoin(tableTypes, eq(floorPlanTables.typeId, tableTypes.id))
    .where(eq(floorPlanTables.zoneId, zoneId));
  if (!used.length) return;
  const existing = await tx
    .select()
    .from(tableTypes)
    .where(eq(tableTypes.departmentId, departmentId));
  const byName = new Map(existing.map((t) => [t.name, t]));
  // A numbered copy must leave the names of the other incoming types free.
  const incoming = new Set(used.map((t) => t.name));
  for (const old of used) {
    let name = old.name;
    let match = byName.get(name);
    let n = 2;
    while (match && (match.seats !== old.seats || match.lostPerSide !== old.lostPerSide)) {
      do {
        name = old.name + " (" + n++ + ")";
      } while (incoming.has(name));
      match = byName.get(name);
    }
    let typeId: string;
    if (match) typeId = match.id;
    else {
      const [copy] = await tx
        .insert(tableTypes)
        .values({ departmentId, name, seats: old.seats, lostPerSide: old.lostPerSide })
        .returning({ id: tableTypes.id });
      typeId = copy!.id;
    }
    await tx
      .update(floorPlanTables)
      .set({ typeId })
      .where(and(eq(floorPlanTables.zoneId, zoneId), eq(floorPlanTables.typeId, old.id)));
  }
}
