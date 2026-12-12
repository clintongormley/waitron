import { and, eq, isNull } from "drizzle-orm";
import { billReopenings, workingOrders, type Transaction } from "@waitron/db";
import {
  bumpPartyRevision,
  guardParty,
  partyRevision,
  refuseMovedParty,
  requireOpenParty,
  type PartyCommand,
} from "./parties.js";

/**
 * {@link guardParty}, which also admits a party that is not open when its bill `billId` is
 * reopened: reopening a bill leaves its closed party closed. The revision is checked either way.
 */
export async function guardReopenedBillParty(
  tx: Transaction,
  partyId: string,
  command: Omit<PartyCommand, "operatorId">,
  { billId, bump }: { billId: string; bump?: boolean },
): Promise<void> {
  if (command.expectedPartyRevision === undefined || !(await isReopenedIn(tx, partyId, billId)))
    return guardParty(tx, partyId, command, { bump });
  if ((await partyRevision(tx, partyId)) !== command.expectedPartyRevision)
    await refuseMovedParty(tx, partyId);
  if (bump !== false) await bumpPartyRevision(tx, partyId);
}

/** {@link requireOpenParty}, admitting what {@link guardReopenedBillParty} admits. */
export async function requireReopenedBillParty(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<void> {
  if (!(await isReopenedIn(tx, partyId, billId))) await requireOpenParty(tx, partyId);
}

async function isReopenedIn(tx: Transaction, partyId: string, billId: string): Promise<boolean> {
  const [reopening] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(
      and(
        eq(billReopenings.workingOrderId, billId),
        isNull(billReopenings.closedAt),
        eq(workingOrders.partyId, partyId),
      ),
    );
  return reopening !== undefined;
}
