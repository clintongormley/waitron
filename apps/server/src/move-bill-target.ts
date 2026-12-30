import { diningTables, needsMoving, parties, tableInService, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { OtherPartyRead, TargetTable } from "./move-bill.js";
import { holderOf, refuseMovedParty } from "./parties.js";

export async function inspectTargetTable(
  tx: Transaction,
  tableId: string,
  source: string | null,
  read: OtherPartyRead,
  departmentTransfer = false,
): Promise<TargetTable> {
  const { otherPartyId, expectedOtherPartyRevision } = read;
  if (typeof otherPartyId !== "string" && expectedOtherPartyRevision !== undefined) {
    throw new AppError("management.request_invalid", { field: "otherPartyId" });
  }
  const holding = await holderOf(tx, tableId);
  if (otherPartyId === null && holding !== null && holding !== source) {
    await refuseMovedParty(tx, holding);
  }
  if (typeof otherPartyId === "string" && otherPartyId !== holding) {
    await refuseMovedParty(tx, otherPartyId);
  }
  if (holding !== null && holding !== source) {
    if (expectedOtherPartyRevision === undefined) {
      throw new AppError("management.request_invalid", { field: "expectedOtherPartyRevision" });
    }
    const [party] = await tx
      .select({ state: parties.state, revision: parties.revision })
      .from(parties)
      .where(eq(parties.id, holding));
    if (party?.state !== "open") throw new AppError("party.not_open", { partyId: holding });
    if (party.revision !== expectedOtherPartyRevision)
      throw new AppError("party.out_of_date", { partyId: holding, revision: party.revision });
  }
  const [table] = await tx
    .select({
      inService: tableInService(diningTables.id).mapWith(Boolean),
      zoneId: diningTables.zoneId,
      needsClearingSince: diningTables.needsClearingSince,
      needsMoving: needsMoving(diningTables.id).mapWith(Boolean),
    })
    .from(diningTables)
    .where(eq(diningTables.id, tableId));
  if (table === undefined) throw new AppError("table.not_found", { tableId });
  if (!table.inService) throw new AppError("table.inactive", { tableId });
  if (!departmentTransfer && table.needsClearingSince !== null)
    throw new AppError("table.needs_clearing", { tableId });
  if (table.needsMoving) throw new AppError("table.needs_moving", { tableId });
  return { holding, zoneId: table.zoneId };
}
