import "./errors.js";
import { inArray } from "drizzle-orm";
import { correctionTargetFor } from "@waitron/core";
import { advanceOutcomes, sales, type Transaction } from "@waitron/db";
import type { ConfirmedAdvance, CreditBookingAdvancesRequest } from "@waitron/module";
import {
  AppError,
  compareDecimal,
  decimalToCents,
  saleId as brandSaleId,
  type Decimal,
} from "@waitron/shared";
import { advancesLeftWaiting, currentDocuments } from "./booking-advance-left.js";
import { creditToZero } from "./cancel-credit.js";
import { refuseWhileCorrectionOpen } from "./invoice-correction-legs.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { SaleOriginConfig } from "./trading-context.js";

async function refuseUnlessConfirmed(
  tx: Transaction,
  left: ReadonlyMap<string, Decimal>,
  payments: readonly ConfirmedAdvance[],
): Promise<void> {
  const documents = left.size === 0 ? new Map() : await currentDocuments(tx, [...left.keys()]);
  const named = new Map(payments.map((payment) => [payment.saleId, payment]));
  const matches =
    named.size === payments.length &&
    named.size === left.size &&
    [...left].every(([saleId, amount]) => {
      const payment = named.get(saleId);
      return (
        payment !== undefined &&
        compareDecimal(payment.amount, amount) === 0 &&
        payment.invoiceNumber === documents.get(saleId)!.invoiceNumber
      );
    });
  if (!matches) throw new AppError("booking.payments_changed", {});
}

/**
 * Credits whole, by `creditToZero`, each of `saleIds` still waiting (`advancesLeftWaiting`), in
 * their order, and records `outcome` for it with what was left; a payment not waiting is skipped.
 * Refuses `booking.payments_changed` unless those waiting are exactly `payments`, by sale, amount
 * left and current document number; when none waits and none was named it returns at once.
 * Moves no money. Refuses while the box waits for its time, and while a correction is open on the
 * payment or on the invoice a correction of it is filed against; the caller's transaction then
 * writes nothing.
 */
export async function creditBookingAdvances(
  tx: Transaction,
  deps: Parameters<typeof creditToZero>[1] & { admission: TradingAdmission },
  cfg: SaleOriginConfig,
  req: CreditBookingAdvancesRequest,
): Promise<{ saleId: string; correctiveSaleId: string }[]> {
  const left = await advancesLeftWaiting(tx, req.saleIds);
  await refuseUnlessConfirmed(tx, left, req.payments);
  if (left.size === 0) return [];
  await requireEconomicWrite(tx, cfg, deps.admission);
  await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
  const totals = new Map(
    (
      await tx
        .select({ id: sales.id, total: sales.total })
        .from(sales)
        .where(inArray(sales.id, [...left.keys()]))
    ).map((sale) => [sale.id, sale.total]),
  );
  const credited: { saleId: string; correctiveSaleId: string }[] = [];
  for (const saleId of req.saleIds) {
    const amount = left.get(saleId);
    if (amount === undefined) continue;
    const advance = brandSaleId(saleId);
    await refuseWhileCorrectionOpen(tx, advance);
    const target = await correctionTargetFor(tx, advance);
    if (target !== advance) await refuseWhileCorrectionOpen(tx, target);
    const correctiveSaleId = await creditToZero(
      tx,
      deps,
      cfg,
      { id: advance, total: totals.get(saleId)! },
      req.authz,
      { reason: "article_80", personId: req.personId, askedAt: null },
    );
    await tx.insert(advanceOutcomes).values({
      advanceSaleId: saleId,
      correctiveSaleId,
      outcome: req.outcome,
      amount: decimalToCents(amount),
      recordedBy: req.personId,
    });
    credited.push({ saleId, correctiveSaleId });
  }
  return credited;
}
