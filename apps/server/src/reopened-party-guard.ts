import { and, eq, isNull } from "drizzle-orm";
import { billReopenings, workingOrders, type Transaction } from "@waitron/db";
import { guardParty, requireOpenParty, type PartyCommand } from "./parties.js";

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
  const requiredState = (await isReopenedIn(tx, partyId, billId)) ? "any" : "open";
  await guardParty(tx, partyId, command, { bump, requiredState });
}

/** {@link requireOpenParty}, admitting what {@link guardReopenedBillParty} admits. */
export async function requireReopenedBillParty(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<void> {
  if (!(await isReopenedIn(tx, partyId, billId))) await requireOpenParty(tx, partyId);
}

/** Whether the party's bill `billId`, or with a null party the bill alone, was reopened and has not
 * closed again. */
export async function isReopenedIn(
  tx: Transaction,
  partyId: string | null,
  billId: string,
): Promise<boolean> {
  const [reopening] = await tx
    .select({ id: billReopenings.id })
    .from(billReopenings)
    .innerJoin(workingOrders, eq(workingOrders.id, billReopenings.workingOrderId))
    .where(
      and(
        eq(billReopenings.workingOrderId, billId),
        isNull(billReopenings.closedAt),
        partyId === null ? undefined : eq(workingOrders.partyId, partyId),
      ),
    );
  return reopening !== undefined;
}
