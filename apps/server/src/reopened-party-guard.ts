import { and, eq, isNull } from "drizzle-orm";
import { billReopenings, workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { guardParty, partyFamily, requireOpenParty, type PartyCommand } from "./parties.js";
import "./errors.js";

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

/** Refuses, as `bill.other_party`, a bill that is neither the party's nor of a party merged into
 * it, whatever its status; an id naming no bill passes, for the status check after it to refuse. */
export async function refuseOtherPartysBill(
  tx: Transaction,
  partyId: string,
  billId: string,
): Promise<void> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (
    bill !== undefined &&
    bill.partyId !== partyId &&
    (bill.partyId === null || !(await partyFamily(tx, partyId)).includes(bill.partyId))
  )
    throw new AppError("bill.other_party", { workingOrderId: billId });
}
