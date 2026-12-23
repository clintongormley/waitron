import { eq, sql } from "drizzle-orm";
import {
  isRefusal,
  NOT_NULL_VIOLATION,
  nowIso,
  parties,
  refusalCode,
  UNIQUE_VIOLATION,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { compareDecimal } from "@waitron/shared";
import { ZERO } from "./bill-allocation.js";
import { readPaymentsByBill } from "./bill-payment-rows.js";
import type { Logger } from "./logger.js";
import type { PartyCommandArgs } from "./order-group-records.js";
import { checkAndBumpParty, partyFamily, runServiceCommand } from "./parties.js";
import { readFamilyOwing } from "./party-close.js";
import "./errors.js";

/**
 * Record that the party asked for the bill, or take the request back. A request already standing
 * keeps the time it was first made. It is accepted whatever the party owes, and stands until it is
 * taken back; {@link clearBillRequestIfPaid} takes it away once nothing of the family is left
 * to pay, unless that clearing is refused.
 */
export async function requestBill(
  tx: Transaction,
  partyId: string,
  requested: boolean,
  args: PartyCommandArgs,
): Promise<{ revision: number; billRequestedAt: string | null }> {
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    args.submissionId,
    "party.bill_request",
    { partyId, requested, operatorId: args.operatorId },
    async () => {
      const revision = await checkAndBumpParty(tx, partyId, args.expectedPartyRevision, "open");
      return { revision, billRequestedAt: await setBillRequest(tx, partyId, requested, nowIso()) };
    },
  );
}

export async function setBillRequest(
  tx: Transaction,
  partyId: string,
  requested: boolean,
  at: string,
) {
  const [row] = await tx
    .update(parties)
    .set({
      billRequestedAt: requested ? sql`coalesce(${parties.billRequestedAt}, ${at})` : null,
      ...(requested
        ? {
            quietActivityAt: sql`case when ${parties.billRequestedAt} is null
                  then max(coalesce(${parties.quietActivityAt}, ${at}), ${at})
                  else ${parties.quietActivityAt} end`,
          }
        : {}),
    })
    .where(eq(parties.id, partyId))
    .returning({ billRequestedAt: parties.billRequestedAt });
  return row!.billRequestedAt;
}

/**
 * Take away the bill request of the party the bill belongs to — the one its party was merged
 * into, if it was — once no bill of that party's family is left to pay. Called in the transaction
 * that ends the bill, or that pays or records unpaid what a settled bill owes; a bill of no party changes nothing. A refused clearing is logged and leaves
 * the request standing, never undoing that ending.
 */
export async function clearBillRequestIfPaid(
  tx: Transaction,
  billId: string,
  log: Logger | undefined,
  /** `paidInFull`: the bill was settled in this transaction by payments covering it, so it owes
   * nothing. */
  settlement?: { at: string; paid: boolean; paidInFull?: true },
): Promise<void> {
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const partyId = bill?.partyId ?? null;
  if (partyId === null) return;
  const survivor = await survivingParty(tx, partyId);
  const needsQuietStop = settlement !== undefined && survivor.quietSettledAt === null;
  if (survivor.billRequestedAt === null && !needsQuietStop) return;
  const { bills, owes } = await readFamilyOwing(
    tx,
    await partyFamily(tx, survivor.id),
    settlement?.paidInFull ? billId : undefined,
  );
  if (owes) return;
  let paidAt: string | undefined;
  if (needsQuietStop) {
    const paid = settlement.paid || (await familyReceivedPayment(tx, bills, billId));
    if (paid) paidAt = settlement.at;
  }
  if (survivor.billRequestedAt === null && paidAt === undefined) return;
  try {
    await tx
      .update(parties)
      .set({
        billRequestedAt: null,
        ...(paidAt === undefined
          ? {}
          : { quietSettledAt: sql`coalesce(${parties.quietSettledAt}, ${paidAt})` }),
      })
      .where(eq(parties.id, survivor.id));
  } catch (error) {
    // Deliberately catch every trigger refusal so the payment settles.
    // Refusals must leave the transaction open; RAISE(ROLLBACK) would end it.
    if (!isRefusal(error, CLEARING_REFUSALS) && refusalCode(error) !== 1811) throw error;
    log?.("warn", "bill_request.clear_failed", {
      billId,
      partyId: survivor.id,
      error: String(error),
    });
  }
}

async function familyReceivedPayment(
  tx: Transaction,
  bills: Awaited<ReturnType<typeof readFamilyOwing>>["bills"],
  settlingBillId: string,
): Promise<boolean> {
  const settled = bills
    .filter((bill) => bill.id !== settlingBillId && bill.status === "settled" && !bill.leftUnpaid)
    .map((bill) => bill.id);
  const { received } = await readPaymentsByBill(tx, settled);
  return [...received.values()].some((amount) => compareDecimal(amount, ZERO) > 0);
}

const CLEARING_REFUSALS = [...UNIQUE_VIOLATION, ...NOT_NULL_VIOLATION];

/**
 * The party at the end of the party's chain of merges — itself, if it was never merged — and its
 * bill request.
 */
async function survivingParty(
  tx: Transaction,
  partyId: string,
): Promise<{ id: string; billRequestedAt: string | null; quietSettledAt: string | null }> {
  const { rows } = await tx.execute<{
    id: string;
    bill_requested_at: string | null;
    quiet_settled_at: string | null;
  }>(sql`
    with recursive chain(id, merged_into, bill_requested_at, quiet_settled_at) as (
      select id, merged_into_party_id, bill_requested_at, quiet_settled_at
      from parties where id = ${partyId}
      union
      select p.id, p.merged_into_party_id, p.bill_requested_at, p.quiet_settled_at
      from parties p join chain c on p.id = c.merged_into
    )
    select id, bill_requested_at, quiet_settled_at from chain where merged_into is null
  `);
  const row = rows[0]!;
  return {
    id: row.id,
    billRequestedAt: row.bill_requested_at,
    quietSettledAt: row.quiet_settled_at,
  };
}
