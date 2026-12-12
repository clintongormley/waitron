import { and, eq, isNull } from "drizzle-orm";
import { correctionTargetFor, earlierCorrectionTotalsOf, latestVersionOf } from "@waitron/core";
import {
  billReopenings,
  readVenueClock,
  sales,
  unpaidDepartures,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { authorize, type Override, type PinAttempts } from "@waitron/identity";
import { AppError, beforeCurrentBusinessDay, saleId as brandSaleId } from "@waitron/shared";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { bumpPartyRevision } from "./parties.js";
import { refuseSplitMoney } from "./split-after-print-money.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { bumpRevisionKeepingPayment } from "./working-order-edit-state.js";
import "./errors.js";

/** Who reopens: `attempts` counts an approver's wrong PINs. */
export interface ReopenOperator {
  personId: string;
  sessionId: string;
  attempts?: PinAttempts;
}

/**
 * Reopens the closed bill `billId` in place: it goes back to `open` under a new `bill_reopenings`
 * row, keeping its receipt, payments and party. Files nothing. A bill whose own receipt is from
 * before the current trading day needs `sale.rectify`, the operator's or `approver`'s.
 */
export async function reopenBill(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "admission" | "backend" | "clock">,
  cfg: DeviceRequestConfig,
  billId: string,
  expectedRevision: number,
  operator: ReopenOperator,
  approver?: Override,
): Promise<{ reopeningId: string; partyId: string | null }> {
  await requireEconomicWrite(tx, cfg, deps.admission);
  const now = deps.clock.now();
  // An unconfirmed clock could date an earlier day's bill as today's.
  await deps.backend.refuseUntilRecordable(tx, now);
  const bill = await refuseUnlessClosed(tx, billId);
  if (bill.revision !== expectedRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: bill.revision,
    });
  await refuseUnansweredCopiedBill(tx, [billId]);
  await refuseSplitMoney(tx, billId);
  await refuseLeftUnpaid(tx, billId);
  await refuseClosedAtZero(tx, billId, bill.sale);
  const authorizedBy = beforeCurrentBusinessDay(
    await readVenueClock(tx),
    bill.sale.issuedAt,
    now.instant,
  )
    ? await approverOf(tx, operator, approver)
    : null;

  const standing = await correctionTargetFor(tx, brandSaleId(bill.sale.id));
  const [reopening] = await tx
    .insert(billReopenings)
    .values({
      workingOrderId: billId,
      reopenedAt: now.instant.toISOString(),
      reopenedBy: operator.personId,
      authorizedBy,
      statusBefore: bill.status,
      settledAtBefore: bill.settledAt,
      reopenedVersionId: await latestVersionOf(tx, standing),
    })
    .returning({ id: billReopenings.id });
  // Two updates: the trigger reopens a bill only with every other column unchanged.
  await tx
    .update(workingOrders)
    .set({ status: "open", settledAt: null })
    .where(eq(workingOrders.id, billId));
  await bumpRevisionKeepingPayment(tx, [billId]);
  if (bill.partyId !== null) await bumpPartyRevision(tx, bill.partyId);
  return { reopeningId: reopening!.id, partyId: bill.partyId };
}

interface ClosedBill {
  status: "placed" | "settled";
  settledAt: string | null;
  revision: number;
  partyId: string | null;
  sale: { id: string; issuedAt: string; total: number };
}

/** The closed bill and its own receipt; an unknown bill, one already reopened, and one open,
 * abandoned or with no receipt are refused. */
async function refuseUnlessClosed(tx: Transaction, billId: string): Promise<ClosedBill> {
  const [bill] = await tx
    .select({
      status: workingOrders.status,
      settledAt: workingOrders.settledAt,
      revision: workingOrders.revision,
      partyId: workingOrders.partyId,
      sale: { id: sales.id, issuedAt: sales.issuedAt, total: sales.total },
      reopeningId: billReopenings.id,
    })
    .from(workingOrders)
    .leftJoin(sales, eq(sales.workingOrderId, workingOrders.id))
    .leftJoin(
      billReopenings,
      and(eq(billReopenings.workingOrderId, workingOrders.id), isNull(billReopenings.closedAt)),
    )
    .where(eq(workingOrders.id, billId));
  if (bill === undefined) throw new AppError("working_order.not_found", { workingOrderId: billId });
  const { reopeningId, sale, status, ...rest } = bill;
  if (reopeningId !== null) throw new AppError("bill.reopened", { workingOrderId: billId });
  if ((status !== "placed" && status !== "settled") || sale === null)
    throw new AppError("bill.not_closed", { workingOrderId: billId });
  return { ...rest, status, sale };
}

async function refuseLeftUnpaid(tx: Transaction, billId: string): Promise<void> {
  const [departure] = await tx
    .select({ id: unpaidDepartures.id })
    .from(unpaidDepartures)
    .where(eq(unpaidDepartures.workingOrderId, billId));
  if (departure !== undefined) throw new AppError("bill.left_unpaid", { workingOrderId: billId });
}

/** A receipt corrected to zero was corrected by differences, after which
 * `sales_restatement_names_latest` refuses the substitution a later close would file. */
async function refuseClosedAtZero(
  tx: Transaction,
  billId: string,
  sale: ClosedBill["sale"],
): Promise<void> {
  const corrections = await earlierCorrectionTotalsOf(tx, brandSaleId(sale.id));
  if (corrections.length === 0) return;
  if (corrections.reduce((sum, { total }) => sum + total, sale.total) === 0)
    throw new AppError("bill.closed_at_zero", { workingOrderId: billId });
}

/** The approver whose PIN allowed it, or null when the operator holds `sale.rectify` themselves. */
async function approverOf(
  tx: Transaction,
  { sessionId, attempts }: ReopenOperator,
  override: Override | undefined,
): Promise<string | null> {
  const granted = await authorize(
    tx,
    { sessionId, permission: "sale.rectify", override },
    attempts,
  );
  return granted.viaOverride ? granted.authorizedBy : null;
}
