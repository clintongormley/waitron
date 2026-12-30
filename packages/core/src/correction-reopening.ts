import "./errors.js";
import { and, eq, isNull } from "drizzle-orm";
import { billReopenings, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError, saleId as brandSaleId, type ErrorParams } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import { correctionTargetFor, latestVersionOf } from "./correction-target.js";

/** Refuses `sale.correction_reopening_invalid` { saleId, reopeningId, reason } unless `reopeningId`
 * is an open reopening (`not_open`) of the bill whose own sale has `correctsSaleId` as its
 * correction target (`other_bill`), and, but for a `difference`, `correctsSaleId`'s latest version is still the one the
 * reopening started from (`not_latest_version`). Its permission was asked at Reopen, so none is
 * asked here: whoever authorized the reopening authorizes this, else whoever reopened the bill, or
 * nobody when the day close did. */
export async function authorizeReopening(
  tx: Transaction,
  /** `correctsSaleId` is already a correction target (`correctionTargetFor`). */
  args: { reopeningId: string; correctsSaleId: SaleId; difference?: true },
): Promise<{ authorizedBy: string | null; billId: string }> {
  const { reopeningId, correctsSaleId } = args;
  const refuse = (reason: ErrorParams["sale.correction_reopening_invalid"]["reason"]) =>
    new AppError("sale.correction_reopening_invalid", {
      saleId: correctsSaleId,
      reopeningId,
      reason,
    });
  const [reopening] = await tx
    .select({
      reopenedBy: billReopenings.reopenedBy,
      authorizedBy: billReopenings.authorizedBy,
      versionId: billReopenings.reopenedVersionId,
      billId: billReopenings.workingOrderId,
      billSaleId: sales.id,
    })
    .from(billReopenings)
    .innerJoin(sales, eq(sales.workingOrderId, billReopenings.workingOrderId))
    .where(and(eq(billReopenings.id, reopeningId), isNull(billReopenings.closedAt)));
  if (reopening === undefined) throw refuse("not_open");
  if ((await correctionTargetFor(tx, brandSaleId(reopening.billSaleId))) !== correctsSaleId)
    throw refuse("other_bill");
  if (!args.difference && (await latestVersionOf(tx, correctsSaleId)) !== reopening.versionId)
    throw refuse("not_latest_version");
  return { authorizedBy: reopening.authorizedBy ?? reopening.reopenedBy, billId: reopening.billId };
}
