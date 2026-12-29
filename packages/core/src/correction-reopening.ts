import "./errors.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { billReopenings, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError, saleId as brandSaleId, type ErrorParams } from "@waitron/shared";
import type { NodeId, SaleId } from "@waitron/shared";
import { correctionTargetFor, latestVersionOf } from "./correction-target.js";

/** Refuses `sale.correction_reopening_invalid` { saleId, reopeningId, reason } unless `reopeningId`
 * is an open reopening (`not_open`) of the bill whose own sale has `correctsSaleId` as its
 * correction target (`other_bill`), and `correctsSaleId`'s latest version is the one the reopening
 * started from, or one another box issued, which can come back while the bill is open (else
 * `not_latest_version`); `byDifferences` for the latter, as a reopening restates only the version
 * it started from. Its permission was asked at Reopen, so none is asked here: whoever authorized the
 * reopening authorizes this, else whoever reopened the bill, or nobody when the day close did. */
export async function authorizeReopening(
  tx: Transaction,
  /** `correctsSaleId` is already a correction target (`correctionTargetFor`). */
  args: { reopeningId: string; correctsSaleId: SaleId; nodeId: NodeId },
): Promise<{ authorizedBy: string | null; billId: string; byDifferences: boolean }> {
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
  const latest = await latestVersionOf(tx, correctsSaleId);
  const issuer = tx.get<{ id: string }>(sql`select node_id as id from sales where id = ${latest}`)!;
  const byDifferences = latest !== reopening.versionId;
  if (byDifferences && issuer.id === args.nodeId) throw refuse("not_latest_version");
  const authorizedBy = reopening.authorizedBy ?? reopening.reopenedBy;
  return { authorizedBy, billId: reopening.billId, byDifferences };
}
